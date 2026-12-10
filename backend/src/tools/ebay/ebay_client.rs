use super::{
    condition_enum_by_id, validation::resolve_condition, CategoryRules, CategorySuggestion,
    EbayItem, EbaySellerConfig, MarketOffer, PriceSummary, PublishOutcome,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::time::Duration;
use url::Url;

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status: u16,
    pub body: String,
}

pub trait EbayHttp: Send + Sync {
    fn request_json<'a>(
        &'a self,
        method: &'a str,
        url: &'a str,
        headers: Vec<(&'a str, String)>,
        json_body: Option<Value>,
        form_body: Option<Vec<(&'a str, String)>>,
    ) -> BoxFuture<'a, Result<HttpResponse, String>>;
}

pub struct ReqwestEbayClient {
    client: reqwest::Client,
}

impl Default for ReqwestEbayClient {
    fn default() -> Self {
        Self::new()
    }
}

impl ReqwestEbayClient {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { client }
    }
}

impl EbayHttp for ReqwestEbayClient {
    fn request_json<'a>(
        &'a self,
        method: &'a str,
        url: &'a str,
        headers: Vec<(&'a str, String)>,
        json_body: Option<Value>,
        form_body: Option<Vec<(&'a str, String)>>,
    ) -> BoxFuture<'a, Result<HttpResponse, String>> {
        Box::pin(async move {
            let parsed_method = method
                .parse::<reqwest::Method>()
                .map_err(|e| format!("Invalid HTTP method: {e}"))?;
            let mut req = self.client.request(parsed_method, url);
            for (k, v) in headers {
                req = req.header(k, v);
            }
            if let Some(body) = json_body {
                req = req.json(&body);
            } else if let Some(form) = form_body {
                req = req.form(&form);
            }
            let resp = req.send().await.map_err(|e| format!("eBay request failed: {e}"))?;
            let status = resp.status().as_u16();
            let body =
                resp.text().await.map_err(|e| format!("Failed reading eBay response: {e}"))?;
            Ok(HttpResponse { status, body })
        })
    }
}

const APP_SCOPE: &str = "https://api.ebay.com/oauth/api_scope";
const SELL_SCOPES: &str =
    "https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.account";

pub fn build_user_consent_url(config: &EbaySellerConfig) -> Result<String, String> {
    if config.ebay_client_id.trim().is_empty() || config.ebay_redirect_uri.trim().is_empty() {
        return Err("eBay Client ID and Redirect URI (RuName) are required".to_string());
    }
    let mut url = Url::parse(&format!("{}/oauth2/authorize", config.auth_root()))
        .map_err(|e| format!("Invalid auth URL: {e}"))?;
    url.query_pairs_mut()
        .append_pair("client_id", config.ebay_client_id.trim())
        .append_pair("redirect_uri", config.ebay_redirect_uri.trim())
        .append_pair("response_type", "code")
        .append_pair("scope", SELL_SCOPES);
    Ok(url.to_string())
}

fn basic_auth_header(config: &EbaySellerConfig) -> Result<String, String> {
    if config.ebay_client_id.trim().is_empty() || config.ebay_client_secret.trim().is_empty() {
        return Err("eBay Client ID and Client Secret are required".to_string());
    }
    let creds = format!("{}:{}", config.ebay_client_id.trim(), config.ebay_client_secret.trim());
    Ok(format!("Basic {}", B64.encode(creds.as_bytes())))
}

pub async fn fetch_app_token<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
) -> Result<String, String> {
    let basic = basic_auth_header(config)?;
    let url = format!("{}/identity/v1/oauth2/token", config.api_root());
    let resp = http
        .request_json(
            "POST",
            &url,
            vec![("Authorization", basic), ("Accept", "application/json".to_string())],
            None,
            Some(vec![
                ("grant_type", "client_credentials".to_string()),
                ("scope", APP_SCOPE.to_string()),
            ]),
        )
        .await?;
    parse_token_field(&resp, "access_token")
}

pub async fn exchange_auth_code<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    code: &str,
) -> Result<String, String> {
    let basic = basic_auth_header(config)?;
    if config.ebay_redirect_uri.trim().is_empty() {
        return Err("eBay Redirect URI (RuName) is required".to_string());
    }
    let url = format!("{}/identity/v1/oauth2/token", config.api_root());
    let resp = http
        .request_json(
            "POST",
            &url,
            vec![("Authorization", basic), ("Accept", "application/json".to_string())],
            None,
            Some(vec![
                ("grant_type", "authorization_code".to_string()),
                ("code", code.trim().to_string()),
                ("redirect_uri", config.ebay_redirect_uri.trim().to_string()),
            ]),
        )
        .await?;
    parse_token_field(&resp, "refresh_token")
}

pub async fn refresh_user_token<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
) -> Result<String, String> {
    let basic = basic_auth_header(config)?;
    if config.ebay_refresh_token.trim().is_empty() {
        return Err("eBay refresh token is not configured".to_string());
    }
    let url = format!("{}/identity/v1/oauth2/token", config.api_root());
    let resp = http
        .request_json(
            "POST",
            &url,
            vec![("Authorization", basic), ("Accept", "application/json".to_string())],
            None,
            Some(vec![
                ("grant_type", "refresh_token".to_string()),
                ("refresh_token", config.ebay_refresh_token.trim().to_string()),
                ("scope", SELL_SCOPES.to_string()),
            ]),
        )
        .await?;
    parse_token_field(&resp, "access_token")
}

fn parse_token_field(resp: &HttpResponse, field: &str) -> Result<String, String> {
    if resp.status < 200 || resp.status >= 300 {
        return Err(format!("eBay OAuth error ({}): {}", resp.status, resp.body));
    }
    let val: Value =
        serde_json::from_str(&resp.body).map_err(|e| format!("Invalid OAuth JSON: {e}"))?;
    val.get(field)
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("eBay OAuth response missing '{field}'"))
}

fn ebay_json_headers(config: &EbaySellerConfig, token: &str) -> Vec<(&'static str, String)> {
    vec![
        ("Authorization", format!("Bearer {token}")),
        ("Accept", "application/json".to_string()),
        ("Content-Type", "application/json".to_string()),
        ("Content-Language", config.content_language().to_string()),
        ("Accept-Language", config.content_language().to_string()),
        ("X-EBAY-C-MARKETPLACE-ID", config.marketplace_id.clone()),
    ]
}

fn parse_json_response(resp: &HttpResponse) -> Result<Value, String> {
    if resp.status < 200 || resp.status >= 300 {
        return Err(format!("eBay API error ({}): {}", resp.status, resp.body));
    }
    if resp.body.trim().is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_str(&resp.body).map_err(|e| format!("Invalid eBay API JSON: {e}"))
}

pub async fn get_default_category_tree_id<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    app_token: &str,
) -> Result<String, String> {
    let mut url = Url::parse(&format!(
        "{}/commerce/taxonomy/v1/get_default_category_tree_id",
        config.api_root()
    ))
    .map_err(|e| format!("URL build error: {e}"))?;
    url.query_pairs_mut().append_pair("marketplace_id", &config.marketplace_id);

    let resp = http
        .request_json("GET", url.as_str(), ebay_json_headers(config, app_token), None, None)
        .await?;
    let v = parse_json_response(&resp)?;
    v.get("categoryTreeId")
        .and_then(|x| x.as_str())
        .map(str::to_string)
        .ok_or_else(|| "Missing categoryTreeId".to_string())
}

pub async fn find_categories<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    app_token: &str,
    query: &str,
) -> Result<Vec<CategorySuggestion>, String> {
    let tree_id = get_default_category_tree_id(http, config, app_token).await?;
    let mut url = Url::parse(&format!(
        "{}/commerce/taxonomy/v1/category_tree/{tree_id}/get_category_suggestions",
        config.api_root()
    ))
    .map_err(|e| format!("URL build error: {e}"))?;
    url.query_pairs_mut().append_pair("q", query);

    let resp = http
        .request_json("GET", url.as_str(), ebay_json_headers(config, app_token), None, None)
        .await?;
    let v = parse_json_response(&resp)?;
    let mut out = Vec::new();
    if let Some(arr) = v.get("categorySuggestions").and_then(|x| x.as_array()) {
        for item in arr {
            let cat = item.get("category").unwrap_or(&Value::Null);
            let category_id =
                cat.get("categoryId").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let category_name =
                cat.get("categoryName").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let mut ancestors: Vec<String> = item
                .get("categoryTreeNodeAncestors")
                .and_then(|x| x.as_array())
                .map(|list| {
                    list.iter()
                        .filter_map(|a| a.get("categoryName").and_then(|n| n.as_str()))
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            ancestors.reverse();
            ancestors.push(category_name.clone());
            if !category_id.is_empty() {
                out.push(CategorySuggestion {
                    category_id,
                    category_name,
                    path: ancestors.join(" > "),
                });
            }
        }
    }
    Ok(out)
}

pub async fn fetch_category_rules<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    app_token: &str,
    category_id: &str,
) -> Result<CategoryRules, String> {
    let tree_id = get_default_category_tree_id(http, config, app_token).await?;
    let mut aspects_url = Url::parse(&format!(
        "{}/commerce/taxonomy/v1/category_tree/{tree_id}/get_item_aspects_for_category",
        config.api_root()
    ))
    .map_err(|e| format!("URL error: {e}"))?;
    aspects_url.query_pairs_mut().append_pair("category_id", category_id);

    let aspects_resp = http
        .request_json("GET", aspects_url.as_str(), ebay_json_headers(config, app_token), None, None)
        .await?;
    let aspects_json = parse_json_response(&aspects_resp)?;

    let mut required_aspects = Vec::new();
    let mut single_value_aspects = Vec::new();
    let mut multi_value_aspects = Vec::new();
    let mut selection_only_values = BTreeMap::new();

    if let Some(arr) = aspects_json.get("aspects").and_then(|x| x.as_array()) {
        for aspect in arr {
            let Some(name) = aspect.get("localizedAspectName").and_then(|x| x.as_str()) else {
                continue;
            };
            let constraint = aspect.get("aspectConstraint").unwrap_or(&Value::Null);
            if constraint.get("aspectRequired").and_then(|x| x.as_bool()).unwrap_or(false) {
                required_aspects.push(name.to_string());
            }
            if constraint.get("itemToAspectCardinality").and_then(|x| x.as_str()) == Some("MULTI") {
                multi_value_aspects.push(name.to_string());
            } else {
                single_value_aspects.push(name.to_string());
            }
            if constraint.get("aspectMode").and_then(|x| x.as_str()) == Some("SELECTION_ONLY") {
                if let Some(vals) = aspect.get("aspectValues").and_then(|x| x.as_array()) {
                    let allowed: Vec<String> = vals
                        .iter()
                        .filter_map(|v| v.get("localizedValue").and_then(|s| s.as_str()))
                        .map(str::to_string)
                        .collect();
                    if !allowed.is_empty() {
                        selection_only_values.insert(name.to_string(), allowed);
                    }
                }
            }
        }
    }
    single_value_aspects.sort();
    multi_value_aspects.sort();

    // Condition policies via Metadata API
    let mut cond_url = Url::parse(&format!(
        "{}/sell/metadata/v1/marketplace/{}/get_item_condition_policies",
        config.api_root(),
        config.marketplace_id
    ))
    .map_err(|e| format!("URL error: {e}"))?;
    cond_url.query_pairs_mut().append_pair("filter", &format!("categoryIds:{{{category_id}}}"));

    let cond_resp = http
        .request_json("GET", cond_url.as_str(), ebay_json_headers(config, app_token), None, None)
        .await?;
    let cond_json = parse_json_response(&cond_resp)?;

    let mut condition_ids = Vec::new();
    let mut condition_required = true;
    if let Some(policies) = cond_json.get("itemConditionPolicies").and_then(|x| x.as_array()) {
        if let Some(p) = policies.first() {
            condition_required =
                p.get("itemConditionRequired").and_then(|x| x.as_bool()).unwrap_or(true);
            if let Some(conds) = p.get("itemConditions").and_then(|x| x.as_array()) {
                for c in conds {
                    if let Some(cid) = c.get("conditionId").and_then(|x| x.as_str()) {
                        condition_ids.push(cid.to_string());
                    }
                }
            }
        }
    }

    Ok(CategoryRules {
        category_id: category_id.to_string(),
        condition_ids,
        condition_required,
        required_aspects,
        single_value_aspects,
        multi_value_aspects,
        selection_only_values,
    })
}

pub async fn price_check<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    app_token: &str,
    query: &str,
    category_id: Option<&str>,
    condition: Option<&str>,
    limit: usize,
) -> Result<PriceSummary, String> {
    let clamped_limit = limit.clamp(1, 200);
    let mut url = Url::parse(&format!("{}/buy/browse/v1/item_summary/search", config.api_root()))
        .map_err(|e| format!("URL error: {e}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("q", query);
        pairs.append_pair("limit", &clamped_limit.to_string());
        if let Some(cat) = category_id.filter(|s| !s.trim().is_empty()) {
            pairs.append_pair("category_ids", cat.trim());
        }
        if let Some(cond) = condition.filter(|s| !s.trim().is_empty()) {
            pairs.append_pair("filter", &format!("conditions:{{{}}}", cond.trim()));
        }
    }

    let resp = http
        .request_json("GET", url.as_str(), ebay_json_headers(config, app_token), None, None)
        .await?;
    let v = parse_json_response(&resp)?;

    let total = v.get("total").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    let mut offers = Vec::new();
    let mut prices = Vec::new();

    if let Some(items) = v.get("itemSummaries").and_then(|x| x.as_array()) {
        for item in items {
            let price_obj = item.get("price").unwrap_or(&Value::Null);
            let price_val = price_obj
                .get("value")
                .and_then(|x| x.as_str())
                .and_then(|s| s.parse::<f64>().ok())
                .or_else(|| price_obj.get("value").and_then(|x| x.as_f64()));
            let Some(p) = price_val else { continue };
            let currency = price_obj
                .get("currency")
                .and_then(|x| x.as_str())
                .unwrap_or(config.currency())
                .to_string();
            let title = item.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let cond = item.get("condition").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let item_url =
                item.get("itemWebUrl").and_then(|x| x.as_str()).unwrap_or("").to_string();
            prices.push(p);
            offers.push(MarketOffer { title, price: p, currency, condition: cond, url: item_url });
        }
    }

    prices.sort_by(|a, b| a.total_cmp(b));
    let lowest = prices.first().copied();
    let highest = prices.last().copied();
    let median = if prices.is_empty() {
        None
    } else if prices.len() % 2 == 1 {
        Some(prices[prices.len() / 2])
    } else {
        let mid = prices.len() / 2;
        Some(((prices[mid - 1] + prices[mid]) / 2.0 * 100.0).round() / 100.0)
    };
    let suggested_auction_start = median.map(|m| ((m * 0.5) * 100.0).round() / 100.0);

    Ok(PriceSummary {
        query: query.to_string(),
        total,
        sample_size: offers.len(),
        currency: config.currency().to_string(),
        lowest,
        median,
        highest,
        suggested_auction_start,
        offers,
    })
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredPolicies {
    pub fulfillment_policy_id: String,
    pub payment_policy_id: String,
    pub return_policy_id: String,
    pub merchant_location_key: String,
}

pub async fn discover_policies<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    user_token: &str,
) -> Result<DiscoveredPolicies, String> {
    let mut out = DiscoveredPolicies::default();
    let targets = [
        ("fulfillment_policy", "fulfillmentPolicies", "fulfillmentPolicyId"),
        ("payment_policy", "paymentPolicies", "paymentPolicyId"),
        ("return_policy", "returnPolicies", "returnPolicyId"),
    ];
    for (idx, (path, container, id_field)) in targets.iter().enumerate() {
        let mut url = Url::parse(&format!("{}/sell/account/v1/{path}", config.api_root()))
            .map_err(|e| format!("URL error: {e}"))?;
        url.query_pairs_mut().append_pair("marketplace_id", &config.marketplace_id);
        let resp = http
            .request_json("GET", url.as_str(), ebay_json_headers(config, user_token), None, None)
            .await?;
        let v = parse_json_response(&resp)?;
        if let Some(id) = v
            .get(*container)
            .and_then(|c| c.as_array())
            .and_then(|a| a.first())
            .and_then(|p| p.get(*id_field))
            .and_then(|s| s.as_str())
        {
            match idx {
                0 => out.fulfillment_policy_id = id.to_string(),
                1 => out.payment_policy_id = id.to_string(),
                _ => out.return_policy_id = id.to_string(),
            }
        }
    }

    let loc_url = format!("{}/sell/inventory/v1/location", config.api_root());
    let loc_resp = http
        .request_json("GET", &loc_url, ebay_json_headers(config, user_token), None, None)
        .await?;
    let loc_json = parse_json_response(&loc_resp)?;
    if let Some(key) = loc_json
        .get("locations")
        .and_then(|x| x.as_array())
        .and_then(|a| a.first())
        .and_then(|l| l.get("merchantLocationKey"))
        .and_then(|s| s.as_str())
    {
        out.merchant_location_key = key.to_string();
    }

    Ok(out)
}

pub fn build_inventory_payload(
    item: &EbayItem,
    config: &EbaySellerConfig,
    rules: Option<&CategoryRules>,
) -> Value {
    let choice = resolve_condition(item, rules);
    let mut unused_issues = Vec::new();
    let aspects = super::csv_export::effective_aspects(item, config, rules, &mut unused_issues);
    let fallback_brand = if matches!(
        config.marketplace_id.trim().to_ascii_uppercase().as_str(),
        "EBAY_DE" | "EBAY_AT" | "EBAY_CH"
    ) {
        "Markenlos"
    } else {
        "Unbranded"
    };
    let brand = if item.brand.trim().is_empty() { fallback_brand } else { item.brand.trim() };
    let image_urls: Vec<String> = item
        .image_urls
        .iter()
        .map(|u| super::images::normalise_cloud_image_url(u))
        .filter(|u| !u.is_empty())
        .collect();
    json!({
        "availability": { "shipToLocationAvailability": { "quantity": item.quantity } },
        "condition": condition_enum_by_id(&choice.condition_id),
        "conditionDescription": item.condition_description,
        "product": {
            "title": item.title,
            "description": item.description,
            "aspects": aspects,
            "brand": brand,
            "mpn": item.model,
            "imageUrls": image_urls,
        }
    })
}

pub fn build_offer_payload(item: &EbayItem, config: &EbaySellerConfig) -> Value {
    let duration =
        if item.is_auction() { format!("DAYS_{}", config.auction_days) } else { "GTC".to_string() };
    let pricing_summary = if item.is_auction() {
        json!({
            "auctionStartPrice": {
                "currency": config.currency(),
                "value": format!("{:.2}", item.listing_price()),
            },
            "price": {
                "currency": config.currency(),
                "value": format!("{:.2}", item.price.max(item.listing_price())),
            }
        })
    } else {
        json!({
            "price": {
                "currency": config.currency(),
                "value": format!("{:.2}", item.listing_price()),
            }
        })
    };
    json!({
        "sku": item.sku,
        "marketplaceId": config.marketplace_id,
        "format": if item.is_auction() { "AUCTION" } else { "FIXED_PRICE" },
        "listingDuration": duration,
        "availableQuantity": item.quantity,
        "categoryId": item.category_id,
        "listingDescription": item.description,
        "pricingSummary": pricing_summary,
        "listingPolicies": {
            "fulfillmentPolicyId": config.fulfillment_policy_id,
            "paymentPolicyId": config.payment_policy_id,
            "returnPolicyId": config.return_policy_id,
        },
        "merchantLocationKey": config.merchant_location_key,
    })
}

pub async fn publish_item<H: EbayHttp>(
    http: &H,
    config: &EbaySellerConfig,
    user_token: &str,
    item: &EbayItem,
    rules: Option<&CategoryRules>,
) -> PublishOutcome {
    if config.fulfillment_policy_id.trim().is_empty()
        || config.payment_policy_id.trim().is_empty()
        || config.return_policy_id.trim().is_empty()
    {
        return PublishOutcome {
            sku: item.sku.clone(),
            offer_id: String::new(),
            listing_id: String::new(),
            ok: false,
            error: "Business policy IDs (fulfillment, payment, return) are required to publish"
                .to_string(),
        };
    }
    if item.category_id.trim() == "171957" {
        return PublishOutcome {
            sku: item.sku.clone(),
            offer_id: String::new(),
            listing_id: String::new(),
            ok: false,
            error: "Category 171957 is not an eBay leaf category; pick a leaf category such as 164 (CPUs)".to_string(),
        };
    }
    if item.image_urls.iter().any(|u| super::validation::is_localhost_image_url(u)) {
        return PublishOutcome {
            sku: item.sku.clone(),
            offer_id: String::new(),
            listing_id: String::new(),
            ok: false,
            error: "Cannot publish with localhost/127.0.0.1 image URLs; configure a Public Image Hosting URL, ImgBB key, or Google Drive links in Settings".to_string(),
        };
    }

    let inv_url = format!("{}/sell/inventory/v1/inventory_item/{}", config.api_root(), item.sku);
    let inv_resp = http
        .request_json(
            "PUT",
            &inv_url,
            ebay_json_headers(config, user_token),
            Some(build_inventory_payload(item, config, rules)),
            None,
        )
        .await;
    if let Err(err) = inv_resp.and_then(|r| parse_json_response(&r)) {
        return PublishOutcome {
            sku: item.sku.clone(),
            offer_id: String::new(),
            listing_id: String::new(),
            ok: false,
            error: err,
        };
    }

    let offer_id = if !item.ebay_offer_id.trim().is_empty() {
        let upd_url =
            format!("{}/sell/inventory/v1/offer/{}", config.api_root(), item.ebay_offer_id);
        let upd_resp = http
            .request_json(
                "PUT",
                &upd_url,
                ebay_json_headers(config, user_token),
                Some(build_offer_payload(item, config)),
                None,
            )
            .await;
        if let Err(err) = upd_resp.and_then(|r| parse_json_response(&r)) {
            return PublishOutcome {
                sku: item.sku.clone(),
                offer_id: item.ebay_offer_id.clone(),
                listing_id: String::new(),
                ok: false,
                error: err,
            };
        }
        item.ebay_offer_id.clone()
    } else {
        let offer_url = format!("{}/sell/inventory/v1/offer", config.api_root());
        let offer_resp = http
            .request_json(
                "POST",
                &offer_url,
                ebay_json_headers(config, user_token),
                Some(build_offer_payload(item, config)),
                None,
            )
            .await;
        match offer_resp.and_then(|r| parse_json_response(&r)) {
            Ok(v) => v.get("offerId").and_then(|s| s.as_str()).unwrap_or("").to_string(),
            Err(err) => {
                return PublishOutcome {
                    sku: item.sku.clone(),
                    offer_id: String::new(),
                    listing_id: String::new(),
                    ok: false,
                    error: err,
                };
            }
        }
    };

    if offer_id.is_empty() {
        return PublishOutcome {
            sku: item.sku.clone(),
            offer_id: String::new(),
            listing_id: String::new(),
            ok: false,
            error: "eBay did not return an offerId".to_string(),
        };
    }

    let pub_url = format!("{}/sell/inventory/v1/offer/{offer_id}/publish", config.api_root());
    match http
        .request_json(
            "POST",
            &pub_url,
            ebay_json_headers(config, user_token),
            Some(json!({})),
            None,
        )
        .await
        .and_then(|r| parse_json_response(&r))
    {
        Ok(v) => {
            let listing_id = v.get("listingId").and_then(|s| s.as_str()).unwrap_or("").to_string();
            if listing_id.is_empty() {
                PublishOutcome {
                    sku: item.sku.clone(),
                    offer_id,
                    listing_id: String::new(),
                    ok: false,
                    error: "eBay did not return a listingId".to_string(),
                }
            } else {
                PublishOutcome {
                    sku: item.sku.clone(),
                    offer_id,
                    listing_id,
                    ok: true,
                    error: String::new(),
                }
            }
        }
        Err(err) => PublishOutcome {
            sku: item.sku.clone(),
            offer_id,
            listing_id: String::new(),
            ok: false,
            error: err,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::ebay::ListingStatus;
    use std::collections::VecDeque;
    use std::sync::Mutex;

    struct MockEbayHttp {
        responses: Mutex<VecDeque<HttpResponse>>,
        calls: Mutex<Vec<(String, String)>>,
    }

    impl MockEbayHttp {
        fn new(resps: Vec<HttpResponse>) -> Self {
            Self { responses: Mutex::new(resps.into()), calls: Mutex::new(Vec::new()) }
        }
    }

    impl EbayHttp for MockEbayHttp {
        fn request_json<'a>(
            &'a self,
            method: &'a str,
            url: &'a str,
            _headers: Vec<(&'a str, String)>,
            _json_body: Option<Value>,
            _form_body: Option<Vec<(&'a str, String)>>,
        ) -> BoxFuture<'a, Result<HttpResponse, String>> {
            Box::pin(async move {
                self.calls.lock().unwrap().push((method.to_string(), url.to_string()));
                Ok(self
                    .responses
                    .lock()
                    .unwrap()
                    .pop_front()
                    .unwrap_or(HttpResponse { status: 500, body: "No mock response".to_string() }))
            })
        }
    }

    fn cfg() -> EbaySellerConfig {
        EbaySellerConfig {
            ebay_client_id: "cid".to_string(),
            ebay_client_secret: "csec".to_string(),
            ebay_redirect_uri: "runame".to_string(),
            ebay_refresh_token: "rtok".to_string(),
            fulfillment_policy_id: "FP1".to_string(),
            payment_policy_id: "PP1".to_string(),
            return_policy_id: "RP1".to_string(),
            ..Default::default()
        }
    }

    #[tokio::test]
    async fn test_oauth_and_consent_url() {
        let c = cfg();
        let url = build_user_consent_url(&c).unwrap();
        assert!(url.contains("client_id=cid"));
        assert!(url.contains("redirect_uri=runame"));

        let mock = MockEbayHttp::new(vec![
            HttpResponse { status: 200, body: r#"{"access_token":"APP_TOK"}"#.to_string() },
            HttpResponse { status: 200, body: r#"{"refresh_token":"NEW_REF"}"#.to_string() },
            HttpResponse { status: 200, body: r#"{"access_token":"USER_TOK"}"#.to_string() },
        ]);
        assert_eq!(fetch_app_token(&mock, &c).await.unwrap(), "APP_TOK");
        assert_eq!(exchange_auth_code(&mock, &c, "CODE").await.unwrap(), "NEW_REF");
        assert_eq!(refresh_user_token(&mock, &c).await.unwrap(), "USER_TOK");
    }

    #[tokio::test]
    async fn test_taxonomy_and_price_check() {
        let c = cfg();
        let mock = MockEbayHttp::new(vec![
            HttpResponse { status: 200, body: r#"{"categoryTreeId":"77"}"#.to_string() },
            HttpResponse {
                status: 200,
                body: r#"{"categorySuggestions":[{"category":{"categoryId":"170083","categoryName":"RAM"},"categoryTreeNodeAncestors":[{"categoryName":"Computer"}]}]}"#.to_string(),
            },
            HttpResponse { status: 200, body: r#"{"categoryTreeId":"77"}"#.to_string() },
            HttpResponse {
                status: 200,
                body: r#"{"aspects":[{"localizedAspectName":"Marke","aspectConstraint":{"aspectRequired":true,"itemToAspectCardinality":"SINGLE","aspectMode":"FREE_TEXT"}}]}"#.to_string(),
            },
            HttpResponse {
                status: 200,
                body: r#"{"itemConditionPolicies":[{"categoryId":"170083","itemConditionRequired":true,"itemConditions":[{"conditionId":"3000"}]}]}"#.to_string(),
            },
            HttpResponse {
                status: 200,
                body: r#"{"total":2,"itemSummaries":[{"title":"A","price":{"value":"10.00","currency":"EUR"},"condition":"Used","itemWebUrl":"https://ebay.de/1"},{"title":"B","price":{"value":"20.00","currency":"EUR"}}]}"#.to_string(),
            },
        ]);

        let cats = find_categories(&mock, &c, "APP", "RAM").await.unwrap();
        assert_eq!(cats[0].category_id, "170083");
        assert_eq!(cats[0].path, "Computer > RAM");

        let rules = fetch_category_rules(&mock, &c, "APP", "170083").await.unwrap();
        assert_eq!(rules.required_aspects, vec!["Marke"]);
        assert_eq!(rules.condition_ids, vec!["3000"]);

        let prices =
            price_check(&mock, &c, "APP", "RAM", Some("170083"), Some("USED"), 30).await.unwrap();
        assert_eq!(prices.lowest, Some(10.0));
        assert_eq!(prices.median, Some(15.0));
        assert_eq!(prices.highest, Some(20.0));
        assert_eq!(prices.suggested_auction_start, Some(7.5));
    }

    #[tokio::test]
    async fn test_discover_policies_and_publish() {
        let c = cfg();
        let mock = MockEbayHttp::new(vec![
            HttpResponse {
                status: 200,
                body: r#"{"fulfillmentPolicies":[{"fulfillmentPolicyId":"F9"}]}"#.to_string(),
            },
            HttpResponse {
                status: 200,
                body: r#"{"paymentPolicies":[{"paymentPolicyId":"P9"}]}"#.to_string(),
            },
            HttpResponse {
                status: 200,
                body: r#"{"returnPolicies":[{"returnPolicyId":"R9"}]}"#.to_string(),
            },
            HttpResponse {
                status: 200,
                body: r#"{"locations":[{"merchantLocationKey":"LOC1"}]}"#.to_string(),
            },
            HttpResponse { status: 204, body: String::new() },
            HttpResponse { status: 201, body: r#"{"offerId":"OFF-1"}"#.to_string() },
            HttpResponse { status: 200, body: r#"{"listingId":"LIST-999"}"#.to_string() },
        ]);

        let pol = discover_policies(&mock, &c, "USER").await.unwrap();
        assert_eq!(pol.fulfillment_policy_id, "F9");
        assert_eq!(pol.merchant_location_key, "LOC1");

        let item = EbayItem {
            sku: "SKU-1".to_string(),
            title: "Test Item".to_string(),
            title_en: String::new(),
            category_id: "170083".to_string(),
            price: 20.0,
            start_price: Some(10.0),
            listing_format: "Auction".to_string(),
            quantity: 1,
            condition: "USED_EXCELLENT".to_string(),
            condition_description: String::new(),
            brand: "Dell".to_string(),
            model: "M1".to_string(),
            aspects: BTreeMap::new(),
            description: "<p>Desc</p>".to_string(),
            images: vec![],
            image_urls: vec!["https://example.com/1.jpg".to_string()],
            shipping_service: None,
            shipping_cost: None,
            verified: false,
            listing_status: ListingStatus::Pending,
            ebay_item_id: String::new(),
            ebay_offer_id: String::new(),
            status_message: String::new(),
            reported_at: None,
        };
        let out = publish_item(&mock, &c, "USER", &item, None).await;
        assert!(out.ok);
        assert_eq!(out.offer_id, "OFF-1");
        assert_eq!(out.listing_id, "LIST-999");
    }

    #[tokio::test]
    async fn test_build_inventory_offer_payload_and_publish_guards() {
        let c = cfg();
        let mut item = EbayItem {
            sku: "SKU-PARITY".to_string(),
            title: "Test Parity".to_string(),
            title_en: String::new(),
            category_id: "164".to_string(),
            price: 30.0,
            start_price: Some(15.0),
            listing_format: "Auction".to_string(),
            quantity: 1,
            condition: "USED_EXCELLENT".to_string(),
            condition_description: String::new(),
            brand: String::new(),
            model: "Ryzen 9".to_string(),
            aspects: BTreeMap::from([(
                "Farbe".to_string(),
                vec!["Schwarz".to_string(), "Blau".to_string()],
            )]),
            description: "<p>Test</p>".to_string(),
            images: vec![],
            image_urls: vec!["https://drive.google.com/file/d/1ABC999/view?usp=sharing".to_string()],
            shipping_service: None,
            shipping_cost: None,
            verified: false,
            listing_status: ListingStatus::Pending,
            ebay_item_id: String::new(),
            ebay_offer_id: String::new(),
            status_message: String::new(),
            reported_at: None,
        };

        let inv = build_inventory_payload(&item, &c, None);
        assert_eq!(inv["product"]["brand"], "Markenlos");
        assert_eq!(inv["product"]["aspects"]["Marke"], json!(["Markenlos"]));
        assert_eq!(inv["product"]["aspects"]["Farbe"], json!(["Schwarz"]));
        assert_eq!(
            inv["product"]["imageUrls"],
            json!(["https://lh3.googleusercontent.com/d/1ABC999"])
        );

        let offer = build_offer_payload(&item, &c);
        assert_eq!(offer["pricingSummary"]["auctionStartPrice"]["value"], "15.00");
        assert_eq!(offer["pricingSummary"]["price"]["value"], "30.00");

        let mock = MockEbayHttp::new(vec![]);
        item.image_urls = vec!["http://localhost:3002/api/tools/ebay/images/abc".to_string()];
        let res_local = publish_item(&mock, &c, "USER", &item, None).await;
        assert!(!res_local.ok);
        assert!(res_local.error.contains("localhost"));

        item.image_urls = vec!["https://lh3.googleusercontent.com/d/1ABC999".to_string()];
        item.category_id = "171957".to_string();
        let res_cat = publish_item(&mock, &c, "USER", &item, None).await;
        assert!(!res_cat.ok);
        assert!(res_cat.error.contains("171957"));
    }
}
