//! HTTP handlers for the eBay Seller tool.
//!
//! Every user-owned endpoint extracts `AuthenticatedUser` (supporting both `sid` session
//! cookies and `Authorization: Bearer tools_pat_...` Personal Access Tokens for AI agents)
//! and scopes every query by `user_id`.

use crate::middleware::session_middleware::AuthenticatedUser;
use crate::tools::ebay::{
    crypto::{decrypt_secret, encrypt_secret, generate_pat},
    csv_export::{
        export_csv, parse_python_catalog_json, parse_seller_hub_report, ACTION_ADD, ACTION_REVISE,
    },
    ebay_client::{
        build_user_consent_url, discover_policies, exchange_auth_code, fetch_app_token,
        fetch_category_rules, find_categories, price_check, publish_item, refresh_user_token,
        ReqwestEbayClient,
    },
    images::{
        crop_image, inspect_image, normalise_cloud_image_url, prepare_jpeg, rotate_image,
        split_grid, validate_external_image_url, DEFAULT_MAX_EDGE_PX,
    },
    llm_vision::{analyze_images_with_llm, ReqwestLlmClient, VisionImageInput},
    options::{
        catalogue_for_marketplace, normalise_shipping_service_code, suggest_local_categories,
    },
    validation::{has_errors, skus_with_errors, validate_catalog},
    CategoryRules, EbayItem, EbaySellerConfig, ListingStatus, ValidationLevel,
    DEFAULT_TEMP_IMAGE_TTL_HOURS,
};
use axum::body::Bytes;
use axum::extract::{Extension, FromRequest, Multipart, Path, Query, Request};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use chrono::{Duration, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use std::collections::BTreeMap;
use std::sync::Arc;
use uuid::Uuid;

fn internal() -> axum::response::Response {
    (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "internal" }))).into_response()
}

fn bad_request(msg: impl Into<String>) -> axum::response::Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg.into() }))).into_response()
}

fn not_found(msg: impl Into<String>) -> axum::response::Response {
    (StatusCode::NOT_FOUND, Json(json!({ "error": msg.into() }))).into_response()
}

fn row_to_item(row: &sqlx::postgres::PgRow) -> EbayItem {
    let aspects: BTreeMap<String, Vec<String>> = row
        .try_get::<Value, _>("aspects")
        .ok()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let images: Vec<String> = row
        .try_get::<Value, _>("images")
        .ok()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let image_urls: Vec<String> = row
        .try_get::<Value, _>("image_urls")
        .ok()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let reported_at = row
        .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>("reported_at")
        .ok()
        .flatten()
        .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));

    EbayItem {
        sku: row.try_get("sku").unwrap_or_default(),
        title: row.try_get("title").unwrap_or_default(),
        title_en: row.try_get("title_en").unwrap_or_default(),
        category_id: row.try_get("category_id").unwrap_or_default(),
        price: row.try_get::<f64, _>("price").unwrap_or(0.0),
        start_price: row.try_get::<Option<f64>, _>("start_price").ok().flatten(),
        listing_format: row.try_get("listing_format").unwrap_or_else(|_| "Auction".to_string()),
        quantity: row.try_get("quantity").unwrap_or(1),
        condition: row.try_get("condition").unwrap_or_else(|_| "USED_EXCELLENT".to_string()),
        condition_description: row.try_get("condition_description").unwrap_or_default(),
        brand: row.try_get("brand").unwrap_or_default(),
        model: row.try_get("model").unwrap_or_default(),
        aspects,
        description: row.try_get("description").unwrap_or_default(),
        images,
        image_urls,
        shipping_service: row
            .try_get::<Option<String>, _>("shipping_service")
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty()),
        shipping_cost: row.try_get::<Option<f64>, _>("shipping_cost").ok().flatten(),
        verified: row.try_get::<bool, _>("verified").unwrap_or(false),
        listing_status: ListingStatus::from_db(
            &row.try_get::<String, _>("listing_status").unwrap_or_default(),
        ),
        ebay_item_id: row.try_get("ebay_item_id").unwrap_or_default(),
        ebay_offer_id: row.try_get("ebay_offer_id").unwrap_or_default(),
        status_message: row.try_get("status_message").unwrap_or_default(),
        reported_at,
    }
}

async fn load_user_items(pool: &PgPool, user_id: Uuid) -> Result<Vec<EbayItem>, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT sku, title, title_en, category_id, price::float8 AS price, \
         start_price::float8 AS start_price, listing_format, quantity, condition, \
         condition_description, brand, model, aspects, description, images, image_urls, \
         shipping_service, shipping_cost::float8 AS shipping_cost, verified, \
         listing_status, ebay_item_id, ebay_offer_id, status_message, reported_at \
         FROM ebay_items WHERE user_id = $1 ORDER BY updated_at DESC, sku ASC",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.iter().map(row_to_item).collect())
}

async fn load_user_config(pool: &PgPool, user_id: Uuid) -> Result<EbaySellerConfig, String> {
    let mut cfg = EbaySellerConfig::default();

    let row = sqlx::query(
        "SELECT environment, marketplace_id, item_location, postal_code, dispatch_days, \
         shipping_service, shipping_cost::float8 AS shipping_cost, returns_option, auction_days, \
         merchant_location_key, fulfillment_policy_id, payment_policy_id, return_policy_id, \
         ebay_client_id_enc, ebay_client_secret_enc, ebay_refresh_token_enc, ebay_redirect_uri, \
         llm_base_url, llm_model, llm_api_key_enc, drive_folder_hint, \
         image_host_provider, image_host_public_url, image_host_api_key_enc \
         FROM ebay_user_settings WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| {
        tracing::error!("load_user_config failed: {e}");
        "internal".to_string()
    })?;

    if let Some(r) = row {
        cfg.environment = r.try_get("environment").unwrap_or(cfg.environment);
        cfg.marketplace_id = r.try_get("marketplace_id").unwrap_or(cfg.marketplace_id);
        cfg.item_location = r.try_get("item_location").unwrap_or(cfg.item_location);
        cfg.postal_code = r.try_get("postal_code").unwrap_or(cfg.postal_code);
        cfg.dispatch_days = r.try_get("dispatch_days").unwrap_or(cfg.dispatch_days);
        cfg.shipping_service = r.try_get("shipping_service").unwrap_or(cfg.shipping_service);
        cfg.shipping_cost = r.try_get("shipping_cost").unwrap_or(cfg.shipping_cost);
        cfg.returns_option = r.try_get("returns_option").unwrap_or(cfg.returns_option);
        cfg.auction_days = r.try_get("auction_days").unwrap_or(cfg.auction_days);
        cfg.merchant_location_key =
            r.try_get("merchant_location_key").unwrap_or(cfg.merchant_location_key);
        cfg.fulfillment_policy_id = r
            .try_get::<Option<String>, _>("fulfillment_policy_id")
            .ok()
            .flatten()
            .unwrap_or_default();
        cfg.payment_policy_id =
            r.try_get::<Option<String>, _>("payment_policy_id").ok().flatten().unwrap_or_default();
        cfg.return_policy_id =
            r.try_get::<Option<String>, _>("return_policy_id").ok().flatten().unwrap_or_default();
        cfg.ebay_redirect_uri =
            r.try_get::<Option<String>, _>("ebay_redirect_uri").ok().flatten().unwrap_or_default();
        cfg.llm_base_url = r
            .try_get::<Option<String>, _>("llm_base_url")
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(cfg.llm_base_url);
        cfg.llm_model = r
            .try_get::<Option<String>, _>("llm_model")
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(cfg.llm_model);
        cfg.drive_folder_hint =
            r.try_get::<Option<String>, _>("drive_folder_hint").ok().flatten().unwrap_or_default();

        if let Some(enc) = r.try_get::<Option<String>, _>("ebay_client_id_enc").ok().flatten() {
            cfg.ebay_client_id = decrypt_secret(&enc).unwrap_or_default();
        }
        if let Some(enc) = r.try_get::<Option<String>, _>("ebay_client_secret_enc").ok().flatten() {
            cfg.ebay_client_secret = decrypt_secret(&enc).unwrap_or_default();
        }
        if let Some(enc) = r.try_get::<Option<String>, _>("ebay_refresh_token_enc").ok().flatten() {
            cfg.ebay_refresh_token = decrypt_secret(&enc).unwrap_or_default();
        }
        if let Some(enc) = r.try_get::<Option<String>, _>("llm_api_key_enc").ok().flatten() {
            cfg.llm_api_key = decrypt_secret(&enc).unwrap_or_default();
        }
        cfg.image_host_provider = r
            .try_get::<Option<String>, _>("image_host_provider")
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(cfg.image_host_provider);
        cfg.image_host_public_url = r
            .try_get::<Option<String>, _>("image_host_public_url")
            .ok()
            .flatten()
            .unwrap_or_default();
        if let Some(enc) = r.try_get::<Option<String>, _>("image_host_api_key_enc").ok().flatten() {
            cfg.image_host_api_key = decrypt_secret(&enc).unwrap_or_default();
        }
    }

    // Optional server-level app credentials for read-only Taxonomy/Browse lookups when user didn't configure own keys
    if cfg.ebay_client_id.trim().is_empty() {
        if let Ok(v) = std::env::var("EBAY_CLIENT_ID") {
            cfg.ebay_client_id = v;
        }
    }
    if cfg.ebay_client_secret.trim().is_empty() {
        if let Ok(v) = std::env::var("EBAY_CLIENT_SECRET") {
            cfg.ebay_client_secret = v;
        }
    }

    Ok(cfg)
}

async fn load_rules_map(
    pool: &PgPool,
    marketplace_id: &str,
) -> Result<BTreeMap<String, CategoryRules>, sqlx::Error> {
    let rows =
        sqlx::query("SELECT category_id, rules FROM ebay_category_rules WHERE marketplace_id = $1")
            .bind(marketplace_id)
            .fetch_all(pool)
            .await?;
    let mut map = BTreeMap::new();
    for r in rows {
        if let (Ok(cat_id), Ok(val)) =
            (r.try_get::<String, _>("category_id"), r.try_get::<Value, _>("rules"))
        {
            if let Ok(parsed) = serde_json::from_value::<CategoryRules>(val) {
                map.insert(cat_id, parsed);
            }
        }
    }
    Ok(map)
}

async fn save_category_rules(
    pool: &PgPool,
    marketplace_id: &str,
    rules: &CategoryRules,
) -> Result<(), sqlx::Error> {
    let json_val = serde_json::to_value(rules).unwrap_or_else(|_| json!({}));
    sqlx::query(
        "INSERT INTO ebay_category_rules (marketplace_id, category_id, rules, updated_at) \
         VALUES ($1, $2, $3, now()) \
         ON CONFLICT (marketplace_id, category_id) \
         DO UPDATE SET rules = EXCLUDED.rules, updated_at = now()",
    )
    .bind(marketplace_id)
    .bind(&rules.category_id)
    .bind(json_val)
    .execute(pool)
    .await?;
    Ok(())
}

async fn upsert_item_db(pool: &PgPool, user_id: Uuid, item: &EbayItem) -> Result<(), sqlx::Error> {
    let aspects_val = serde_json::to_value(&item.aspects).unwrap_or_else(|_| json!({}));
    let images_val = serde_json::to_value(&item.images).unwrap_or_else(|_| json!([]));
    let urls_val = serde_json::to_value(&item.image_urls).unwrap_or_else(|_| json!([]));
    sqlx::query(
        "INSERT INTO ebay_items (user_id, sku, title, title_en, category_id, price, start_price, \
         listing_format, quantity, condition, condition_description, brand, model, aspects, \
         description, images, image_urls, listing_status, ebay_item_id, ebay_offer_id, status_message, \
         shipping_service, shipping_cost, verified, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, now()) \
         ON CONFLICT (user_id, sku) DO UPDATE SET \
         title = EXCLUDED.title, title_en = EXCLUDED.title_en, category_id = EXCLUDED.category_id, \
         price = EXCLUDED.price, start_price = EXCLUDED.start_price, listing_format = EXCLUDED.listing_format, \
         quantity = EXCLUDED.quantity, condition = EXCLUDED.condition, \
         condition_description = EXCLUDED.condition_description, brand = EXCLUDED.brand, model = EXCLUDED.model, \
         aspects = EXCLUDED.aspects, description = EXCLUDED.description, images = EXCLUDED.images, \
         image_urls = EXCLUDED.image_urls, shipping_service = EXCLUDED.shipping_service, \
         shipping_cost = EXCLUDED.shipping_cost, verified = EXCLUDED.verified, updated_at = now()",
    )
    .bind(user_id)
    .bind(&item.sku)
    .bind(&item.title)
    .bind(&item.title_en)
    .bind(&item.category_id)
    .bind(item.price)
    .bind(item.start_price)
    .bind(&item.listing_format)
    .bind(item.quantity)
    .bind(&item.condition)
    .bind(&item.condition_description)
    .bind(&item.brand)
    .bind(&item.model)
    .bind(aspects_val)
    .bind(&item.description)
    .bind(images_val)
    .bind(urls_val)
    .bind(item.listing_status.as_str())
    .bind(&item.ebay_item_id)
    .bind(&item.ebay_offer_id)
    .bind(&item.status_message)
    .bind(&item.shipping_service)
    .bind(item.shipping_cost)
    .bind(item.verified)
    .execute(pool)
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Catalog CRUD
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertItemRequest {
    pub sku: String,
    pub title: String,
    #[serde(default)]
    pub title_en: String,
    pub category_id: String,
    pub price: f64,
    #[serde(default)]
    pub start_price: Option<f64>,
    #[serde(default = "default_format")]
    pub listing_format: String,
    #[serde(default = "default_qty")]
    pub quantity: i32,
    pub condition: String,
    #[serde(default)]
    pub condition_description: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub aspects: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub images: Vec<String>,
    #[serde(default)]
    pub image_urls: Vec<String>,
    #[serde(default)]
    pub shipping_service: Option<String>,
    #[serde(default)]
    pub shipping_cost: Option<f64>,
    #[serde(default)]
    pub verified: bool,
}

fn default_format() -> String {
    "Auction".to_string()
}

fn default_qty() -> i32 {
    1
}

fn req_to_item(sku: String, req: UpsertItemRequest) -> Result<EbayItem, String> {
    let sku = sku.trim().to_string();
    if sku.is_empty() || sku.len() > 100 {
        return Err("SKU must be 1..100 characters".to_string());
    }
    if req.title.trim().is_empty() {
        return Err("Title must not be empty".to_string());
    }
    if req.category_id.trim().is_empty() {
        return Err("Category ID is required".to_string());
    }
    if req.listing_format != "Auction" && req.listing_format != "FixedPrice" {
        return Err("listingFormat must be 'Auction' or 'FixedPrice'".to_string());
    }
    Ok(EbayItem {
        sku,
        title: req.title.trim().to_string(),
        title_en: req.title_en.trim().to_string(),
        category_id: req.category_id.trim().to_string(),
        price: req.price,
        start_price: req.start_price,
        listing_format: req.listing_format,
        quantity: req.quantity,
        condition: req.condition.trim().to_string(),
        condition_description: req.condition_description.trim().to_string(),
        brand: req.brand.trim().to_string(),
        model: req.model.trim().to_string(),
        aspects: req.aspects,
        description: req.description,
        images: req.images,
        image_urls: req
            .image_urls
            .into_iter()
            .map(|u| normalise_cloud_image_url(&u))
            .filter(|u| !u.is_empty())
            .collect(),
        shipping_service: req
            .shipping_service
            .map(|s| normalise_shipping_service_code(&s).to_string())
            .filter(|s| !s.is_empty()),
        shipping_cost: req.shipping_cost.map(|c| c.max(0.0)),
        verified: req.verified,
        listing_status: ListingStatus::Pending,
        ebay_item_id: String::new(),
        ebay_offer_id: String::new(),
        status_message: String::new(),
        reported_at: None,
    })
}

pub async fn list_items(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let items = match load_user_items(&pool, user.id).await {
        Ok(i) => i,
        Err(e) => {
            tracing::error!("list_items failed: {e}");
            return internal();
        }
    };
    let rules = load_rules_map(&pool, &cfg.marketplace_id).await.unwrap_or_default();
    let issues = validate_catalog(&items, &rules);
    (
        StatusCode::OK,
        Json(json!({
            "items": items,
            "issues": issues,
            "rules": rules,
        })),
    )
        .into_response()
}

pub async fn create_item(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<UpsertItemRequest>,
) -> impl IntoResponse {
    let item = match req_to_item(req.sku.clone(), req) {
        Ok(i) => i,
        Err(msg) => return bad_request(msg),
    };
    let exists = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM ebay_items WHERE user_id = $1 AND sku = $2",
    )
    .bind(user.id)
    .bind(&item.sku)
    .fetch_one(&*pool)
    .await;
    match exists {
        Ok(n) if n > 0 => {
            return (
                StatusCode::CONFLICT,
                Json(json!({ "error": format!("SKU '{}' already exists", item.sku) })),
            )
                .into_response();
        }
        Err(e) => {
            tracing::error!("create_item check failed: {e}");
            return internal();
        }
        _ => {}
    }

    if let Err(e) = upsert_item_db(&pool, user.id, &item).await {
        tracing::error!("create_item insert failed: {e}");
        return internal();
    }
    (StatusCode::CREATED, Json(json!({ "item": item }))).into_response()
}

pub async fn update_item(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Path(sku): Path<String>,
    Json(req): Json<UpsertItemRequest>,
) -> impl IntoResponse {
    let item = match req_to_item(sku.clone(), req) {
        Ok(i) => i,
        Err(msg) => return bad_request(msg),
    };
    let exists = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM ebay_items WHERE user_id = $1 AND sku = $2",
    )
    .bind(user.id)
    .bind(&sku)
    .fetch_one(&*pool)
    .await;
    match exists {
        Ok(0) => return not_found(format!("SKU '{sku}' not found")),
        Err(e) => {
            tracing::error!("update_item check failed: {e}");
            return internal();
        }
        _ => {}
    }

    if let Err(e) = upsert_item_db(&pool, user.id, &item).await {
        tracing::error!("update_item failed: {e}");
        return internal();
    }
    (StatusCode::OK, Json(json!({ "item": item }))).into_response()
}

pub async fn delete_item(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Path(sku): Path<String>,
) -> impl IntoResponse {
    match sqlx::query("DELETE FROM ebay_items WHERE user_id = $1 AND sku = $2")
        .bind(user.id)
        .bind(&sku)
        .execute(&*pool)
        .await
    {
        Ok(res) if res.rows_affected() > 0 => {
            (StatusCode::OK, Json(json!({ "deleted": true }))).into_response()
        }
        Ok(_) => not_found(format!("SKU '{sku}' not found")),
        Err(e) => {
            tracing::error!("delete_item failed: {e}");
            internal()
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportJsonRequest {
    pub catalog_json: String,
    #[serde(default)]
    pub drive_images_json: Option<String>,
}

pub async fn import_json_catalog(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<ImportJsonRequest>,
) -> impl IntoResponse {
    let (items, missing_images) =
        match parse_python_catalog_json(&req.catalog_json, req.drive_images_json.as_deref()) {
            Ok(res) => res,
            Err(msg) => return bad_request(msg),
        };
    for item in &items {
        if let Err(e) = upsert_item_db(&pool, user.id, item).await {
            tracing::error!("import_json_catalog failed: {e}");
            return internal();
        }
    }
    (
        StatusCode::OK,
        Json(json!({
            "imported": items.len(),
            "missingImages": missing_images,
        })),
    )
        .into_response()
}

pub async fn export_json_catalog(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    match load_user_items(&pool, user.id).await {
        Ok(items) => (StatusCode::OK, Json(json!({ "items": items }))).into_response(),
        Err(e) => {
            tracing::error!("export_json_catalog failed: {e}");
            internal()
        }
    }
}

// ---------------------------------------------------------------------------
// Validation, CSV Export, Seller Hub Report Import & eBay API Publish
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ValidateRequest {
    #[serde(default)]
    pub skus: Vec<String>,
    #[serde(default)]
    pub refresh_rules: bool,
}

pub async fn validate_items(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<ValidateRequest>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let mut items = match load_user_items(&pool, user.id).await {
        Ok(i) => i,
        Err(e) => {
            tracing::error!("validate_items load failed: {e}");
            return internal();
        }
    };
    if !req.skus.is_empty() {
        items.retain(|i| req.skus.iter().any(|s| s == &i.sku));
    }
    let mut rules = load_rules_map(&pool, &cfg.marketplace_id).await.unwrap_or_default();

    if req.refresh_rules
        && !cfg.ebay_client_id.trim().is_empty()
        && !cfg.ebay_client_secret.trim().is_empty()
    {
        let http = ReqwestEbayClient::new();
        if let Ok(token) = fetch_app_token(&http, &cfg).await {
            let mut cat_ids: Vec<String> = items.iter().map(|i| i.category_id.clone()).collect();
            cat_ids.sort();
            cat_ids.dedup();
            for cat in cat_ids {
                if let Ok(fetched) = fetch_category_rules(&http, &cfg, &token, &cat).await {
                    let _ = save_category_rules(&pool, &cfg.marketplace_id, &fetched).await;
                    rules.insert(cat, fetched);
                }
            }
        }
    }

    let issues = validate_catalog(&items, &rules);
    let errors = issues.iter().filter(|i| i.level == ValidationLevel::Error).count();
    let warnings = issues.iter().filter(|i| i.level == ValidationLevel::Warning).count();

    (
        StatusCode::OK,
        Json(json!({
            "issues": issues,
            "errorCount": errors,
            "warningCount": warnings,
            "valid": errors == 0,
        })),
    )
        .into_response()
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExportCsvRequest {
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub include_listed: bool,
    #[serde(default)]
    pub force: bool,
    #[serde(default)]
    pub skus: Vec<String>,
}

pub async fn export_csv_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<ExportCsvRequest>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let mut items = match load_user_items(&pool, user.id).await {
        Ok(i) => i,
        Err(e) => {
            tracing::error!("export_csv load failed: {e}");
            return internal();
        }
    };
    if !req.skus.is_empty() {
        items.retain(|i| req.skus.iter().any(|s| s == &i.sku));
    }
    let action = req.action.as_deref().unwrap_or(ACTION_ADD);
    if !req.include_listed && action != ACTION_REVISE {
        items.retain(|i| i.listing_status != ListingStatus::Listed);
    }
    if items.is_empty() {
        return bad_request("No matching pending items to export");
    }

    let rules = load_rules_map(&pool, &cfg.marketplace_id).await.unwrap_or_default();
    let issues = validate_catalog(&items, &rules);
    if has_errors(&issues) && !req.force {
        let bad_skus: Vec<String> = skus_with_errors(&issues).into_iter().collect();
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "error": format!("Validation failed for SKUs: {}", bad_skus.join(", ")),
                "issues": issues,
            })),
        )
            .into_response();
    }

    match export_csv(&items, &cfg, &rules, action) {
        Ok(out) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"ebay_seller_hub_listings.csv\"".to_string(),
                ),
            ],
            out.csv_content,
        )
            .into_response(),
        Err(msg) => bad_request(msg),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResultsRequest {
    pub csv_content: String,
}

pub async fn import_results_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<ImportResultsRequest>,
) -> impl IntoResponse {
    let records = match parse_seller_hub_report(req.csv_content.as_bytes()) {
        Ok(r) => r,
        Err(msg) => return bad_request(msg),
    };

    let mut updated = 0usize;
    for rec in &records {
        // Never overwrite an already-listed item with a non-listed status.
        let res = sqlx::query(
            "UPDATE ebay_items SET \
             listing_status = CASE WHEN listing_status = 'listed' AND $3 <> 'listed' THEN listing_status ELSE $3 END, \
             ebay_item_id = CASE WHEN $4 <> '' THEN $4 ELSE ebay_item_id END, \
             status_message = CASE WHEN listing_status = 'listed' AND $3 <> 'listed' THEN status_message ELSE $5 END, \
             reported_at = now(), updated_at = now() \
             WHERE user_id = $1 AND sku = $2",
        )
        .bind(user.id)
        .bind(&rec.sku)
        .bind(rec.status.as_str())
        .bind(&rec.item_id)
        .bind(&rec.message)
        .execute(&*pool)
        .await;
        if let Ok(done) = res {
            if done.rows_affected() > 0 {
                updated += 1;
            }
        }
    }

    (
        StatusCode::OK,
        Json(json!({
            "parsed": records.len(),
            "updated": updated,
            "records": records,
        })),
    )
        .into_response()
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PublishRequest {
    #[serde(default)]
    pub skus: Vec<String>,
    #[serde(default)]
    pub force: bool,
}

pub async fn publish_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<PublishRequest>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    if cfg.ebay_client_id.trim().is_empty()
        || cfg.ebay_client_secret.trim().is_empty()
        || cfg.ebay_refresh_token.trim().is_empty()
    {
        return bad_request(
            "eBay API credentials and user refresh token must be configured in Settings before publishing",
        );
    }

    let mut items = match load_user_items(&pool, user.id).await {
        Ok(i) => i,
        Err(e) => {
            tracing::error!("publish load failed: {e}");
            return internal();
        }
    };
    if !req.skus.is_empty() {
        items.retain(|i| req.skus.iter().any(|s| s == &i.sku));
    } else {
        items.retain(|i| i.listing_status != ListingStatus::Listed);
    }
    if items.is_empty() {
        return bad_request("No pending items selected to publish");
    }

    let rules = load_rules_map(&pool, &cfg.marketplace_id).await.unwrap_or_default();
    let issues = validate_catalog(&items, &rules);
    if has_errors(&issues) && !req.force {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "error": "Validation errors must be fixed before publishing",
                "issues": issues,
            })),
        )
            .into_response();
    }

    let http = ReqwestEbayClient::new();
    let user_token = match refresh_user_token(&http, &cfg).await {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };

    let mut outcomes = Vec::with_capacity(items.len());
    for item in &items {
        let outcome =
            publish_item(&http, &cfg, &user_token, item, rules.get(&item.category_id)).await;
        let new_status = if outcome.ok { ListingStatus::Listed } else { ListingStatus::Failed };
        let _ = sqlx::query(
            "UPDATE ebay_items SET listing_status = $3, ebay_item_id = CASE WHEN $4 <> '' THEN $4 ELSE ebay_item_id END, \
             ebay_offer_id = CASE WHEN $5 <> '' THEN $5 ELSE ebay_offer_id END, \
             status_message = $6, reported_at = now(), updated_at = now() \
             WHERE user_id = $1 AND sku = $2",
        )
        .bind(user.id)
        .bind(&item.sku)
        .bind(new_status.as_str())
        .bind(&outcome.listing_id)
        .bind(&outcome.offer_id)
        .bind(&outcome.error)
        .execute(&*pool)
        .await;
        outcomes.push(outcome);
    }

    (StatusCode::OK, Json(json!({ "outcomes": outcomes }))).into_response()
}

// ---------------------------------------------------------------------------
// Category Search, Rules, Price Check & AI Vision Analysis
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CategorySearchQuery {
    pub q: String,
}

pub async fn search_categories_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Query(params): Query<CategorySearchQuery>,
) -> impl IntoResponse {
    if params.q.trim().is_empty() {
        return bad_request("Query 'q' must not be empty");
    }
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let http = ReqwestEbayClient::new();
    let q_trimmed = params.q.trim();
    if let Ok(token) = fetch_app_token(&http, &cfg).await {
        if let Ok(suggestions) = find_categories(&http, &cfg, &token, q_trimmed).await {
            if !suggestions.is_empty() {
                return (
                    StatusCode::OK,
                    Json(json!({ "suggestions": suggestions, "source": "ebay" })),
                )
                    .into_response();
            }
        }
    }
    let local = suggest_local_categories(q_trimmed, &cfg.marketplace_id);
    (StatusCode::OK, Json(json!({ "suggestions": local, "source": "local" }))).into_response()
}

#[derive(Debug, Deserialize, Default)]
pub struct RulesQuery {
    #[serde(default)]
    pub refresh: bool,
}

pub async fn get_category_rules_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Path(category_id): Path<String>,
    Query(query): Query<RulesQuery>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    if !query.refresh {
        if let Ok(map) = load_rules_map(&pool, &cfg.marketplace_id).await {
            if let Some(cached) = map.get(&category_id) {
                return (StatusCode::OK, Json(json!({ "rules": cached, "cached": true })))
                    .into_response();
            }
        }
    }

    let http = ReqwestEbayClient::new();
    let token = match fetch_app_token(&http, &cfg).await {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };
    match fetch_category_rules(&http, &cfg, &token, &category_id).await {
        Ok(rules) => {
            let _ = save_category_rules(&pool, &cfg.marketplace_id, &rules).await;
            (StatusCode::OK, Json(json!({ "rules": rules, "cached": false }))).into_response()
        }
        Err(msg) => bad_request(msg),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceCheckRequest {
    pub query: String,
    #[serde(default)]
    pub category_id: Option<String>,
    #[serde(default)]
    pub condition: Option<String>,
    #[serde(default = "default_price_limit")]
    pub limit: usize,
}

fn default_price_limit() -> usize {
    30
}

pub async fn price_check_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<PriceCheckRequest>,
) -> impl IntoResponse {
    if req.query.trim().is_empty() {
        return bad_request("Query must not be empty");
    }
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let http = ReqwestEbayClient::new();
    let token = match fetch_app_token(&http, &cfg).await {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };
    match price_check(
        &http,
        &cfg,
        &token,
        req.query.trim(),
        req.category_id.as_deref(),
        req.condition.as_deref(),
        req.limit,
    )
    .await
    {
        Ok(summary) => (StatusCode::OK, Json(json!(summary))).into_response(),
        Err(msg) => bad_request(msg),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeRequest {
    #[serde(default)]
    pub temp_image_ids: Vec<Uuid>,
    #[serde(default)]
    pub image_urls: Vec<String>,
    #[serde(default)]
    pub hint: String,
    #[serde(default = "default_lang")]
    pub language: String,
}

fn default_lang() -> String {
    "de".to_string()
}

pub async fn analyze_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<AnalyzeRequest>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    if cfg.llm_base_url.trim().is_empty() || cfg.llm_model.trim().is_empty() {
        return bad_request("LLM base URL and model must be configured in Settings");
    }

    let mut inputs = Vec::new();
    for img_id in &req.temp_image_ids {
        let row = sqlx::query(
            "SELECT storage_path, bytes FROM ebay_temp_images WHERE id = $1 AND user_id = $2 AND expires_at > now()",
        )
        .bind(img_id)
        .bind(user.id)
        .fetch_optional(&*pool)
        .await;
        match row {
            Ok(Some(r)) => {
                let sp: Option<String> = r.try_get("storage_path").ok().flatten();
                let db_bytes: Vec<u8> = r.try_get("bytes").unwrap_or_default();
                let bytes = read_blob_bytes(sp.as_deref(), db_bytes);
                if !bytes.is_empty() {
                    inputs.push(VisionImageInput::JpegBytes(bytes));
                }
            }
            Ok(None) => return not_found(format!("Temporary image {img_id} not found or expired")),
            Err(e) => {
                tracing::error!("analyze_handler image query failed: {e}");
                return internal();
            }
        }
    }

    for url in &req.image_urls {
        match validate_external_image_url(url) {
            Ok(valid) => inputs.push(VisionImageInput::HttpsUrl(valid.to_string())),
            Err(msg) => return bad_request(format!("Unsafe image URL: {msg}")),
        }
    }

    if inputs.is_empty() {
        return bad_request("Provide at least one tempImageId or https:// imageUrl");
    }

    let llm = ReqwestLlmClient::new();
    match analyze_images_with_llm(
        &llm,
        &cfg.llm_base_url,
        &cfg.llm_model,
        &cfg.llm_api_key,
        &inputs,
        &req.hint,
        &req.language,
    )
    .await
    {
        Ok(mut articles) => {
            let ebay_http = ReqwestEbayClient::new();
            let app_token = fetch_app_token(&ebay_http, &cfg).await.ok();
            for draft in &mut articles {
                let query = if !draft.category_query.trim().is_empty() {
                    draft.category_query.trim().to_string()
                } else {
                    format!("{} {} {}", draft.title, draft.brand, draft.model)
                };
                if draft.category_id.trim().is_empty() || draft.category_name.trim().is_empty() {
                    let mut resolved = None;
                    if let Some(ref token) = app_token {
                        if let Ok(sugs) = find_categories(&ebay_http, &cfg, token, &query).await {
                            resolved = sugs.into_iter().next();
                        }
                    }
                    if resolved.is_none() {
                        resolved = suggest_local_categories(
                            &format!("{} {} {}", query, draft.title, draft.brand),
                            &cfg.marketplace_id,
                        )
                        .into_iter()
                        .next();
                    }
                    if let Some(best) = resolved {
                        if draft.category_id.trim().is_empty() {
                            draft.category_id = best.category_id;
                        }
                        if draft.category_name.trim().is_empty() {
                            draft.category_name = best.category_name;
                        }
                    }
                }
            }
            (StatusCode::OK, Json(json!({ "articles": articles }))).into_response()
        }
        Err(msg) => bad_request(msg),
    }
}

// ---------------------------------------------------------------------------
// Temporary Images (Upload, Crop, Split, Public Serve, Check)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Base64ImageUploadRequest {
    #[serde(default = "default_filename")]
    filename: String,
    data_base64: String,
    #[serde(default)]
    ttl_hours: Option<i64>,
    #[serde(default)]
    max_edge: Option<u32>,
}

fn default_filename() -> String {
    "upload.jpg".to_string()
}

fn build_public_image_url_with_override(
    headers: &HeaderMap,
    user_public_url: &str,
    token: &str,
) -> String {
    let custom = user_public_url.trim().trim_end_matches('/');
    if !custom.is_empty() {
        return format!("{custom}/api/tools/ebay/images/{token}");
    }
    if let Ok(base) = std::env::var("PUBLIC_BASE_URL") {
        let trimmed = base.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return format!("{trimmed}/api/tools/ebay/images/{token}");
        }
    }
    if let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) {
        let proto = headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .filter(|p| *p == "https" || *p == "http")
            .unwrap_or_else(|| {
                if host.starts_with("localhost") || host.starts_with("127.0.0.1") {
                    "http"
                } else {
                    "https"
                }
            });
        return format!("{proto}://{host}/api/tools/ebay/images/{token}");
    }
    format!("/api/tools/ebay/images/{token}")
}

async fn upload_to_imgbb(
    api_key: &str,
    filename: &str,
    jpeg_bytes: &[u8],
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("ImgBB HTTP client error: {e}"))?;
    let b64_img = B64.encode(jpeg_bytes);
    let resp = client
        .post("https://api.imgbb.com/1/upload")
        .form(&[("key", api_key.trim()), ("image", b64_img.as_str()), ("name", filename)])
        .send()
        .await
        .map_err(|e| format!("ImgBB upload request failed: {e}"))?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| format!("ImgBB response JSON error: {e}"))?;
    if !status.is_success() {
        return Err(format!("ImgBB error ({status}): {body}"));
    }
    body.pointer("/data/url")
        .and_then(|v| v.as_str())
        .or_else(|| body.pointer("/data/display_url").and_then(|v| v.as_str()))
        .map(|s| s.to_string())
        .ok_or_else(|| "ImgBB response missing data.url".to_string())
}

fn generate_public_token() -> String {
    let mut b = [0u8; 18];
    rand::rng().fill_bytes(&mut b);
    hex::encode(b)
}

async fn store_temp_image(
    pool: &PgPool,
    headers: &HeaderMap,
    user_id: Uuid,
    filename: String,
    raw_bytes: &[u8],
    ttl_hours: i64,
    max_edge: u32,
) -> Result<Value, (StatusCode, String)> {
    // Lazy cleanup of expired temporary images (Postgres rows + disk blobs)
    cleanup_expired_temp_images(pool).await;

    let orig_info = inspect_image(raw_bytes).map_err(|m| (StatusCode::BAD_REQUEST, m))?;
    let processed = prepare_jpeg(raw_bytes, max_edge).map_err(|m| (StatusCode::BAD_REQUEST, m))?;
    let ttl_clamped = ttl_hours.clamp(1, 24 * 30);
    let expires_at = Utc::now() + Duration::hours(ttl_clamped);
    let id = Uuid::new_v4();
    let token = generate_public_token();
    let clean_name = filename
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .take(80)
        .collect::<String>();
    let final_name = if clean_name.is_empty() { "image.jpg".to_string() } else { clean_name };

    let mut storage_path: Option<String> = None;
    let mut db_bytes: Vec<u8> = processed.bytes.clone();
    if let Some(dir) = image_storage_dir() {
        let rel = format!("{token}.jpg");
        if let Some(full) = safe_blob_path(&dir, &rel) {
            if let Err(e) =
                std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&full, &processed.bytes))
            {
                tracing::warn!(
                    "Disk blob write failed for {:?}, falling back to Postgres BYTEA: {e}",
                    full
                );
            } else {
                storage_path = Some(rel);
                db_bytes = Vec::new();
            }
        }
    }

    sqlx::query(
        "INSERT INTO ebay_temp_images (id, user_id, public_token, filename, content_type, width, height, bytes, storage_path, expires_at) \
         VALUES ($1, $2, $3, $4, 'image/jpeg', $5, $6, $7, $8, $9)",
    )
    .bind(id)
    .bind(user_id)
    .bind(&token)
    .bind(&final_name)
    .bind(processed.width as i32)
    .bind(processed.height as i32)
    .bind(&db_bytes)
    .bind(&storage_path)
    .bind(expires_at)
    .execute(pool)
    .await
    .map_err(|e| {
        remove_blob_file(storage_path.as_deref());
        tracing::error!("store_temp_image insert failed: {e}");
        (StatusCode::INTERNAL_SERVER_ERROR, "internal".to_string())
    })?;

    let cfg = load_user_config(pool, user_id).await.unwrap_or_default();
    let mut public_url =
        build_public_image_url_with_override(headers, &cfg.image_host_public_url, &token);
    let mut cloud_hosted = !cfg.image_host_public_url.trim().is_empty();
    if cfg.image_host_provider.eq_ignore_ascii_case("imgbb")
        && !cfg.image_host_api_key.trim().is_empty()
    {
        match upload_to_imgbb(&cfg.image_host_api_key, &final_name, &processed.bytes).await {
            Ok(cloud_url) => {
                public_url = cloud_url;
                cloud_hosted = true;
            }
            Err(e) => {
                tracing::warn!("ImgBB upload failed, falling back to local publicUrl: {e}");
            }
        }
    }

    Ok(json!({
        "id": id.to_string(),
        "token": token,
        "filename": final_name,
        "width": processed.width,
        "height": processed.height,
        "bytes": processed.bytes.len(),
        "isLargeEnough": orig_info.is_large_enough,
        "publicUrl": public_url,
        "cloudHosted": cloud_hosted,
        "expiresAt": expires_at.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
    }))
}

fn image_storage_dir() -> Option<std::path::PathBuf> {
    std::env::var("EBAY_IMAGE_STORAGE_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from)
}

fn safe_blob_path(dir: &std::path::Path, rel: &str) -> Option<std::path::PathBuf> {
    let trimmed = rel.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return None;
    }
    Some(dir.join(trimmed))
}

fn read_blob_bytes(storage_path: Option<&str>, db_bytes: Vec<u8>) -> Vec<u8> {
    if let (Some(rel), Some(dir)) = (storage_path, image_storage_dir()) {
        if let Some(full) = safe_blob_path(&dir, rel) {
            if let Ok(disk_bytes) = std::fs::read(&full) {
                return disk_bytes;
            }
        }
    }
    db_bytes
}

fn remove_blob_file(storage_path: Option<&str>) {
    if let (Some(rel), Some(dir)) = (storage_path, image_storage_dir()) {
        if let Some(full) = safe_blob_path(&dir, rel) {
            let _ = std::fs::remove_file(full);
        }
    }
}

async fn cleanup_expired_temp_images(pool: &PgPool) {
    if let Ok(rows) =
        sqlx::query("DELETE FROM ebay_temp_images WHERE expires_at <= now() RETURNING storage_path")
            .fetch_all(pool)
            .await
    {
        for r in rows {
            let rel: Option<String> = r.try_get("storage_path").ok().flatten();
            remove_blob_file(rel.as_deref());
        }
    }
}

pub async fn upload_temp_image(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    req: Request,
) -> impl IntoResponse {
    let headers = req.headers().clone();
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut filename = default_filename();
    let mut ttl_hours = DEFAULT_TEMP_IMAGE_TTL_HOURS;
    let mut max_edge = DEFAULT_MAX_EDGE_PX;
    let raw_bytes: Vec<u8>;

    if content_type.starts_with("multipart/form-data") {
        let mut multipart = match Multipart::from_request(req, &()).await {
            Ok(m) => m,
            Err(e) => return bad_request(format!("Invalid multipart payload: {e}")),
        };
        let mut file_bytes: Option<Vec<u8>> = None;
        while let Ok(Some(field)) = multipart.next_field().await {
            let name = field.name().unwrap_or("").to_string();
            if name == "file" {
                if let Some(fname) = field.file_name() {
                    filename = fname.to_string();
                }
                match field.bytes().await {
                    Ok(b) => file_bytes = Some(b.to_vec()),
                    Err(e) => return bad_request(format!("Failed reading uploaded file: {e}")),
                }
            } else if name == "ttlHours" {
                if let Ok(txt) = field.text().await {
                    if let Ok(v) = txt.trim().parse::<i64>() {
                        ttl_hours = v;
                    }
                }
            } else if name == "maxEdge" {
                if let Ok(txt) = field.text().await {
                    if let Ok(v) = txt.trim().parse::<u32>() {
                        max_edge = v;
                    }
                }
            }
        }
        let Some(bytes) = file_bytes else {
            return bad_request("Multipart request must include a 'file' field");
        };
        raw_bytes = bytes;
    } else {
        let body = match axum::body::to_bytes(req.into_body(), 10 * 1024 * 1024).await {
            Ok(b) => b,
            Err(_) => return bad_request("Request body too large or unreadable"),
        };
        let payload: Base64ImageUploadRequest = match serde_json::from_slice(&body) {
            Ok(p) => p,
            Err(e) => return bad_request(format!("Invalid upload JSON: {e}")),
        };
        filename = payload.filename;
        ttl_hours = payload.ttl_hours.unwrap_or(DEFAULT_TEMP_IMAGE_TTL_HOURS);
        max_edge = payload.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX);
        let b64_clean = payload
            .data_base64
            .split_once("base64,")
            .map(|(_, rest)| rest)
            .unwrap_or(&payload.data_base64)
            .trim();
        raw_bytes = match B64.decode(b64_clean) {
            Ok(b) => b,
            Err(_) => return bad_request("Invalid base64 image data"),
        };
    }

    match store_temp_image(&pool, &headers, user.id, filename, &raw_bytes, ttl_hours, max_edge)
        .await
    {
        Ok(val) => (StatusCode::CREATED, Json(val)).into_response(),
        Err((status, msg)) => (status, Json(json!({ "error": msg }))).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRequest {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    #[serde(default)]
    pub max_edge: Option<u32>,
    #[serde(default)]
    pub ttl_hours: Option<i64>,
}

async fn load_temp_image_by_id_or_token(
    pool: &PgPool,
    user_id: Uuid,
    id_or_token: &str,
    default_name: &str,
) -> Result<Option<(String, Vec<u8>)>, sqlx::Error> {
    let row = if let Ok(uuid) = Uuid::parse_str(id_or_token.trim()) {
        sqlx::query(
            "SELECT filename, storage_path, bytes FROM ebay_temp_images WHERE id = $1 AND user_id = $2 AND expires_at > now()",
        )
        .bind(uuid)
        .bind(user_id)
        .fetch_optional(pool)
        .await?
    } else {
        sqlx::query(
            "SELECT filename, storage_path, bytes FROM ebay_temp_images WHERE public_token = $1 AND user_id = $2 AND expires_at > now()",
        )
        .bind(id_or_token.trim())
        .bind(user_id)
        .fetch_optional(pool)
        .await?
    };

    Ok(row.map(|r| {
        let sp: Option<String> = r.try_get("storage_path").ok().flatten();
        let db_bytes: Vec<u8> = r.try_get("bytes").unwrap_or_default();
        (
            r.try_get("filename").unwrap_or_else(|_| default_name.to_string()),
            read_blob_bytes(sp.as_deref(), db_bytes),
        )
    }))
}

pub async fn crop_temp_image_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    headers: HeaderMap,
    Path(id_or_token): Path<String>,
    Json(req): Json<CropRequest>,
) -> impl IntoResponse {
    let (filename, bytes) =
        match load_temp_image_by_id_or_token(&pool, user.id, &id_or_token, "crop.jpg").await {
            Ok(Some(pair)) => pair,
            Ok(None) => return not_found("Image not found or expired"),
            Err(e) => {
                tracing::error!("crop_temp_image_handler query failed: {e}");
                return internal();
            }
        };

    let cropped = match crop_image(
        &bytes,
        req.left,
        req.top,
        req.right,
        req.bottom,
        req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX),
    ) {
        Ok(c) => c,
        Err(msg) => return bad_request(msg),
    };

    match store_temp_image(
        &pool,
        &headers,
        user.id,
        format!("crop_{filename}"),
        &cropped.bytes,
        req.ttl_hours.unwrap_or(DEFAULT_TEMP_IMAGE_TTL_HOURS),
        req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX),
    )
    .await
    {
        Ok(val) => (StatusCode::CREATED, Json(val)).into_response(),
        Err((status, msg)) => (status, Json(json!({ "error": msg }))).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RotateRequest {
    pub degrees: i32,
    #[serde(default)]
    pub max_edge: Option<u32>,
    #[serde(default)]
    pub ttl_hours: Option<i64>,
}

pub async fn rotate_temp_image_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    headers: HeaderMap,
    Path(id_or_token): Path<String>,
    Json(req): Json<RotateRequest>,
) -> impl IntoResponse {
    let (filename, bytes) =
        match load_temp_image_by_id_or_token(&pool, user.id, &id_or_token, "rotated.jpg").await {
            Ok(Some(pair)) => pair,
            Ok(None) => return not_found("Image not found or expired"),
            Err(e) => {
                tracing::error!("rotate_temp_image_handler query failed: {e}");
                return internal();
            }
        };

    let rotated =
        match rotate_image(&bytes, req.degrees, req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX)) {
            Ok(r) => r,
            Err(msg) => return bad_request(msg),
        };

    let base_name = filename.trim_start_matches("rot_");
    match store_temp_image(
        &pool,
        &headers,
        user.id,
        format!("rot_{base_name}"),
        &rotated.bytes,
        req.ttl_hours.unwrap_or(DEFAULT_TEMP_IMAGE_TTL_HOURS),
        req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX),
    )
    .await
    {
        Ok(val) => (StatusCode::CREATED, Json(val)).into_response(),
        Err((status, msg)) => (status, Json(json!({ "error": msg }))).into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitRequest {
    pub columns: u32,
    #[serde(default = "default_one")]
    pub rows: u32,
    #[serde(default)]
    pub max_edge: Option<u32>,
    #[serde(default)]
    pub ttl_hours: Option<i64>,
}

fn default_one() -> u32 {
    1
}

pub async fn split_temp_image_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<SplitRequest>,
) -> impl IntoResponse {
    let row = sqlx::query(
        "SELECT filename, storage_path, bytes FROM ebay_temp_images WHERE id = $1 AND user_id = $2 AND expires_at > now()",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&*pool)
    .await;
    let (filename, bytes): (String, Vec<u8>) = match row {
        Ok(Some(r)) => {
            let sp: Option<String> = r.try_get("storage_path").ok().flatten();
            let db_bytes: Vec<u8> = r.try_get("bytes").unwrap_or_default();
            (
                r.try_get("filename").unwrap_or_else(|_| "split.jpg".to_string()),
                read_blob_bytes(sp.as_deref(), db_bytes),
            )
        }
        Ok(None) => return not_found("Image not found or expired"),
        Err(e) => {
            tracing::error!("split_temp_image_handler query failed: {e}");
            return internal();
        }
    };

    let tiles = match split_grid(
        &bytes,
        req.columns,
        req.rows,
        req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX),
    ) {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };

    let mut created = Vec::with_capacity(tiles.len());
    for (idx, tile) in tiles.iter().enumerate() {
        match store_temp_image(
            &pool,
            &headers,
            user.id,
            format!("part{}_{}", idx + 1, filename),
            &tile.bytes,
            req.ttl_hours.unwrap_or(DEFAULT_TEMP_IMAGE_TTL_HOURS),
            req.max_edge.unwrap_or(DEFAULT_MAX_EDGE_PX),
        )
        .await
        {
            Ok(val) => created.push(val),
            Err((status, msg)) => return (status, Json(json!({ "error": msg }))).into_response(),
        }
    }

    (StatusCode::CREATED, Json(json!({ "images": created }))).into_response()
}

pub async fn list_temp_images_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let cfg = load_user_config(&pool, user.id).await.unwrap_or_default();
    let rows = sqlx::query(
        "SELECT id, public_token, filename, width, height, storage_path, octet_length(bytes) AS size_bytes, expires_at \
         FROM ebay_temp_images WHERE user_id = $1 AND expires_at > now() ORDER BY created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&*pool)
    .await;
    match rows {
        Ok(list) => {
            let storage_dir = image_storage_dir();
            let images: Vec<Value> = list
                .iter()
                .map(|r| {
                    let token: String = r.try_get("public_token").unwrap_or_default();
                    let db_size: i64 =
                        r.try_get::<i32, _>("size_bytes").map(|v| v as i64).unwrap_or(0);
                    let size_bytes = if db_size > 0 {
                        db_size
                    } else if let (Some(ref dir), Some(rel)) = (
                        &storage_dir,
                        r.try_get::<Option<String>, _>("storage_path").ok().flatten(),
                    ) {
                        safe_blob_path(dir, &rel)
                            .and_then(|p| std::fs::metadata(p).ok())
                            .map(|m| m.len() as i64)
                            .unwrap_or(0)
                    } else {
                        0
                    };
                    json!({
                        "id": r.try_get::<Uuid, _>("id").unwrap_or_default().to_string(),
                        "token": token,
                        "filename": r.try_get::<String, _>("filename").unwrap_or_default(),
                        "width": r.try_get::<i32, _>("width").unwrap_or(0),
                        "height": r.try_get::<i32, _>("height").unwrap_or(0),
                        "bytes": size_bytes,
                        "publicUrl": build_public_image_url_with_override(&headers, &cfg.image_host_public_url, &token),
                        "expiresAt": r.try_get::<chrono::DateTime<chrono::Utc>, _>("expires_at")
                            .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
                            .unwrap_or_default(),
                    })
                })
                .collect();
            (StatusCode::OK, Json(json!({ "images": images }))).into_response()
        }
        Err(e) => {
            tracing::error!("list_temp_images_handler failed: {e}");
            internal()
        }
    }
}

pub async fn delete_temp_image_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Path(id): Path<Uuid>,
) -> impl IntoResponse {
    match sqlx::query(
        "DELETE FROM ebay_temp_images WHERE id = $1 AND user_id = $2 RETURNING storage_path",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&*pool)
    .await
    {
        Ok(Some(row)) => {
            let rel: Option<String> = row.try_get("storage_path").ok().flatten();
            remove_blob_file(rel.as_deref());
            (StatusCode::OK, Json(json!({ "deleted": true }))).into_response()
        }
        Ok(None) => not_found("Image not found"),
        Err(e) => {
            tracing::error!("delete_temp_image_handler failed: {e}");
            internal()
        }
    }
}

/// Public unauthenticated image endpoint so eBay Seller Hub CSV & Inventory API can fetch images.
pub async fn serve_public_temp_image(
    Extension(pool): Extension<Arc<PgPool>>,
    Path(token): Path<String>,
) -> impl IntoResponse {
    let row = sqlx::query(
        "SELECT content_type, storage_path, bytes FROM ebay_temp_images WHERE public_token = $1 AND expires_at > now()",
    )
    .bind(&token)
    .fetch_optional(&*pool)
    .await;

    match row {
        Ok(Some(r)) => {
            let content_type: String =
                r.try_get("content_type").unwrap_or_else(|_| "image/jpeg".to_string());
            let sp: Option<String> = r.try_get("storage_path").ok().flatten();
            let db_bytes: Vec<u8> = r.try_get("bytes").unwrap_or_default();
            let bytes = read_blob_bytes(sp.as_deref(), db_bytes);
            if bytes.is_empty() {
                return not_found("Image blob missing");
            }
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, content_type),
                    (header::CACHE_CONTROL, "public, max-age=3600".to_string()),
                    (
                        header::HeaderName::from_static("cross-origin-resource-policy"),
                        "cross-origin".to_string(),
                    ),
                ],
                Bytes::from(bytes),
            )
                .into_response()
        }
        Ok(None) => not_found("Image not found or expired"),
        Err(e) => {
            tracing::error!("serve_public_temp_image failed: {e}");
            internal()
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckImagesRequest {
    pub urls: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCheckStatus {
    pub url: String,
    pub ok: bool,
    pub detail: String,
}

pub async fn check_images_handler(
    AuthenticatedUser(_user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<CheckImagesRequest>,
) -> impl IntoResponse {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut results = Vec::with_capacity(req.urls.len());
    for raw_url in req.urls.into_iter().take(48) {
        if let Some((_, token)) = raw_url.split_once("/api/tools/ebay/images/") {
            let clean_token = token.split('?').next().unwrap_or(token);
            let exists = sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM ebay_temp_images WHERE public_token = $1 AND expires_at > now()",
            )
            .bind(clean_token)
            .fetch_one(&*pool)
            .await
            .unwrap_or(0);
            results.push(ImageCheckStatus {
                url: raw_url,
                ok: exists > 0,
                detail: if exists > 0 {
                    "Hosted temp image active".to_string()
                } else {
                    "Temp image expired or missing".to_string()
                },
            });
            continue;
        }

        if let Err(msg) = validate_external_image_url(&raw_url) {
            results.push(ImageCheckStatus { url: raw_url, ok: false, detail: msg });
            continue;
        }

        match client.get(&raw_url).header("User-Agent", "Mozilla/5.0").send().await {
            Ok(resp) => {
                let status = resp.status();
                let ctype = resp
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                let body = resp.bytes().await.unwrap_or_default();
                let is_img = ctype.starts_with("image/")
                    || body.starts_with(&[0xff, 0xd8])
                    || body.starts_with(b"\x89PNG");
                let ok = status.is_success() && is_img;
                results.push(ImageCheckStatus {
                    url: raw_url,
                    ok,
                    detail: format!("HTTP {} ({})", status.as_u16(), ctype),
                });
            }
            Err(e) => results.push(ImageCheckStatus {
                url: raw_url,
                ok: false,
                detail: format!("Fetch failed: {e}"),
            }),
        }
    }

    (StatusCode::OK, Json(json!({ "results": results }))).into_response()
}

// ---------------------------------------------------------------------------
// Settings, eBay OAuth, Business Policies & AI Agent PAT Tokens
// ---------------------------------------------------------------------------

pub async fn get_settings_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };

    let row = sqlx::query(
        "SELECT ebay_client_id_enc, ebay_client_secret_enc, ebay_refresh_token_enc, llm_api_key_enc, image_host_api_key_enc \
         FROM ebay_user_settings WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_optional(&*pool)
    .await
    .ok()
    .flatten();

    let has_user_ebay_keys = row
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("ebay_client_id_enc").ok().flatten())
        .is_some_and(|s| !s.is_empty());
    let has_ebay_refresh_token = row
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("ebay_refresh_token_enc").ok().flatten())
        .is_some_and(|s| !s.is_empty());
    let has_llm_api_key = row
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("llm_api_key_enc").ok().flatten())
        .is_some_and(|s| !s.is_empty());
    let has_image_host_api_key = row
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("image_host_api_key_enc").ok().flatten())
        .is_some_and(|s| !s.is_empty());

    let has_server_ebay_app_keys = std::env::var("EBAY_CLIENT_ID")
        .is_ok_and(|v| !v.trim().is_empty())
        && std::env::var("EBAY_CLIENT_SECRET").is_ok_and(|v| !v.trim().is_empty());

    let can_publish = (has_user_ebay_keys || has_server_ebay_app_keys)
        && has_ebay_refresh_token
        && !cfg.fulfillment_policy_id.is_empty()
        && !cfg.payment_policy_id.is_empty()
        && !cfg.return_policy_id.is_empty();

    (
        StatusCode::OK,
        Json(json!({
            "environment": cfg.environment,
            "marketplaceId": cfg.marketplace_id,
            "itemLocation": cfg.item_location,
            "postalCode": cfg.postal_code,
            "dispatchDays": cfg.dispatch_days,
            "shippingService": cfg.shipping_service,
            "shippingCost": cfg.shipping_cost,
            "returnsOption": cfg.returns_option,
            "auctionDays": cfg.auction_days,
            "merchantLocationKey": cfg.merchant_location_key,
            "fulfillmentPolicyId": cfg.fulfillment_policy_id,
            "paymentPolicyId": cfg.payment_policy_id,
            "returnPolicyId": cfg.return_policy_id,
            "ebayRedirectUri": cfg.ebay_redirect_uri,
            "llmBaseUrl": cfg.llm_base_url,
            "llmModel": cfg.llm_model,
            "driveFolderHint": cfg.drive_folder_hint,
            "imageHostProvider": cfg.image_host_provider,
            "imageHostPublicUrl": cfg.image_host_public_url,
            "hasImageHostApiKey": has_image_host_api_key,
            "hasEbayCredentials": has_user_ebay_keys || has_server_ebay_app_keys,
            "hasUserEbayCredentials": has_user_ebay_keys,
            "hasEbayRefreshToken": has_ebay_refresh_token,
            "hasLlmApiKey": has_llm_api_key,
            "canPublish": can_publish,
        })),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsRequest {
    pub environment: Option<String>,
    pub marketplace_id: Option<String>,
    pub item_location: Option<String>,
    pub postal_code: Option<String>,
    pub dispatch_days: Option<i32>,
    pub shipping_service: Option<String>,
    pub shipping_cost: Option<f64>,
    pub returns_option: Option<String>,
    pub auction_days: Option<i32>,
    pub merchant_location_key: Option<String>,
    pub fulfillment_policy_id: Option<String>,
    pub payment_policy_id: Option<String>,
    pub return_policy_id: Option<String>,
    pub ebay_redirect_uri: Option<String>,
    pub llm_base_url: Option<String>,
    pub llm_model: Option<String>,
    pub drive_folder_hint: Option<String>,
    pub image_host_provider: Option<String>,
    pub image_host_public_url: Option<String>,
    pub image_host_api_key: Option<String>,
    pub ebay_client_id: Option<String>,
    pub ebay_client_secret: Option<String>,
    pub ebay_refresh_token: Option<String>,
    pub llm_api_key: Option<String>,
    #[serde(default)]
    pub clear_ebay_credentials: bool,
    #[serde(default)]
    pub clear_llm_api_key: bool,
    #[serde(default)]
    pub clear_image_host_api_key: bool,
}

pub async fn update_settings_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<UpdateSettingsRequest>,
) -> impl IntoResponse {
    let cur = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };

    let existing_enc = sqlx::query(
        "SELECT ebay_client_id_enc, ebay_client_secret_enc, ebay_refresh_token_enc, llm_api_key_enc, image_host_api_key_enc \
         FROM ebay_user_settings WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_optional(&*pool)
    .await
    .ok()
    .flatten();

    let mut cid_enc = existing_enc
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("ebay_client_id_enc").ok().flatten());
    let mut csec_enc = existing_enc
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("ebay_client_secret_enc").ok().flatten());
    let mut rtok_enc = existing_enc
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("ebay_refresh_token_enc").ok().flatten());
    let mut llm_enc = existing_enc
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("llm_api_key_enc").ok().flatten());
    let mut img_host_enc = existing_enc
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("image_host_api_key_enc").ok().flatten());

    if req.clear_ebay_credentials {
        cid_enc = None;
        csec_enc = None;
        rtok_enc = None;
    } else {
        if let Some(v) = req.ebay_client_id.filter(|s| !s.trim().is_empty()) {
            cid_enc = Some(match encrypt_secret(v.trim()) {
                Ok(e) => e,
                Err(_) => return internal(),
            });
        }
        if let Some(v) = req.ebay_client_secret.filter(|s| !s.trim().is_empty()) {
            csec_enc = Some(match encrypt_secret(v.trim()) {
                Ok(e) => e,
                Err(_) => return internal(),
            });
        }
        if let Some(v) = req.ebay_refresh_token.filter(|s| !s.trim().is_empty()) {
            rtok_enc = Some(match encrypt_secret(v.trim()) {
                Ok(e) => e,
                Err(_) => return internal(),
            });
        }
    }

    if req.clear_llm_api_key {
        llm_enc = None;
    } else if let Some(v) = req.llm_api_key.filter(|s| !s.trim().is_empty()) {
        llm_enc = Some(match encrypt_secret(v.trim()) {
            Ok(e) => e,
            Err(_) => return internal(),
        });
    }

    if req.clear_image_host_api_key {
        img_host_enc = None;
    } else if let Some(v) = req.image_host_api_key.filter(|s| !s.trim().is_empty()) {
        img_host_enc = Some(match encrypt_secret(v.trim()) {
            Ok(e) => e,
            Err(_) => return internal(),
        });
    }

    let env = req.environment.unwrap_or(cur.environment);
    let mkt = req.marketplace_id.unwrap_or(cur.marketplace_id);
    let loc = req.item_location.unwrap_or(cur.item_location);
    let zip = req.postal_code.unwrap_or(cur.postal_code);
    let dispatch = req.dispatch_days.unwrap_or(cur.dispatch_days).clamp(0, 30);
    let ship_svc =
        normalise_shipping_service_code(&req.shipping_service.unwrap_or(cur.shipping_service))
            .to_string();
    let ship_cost = req.shipping_cost.unwrap_or(cur.shipping_cost).max(0.0);
    let returns_opt = req.returns_option.unwrap_or(cur.returns_option);
    let auction_days = req.auction_days.unwrap_or(cur.auction_days).clamp(1, 30);
    let merch_loc = req.merchant_location_key.unwrap_or(cur.merchant_location_key);
    let f_pol = req.fulfillment_policy_id.unwrap_or(cur.fulfillment_policy_id);
    let p_pol = req.payment_policy_id.unwrap_or(cur.payment_policy_id);
    let r_pol = req.return_policy_id.unwrap_or(cur.return_policy_id);
    let redir = req.ebay_redirect_uri.unwrap_or(cur.ebay_redirect_uri);
    let llm_url = req.llm_base_url.unwrap_or(cur.llm_base_url);
    let llm_model = req.llm_model.unwrap_or(cur.llm_model);
    let drive_hint = req.drive_folder_hint.unwrap_or(cur.drive_folder_hint);
    let img_host_provider =
        req.image_host_provider.unwrap_or(cur.image_host_provider).trim().to_ascii_lowercase();
    let img_host_provider = if matches!(img_host_provider.as_str(), "local" | "imgbb" | "drive") {
        img_host_provider
    } else {
        "local".to_string()
    };
    let img_host_public_url = req
        .image_host_public_url
        .unwrap_or(cur.image_host_public_url)
        .trim()
        .trim_end_matches('/')
        .to_string();

    let res = sqlx::query(
        "INSERT INTO ebay_user_settings (user_id, environment, marketplace_id, item_location, postal_code, \
         dispatch_days, shipping_service, shipping_cost, returns_option, auction_days, merchant_location_key, \
         fulfillment_policy_id, payment_policy_id, return_policy_id, ebay_client_id_enc, ebay_client_secret_enc, \
         ebay_refresh_token_enc, ebay_redirect_uri, llm_base_url, llm_model, llm_api_key_enc, drive_folder_hint, \
         image_host_provider, image_host_public_url, image_host_api_key_enc, updated_at) \
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25, now()) \
         ON CONFLICT (user_id) DO UPDATE SET \
         environment=EXCLUDED.environment, marketplace_id=EXCLUDED.marketplace_id, item_location=EXCLUDED.item_location, \
         postal_code=EXCLUDED.postal_code, dispatch_days=EXCLUDED.dispatch_days, shipping_service=EXCLUDED.shipping_service, \
         shipping_cost=EXCLUDED.shipping_cost, returns_option=EXCLUDED.returns_option, auction_days=EXCLUDED.auction_days, \
         merchant_location_key=EXCLUDED.merchant_location_key, fulfillment_policy_id=EXCLUDED.fulfillment_policy_id, \
         payment_policy_id=EXCLUDED.payment_policy_id, return_policy_id=EXCLUDED.return_policy_id, \
         ebay_client_id_enc=EXCLUDED.ebay_client_id_enc, ebay_client_secret_enc=EXCLUDED.ebay_client_secret_enc, \
         ebay_refresh_token_enc=EXCLUDED.ebay_refresh_token_enc, ebay_redirect_uri=EXCLUDED.ebay_redirect_uri, \
         llm_base_url=EXCLUDED.llm_base_url, llm_model=EXCLUDED.llm_model, llm_api_key_enc=EXCLUDED.llm_api_key_enc, \
         drive_folder_hint=EXCLUDED.drive_folder_hint, image_host_provider=EXCLUDED.image_host_provider, \
         image_host_public_url=EXCLUDED.image_host_public_url, image_host_api_key_enc=EXCLUDED.image_host_api_key_enc, \
         updated_at=now()",
    )
    .bind(user.id)
    .bind(env)
    .bind(mkt)
    .bind(loc)
    .bind(zip)
    .bind(dispatch)
    .bind(ship_svc)
    .bind(ship_cost)
    .bind(returns_opt)
    .bind(auction_days)
    .bind(merch_loc)
    .bind(f_pol)
    .bind(p_pol)
    .bind(r_pol)
    .bind(cid_enc)
    .bind(csec_enc)
    .bind(rtok_enc)
    .bind(redir)
    .bind(llm_url)
    .bind(llm_model)
    .bind(llm_enc)
    .bind(drive_hint)
    .bind(img_host_provider)
    .bind(img_host_public_url)
    .bind(img_host_enc)
    .execute(&*pool)
    .await;

    match res {
        Ok(_) => {
            get_settings_handler(AuthenticatedUser(user), Extension(pool)).await.into_response()
        }
        Err(e) => {
            tracing::error!("update_settings_handler failed: {e}");
            internal()
        }
    }
}

pub async fn ebay_auth_url_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    match build_user_consent_url(&cfg) {
        Ok(url) => (StatusCode::OK, Json(json!({ "url": url }))).into_response(),
        Err(msg) => bad_request(msg),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthExchangeRequest {
    pub code: String,
}

pub async fn ebay_auth_exchange_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<AuthExchangeRequest>,
) -> impl IntoResponse {
    if req.code.trim().is_empty() {
        return bad_request("Authorization code is required");
    }
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let http = ReqwestEbayClient::new();
    let refresh_token = match exchange_auth_code(&http, &cfg, &req.code).await {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };
    let enc = match encrypt_secret(&refresh_token) {
        Ok(e) => e,
        Err(_) => return internal(),
    };
    let res = sqlx::query(
        "INSERT INTO ebay_user_settings (user_id, ebay_refresh_token_enc, updated_at) VALUES ($1, $2, now()) \
         ON CONFLICT (user_id) DO UPDATE SET ebay_refresh_token_enc = EXCLUDED.ebay_refresh_token_enc, updated_at = now()",
    )
    .bind(user.id)
    .bind(enc)
    .execute(&*pool)
    .await;
    if let Err(e) = res {
        tracing::error!("ebay_auth_exchange save failed: {e}");
        return internal();
    }
    (StatusCode::OK, Json(json!({ "connected": true }))).into_response()
}

pub async fn discover_policies_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    let cfg = match load_user_config(&pool, user.id).await {
        Ok(c) => c,
        Err(_) => return internal(),
    };
    let http = ReqwestEbayClient::new();
    let user_token = match refresh_user_token(&http, &cfg).await {
        Ok(t) => t,
        Err(msg) => return bad_request(msg),
    };
    let pol = match discover_policies(&http, &cfg, &user_token).await {
        Ok(p) => p,
        Err(msg) => return bad_request(msg),
    };
    let _ = sqlx::query(
        "INSERT INTO ebay_user_settings (user_id, fulfillment_policy_id, payment_policy_id, return_policy_id, merchant_location_key, updated_at) \
         VALUES ($1, $2, $3, $4, $5, now()) \
         ON CONFLICT (user_id) DO UPDATE SET \
         fulfillment_policy_id = COALESCE(NULLIF($2, ''), ebay_user_settings.fulfillment_policy_id), \
         payment_policy_id = COALESCE(NULLIF($3, ''), ebay_user_settings.payment_policy_id), \
         return_policy_id = COALESCE(NULLIF($4, ''), ebay_user_settings.return_policy_id), \
         merchant_location_key = COALESCE(NULLIF($5, ''), ebay_user_settings.merchant_location_key), \
         updated_at = now()",
    )
    .bind(user.id)
    .bind(&pol.fulfillment_policy_id)
    .bind(&pol.payment_policy_id)
    .bind(&pol.return_policy_id)
    .bind(&pol.merchant_location_key)
    .execute(&*pool)
    .await;

    (StatusCode::OK, Json(json!(pol))).into_response()
}

// ---------------------------------------------------------------------------
// Personal Access Tokens (PAT) for Remote AI Agents
// ---------------------------------------------------------------------------

pub async fn list_tokens_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
) -> impl IntoResponse {
    let rows = sqlx::query(
        "SELECT id, name, token_prefix, last_used_at, expires_at, created_at \
         FROM user_api_tokens WHERE user_id = $1 ORDER BY created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&*pool)
    .await;

    match rows {
        Ok(list) => {
            let tokens: Vec<Value> = list
                .iter()
                .map(|r| {
                    json!({
                        "id": r.try_get::<Uuid, _>("id").unwrap_or_default().to_string(),
                        "name": r.try_get::<String, _>("name").unwrap_or_default(),
                        "tokenPrefix": r.try_get::<String, _>("token_prefix").unwrap_or_default(),
                        "lastUsedAt": r.try_get::<Option<chrono::DateTime<chrono::Utc>>, _>("last_used_at")
                            .ok().flatten().map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
                        "expiresAt": r.try_get::<Option<chrono::DateTime<chrono::Utc>>, _>("expires_at")
                            .ok().flatten().map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
                        "createdAt": r.try_get::<chrono::DateTime<chrono::Utc>, _>("created_at")
                            .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
                            .unwrap_or_default(),
                    })
                })
                .collect();
            (StatusCode::OK, Json(json!({ "tokens": tokens }))).into_response()
        }
        Err(e) => {
            tracing::error!("list_tokens_handler failed: {e}");
            internal()
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTokenRequest {
    pub name: String,
    #[serde(default)]
    pub expires_in_days: Option<i64>,
}

pub async fn create_token_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Json(req): Json<CreateTokenRequest>,
) -> impl IntoResponse {
    let name = req.name.trim();
    if name.is_empty() || name.len() > 80 {
        return bad_request("Token name must be 1..80 characters");
    }
    let (raw_token, prefix, hash) = generate_pat();
    let id = Uuid::new_v4();
    let expires_at = req.expires_in_days.map(|d| Utc::now() + Duration::days(d.clamp(1, 365)));

    let res = sqlx::query(
        "INSERT INTO user_api_tokens (id, user_id, name, token_hash, token_prefix, expires_at) \
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(id)
    .bind(user.id)
    .bind(name)
    .bind(&hash)
    .bind(&prefix)
    .bind(expires_at)
    .execute(&*pool)
    .await;

    match res {
        Ok(_) => (
            StatusCode::CREATED,
            Json(json!({
                "id": id.to_string(),
                "name": name,
                "token": raw_token,
                "tokenPrefix": prefix,
                "expiresAt": expires_at.map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
            })),
        )
            .into_response(),
        Err(e) => {
            tracing::error!("create_token_handler failed: {e}");
            internal()
        }
    }
}

pub async fn delete_token_handler(
    AuthenticatedUser(user): AuthenticatedUser,
    Extension(pool): Extension<Arc<PgPool>>,
    Path(id): Path<Uuid>,
) -> impl IntoResponse {
    match sqlx::query("DELETE FROM user_api_tokens WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user.id)
        .execute(&*pool)
        .await
    {
        Ok(res) if res.rows_affected() > 0 => {
            (StatusCode::OK, Json(json!({ "deleted": true }))).into_response()
        }
        Ok(_) => not_found("Token not found"),
        Err(e) => {
            tracing::error!("delete_token_handler failed: {e}");
            internal()
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct OptionsQuery {
    pub marketplace: Option<String>,
}

/// Public canonical options & shipping tariff catalogue (single source of truth for UI and AI agents).
pub async fn get_options_handler(Query(q): Query<OptionsQuery>) -> impl IntoResponse {
    (StatusCode::OK, Json(catalogue_for_marketplace(q.marketplace.as_deref().unwrap_or("EBAY_DE"))))
}

/// Public machine-readable guide so remote AI agents on any device can discover and operate this API.
pub async fn agent_guide_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(json!({
            "name": "Tools eBay Seller API",
            "version": "1.0",
            "auth": {
                "type": "Bearer",
                "header": "Authorization: Bearer tools_pat_<token>",
                "obtainFrom": "Web UI -> eBay Seller -> Settings & Keys -> Personal Access Tokens"
            },
            "workflow": [
                "1. Fetch canonical shipping tariffs & constrained option values via GET /api/tools/ebay/options?marketplace=EBAY_DE.",
                "2. Upload product photo(s) via POST /api/tools/ebay/images (multipart 'file' or JSON {filename, dataBase64}) -> receives {id, publicUrl}.",
                "3. Optionally crop multi-item photos via POST /api/tools/ebay/images/{id}/crop, rotate upright via POST /api/tools/ebay/images/{id}/rotate, or split grids via .../split.",
                "4. Either call POST /api/tools/ebay/analyze with {tempImageIds, hint} for server-side Vision LLM drafting, OR inspect photos yourself and draft listing fields.",
                "5. Search eBay category via GET /api/tools/ebay/categories/search?q=..., fetch required aspects via GET /api/tools/ebay/categories/{id}/rules, and check active prices via POST /api/tools/ebay/price-check.",
                "6. Save item to catalog via POST /api/tools/ebay/items (or PUT /api/tools/ebay/items/{sku}), setting shippingService & shippingCost strictly from /options.",
                "7. Validate via POST /api/tools/ebay/validate (must report errorCount = 0).",
                "8. Export Seller Hub CSV via POST /api/tools/ebay/export-csv OR publish directly via POST /api/tools/ebay/publish (if user eBay API credentials are configured)."
            ],
            "articleCreationRules": {
                "leafCategories": "Always use a valid eBay leaf category ID from GET /api/tools/ebay/categories/search?q=... (never parent categories such as 171957; e.g. CPUs/OVPs use 164 and include required 'Prozessormodell').",
                "shippingCodes": "Always select shippingService and shippingCost from GET /api/tools/ebay/options. Valid DE codes: DE_Pickup, DE_DeutschePostBrief, DE_DPBuecherWarensendung (not DE_DeutschePostWarensendung), DE_DHLPackchen (not DE_DHLPaeckchen), DE_HermesPaket, DE_DHLPaket, DE_SonstigeDomestic.",
                "localPickup": "eBay Seller Hub rejects DE_Pickup as the sole domestic service (err:216309). For pickup items, the CSV exporter keeps ShippingType=Flat, pairs ShippingService-1:Option=DE_SonstigeDomestic (Cost=0.00, Priority=1) with ShippingService-2:Option=DE_Pickup (Cost=0.00, Priority=2).",
                "brandAndModel": "Always populate brand (use 'Markenlos' on EBAY_DE or 'Unbranded' otherwise when unbranded) and model if known. CSV export and Sell Inventory API both auto-populate C:Marke/C:Brand and C:Modell/C:Model.",
                "singleValueAspects": "Single-value aspects (Marke, Modell, Farbe, Produktart, Material, Sockel, Größe, Laufradgröße, Rahmengröße, Herstellernummer, EAN, Prozessormodell) must contain at most 1 value in aspects arrays.",
                "noPipeInValues": "Never embed literal '|' inside any aspect value (eBay Seller Hub splits CSV aspect columns on '|'). Use '/' instead, e.g. 'Microsoft Xbox Series X/S'.",
                "publicImageUrls": "PicURL / Sell API imageUrls must be publicly reachable HTTPS URLs. Configure ImgBB API Key or Public Base URL in Settings & Keys, or paste Google Drive / Dropbox share links (auto-normalized to direct HTTPS image URLs)."
            },
            "endpoints": {
                "options": "GET /api/tools/ebay/options?marketplace=EBAY_DE",
                "items": "GET|POST /api/tools/ebay/items, PUT|DELETE /api/tools/ebay/items/{sku}",
                "importExportJson": "POST /api/tools/ebay/items/import-json, GET /api/tools/ebay/items/export-json",
                "images": "GET|POST /api/tools/ebay/images, POST /api/tools/ebay/images/{id}/crop, POST /api/tools/ebay/images/{id}/rotate, POST /api/tools/ebay/images/{id}/split, GET /api/tools/ebay/images/{token}, DELETE /api/tools/ebay/images/{id}",
                "analyze": "POST /api/tools/ebay/analyze",
                "research": "GET /api/tools/ebay/categories/search?q=..., GET /api/tools/ebay/categories/{id}/rules, POST /api/tools/ebay/price-check",
                "validateExportPublish": "POST /api/tools/ebay/validate, POST /api/tools/ebay/export-csv, POST /api/tools/ebay/import-results, POST /api/tools/ebay/publish",
                "settingsAndTokens": "GET|PUT /api/tools/ebay/settings, GET|POST /api/tools/ebay/tokens, DELETE /api/tools/ebay/tokens/{id}"
            }
        })),
    )
}
