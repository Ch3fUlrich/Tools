use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::{
    routing::{delete, get, post, put},
    Json, Router,
};
use serde_json::json;
use sqlx::PgPool;
use std::sync::Arc;

async fn root() -> Json<serde_json::Value> {
    Json(json!({
        "name": "Tools Backend API",
        "version": "0.1.0",
        "endpoints": ["/api/health","/api/tools/fat-loss","/api/tools/n26-analyzer","/api/tools/bloodlevel/calculate","/api/tools/bloodlevel/substances"]
    }))
}

async fn health_check() -> (StatusCode, Json<serde_json::Value>) {
    (StatusCode::OK, Json(json!({"status":"healthy","timestamp": chrono::Utc::now().to_rfc3339()})))
}

pub fn build_app(
    pool: Arc<PgPool>,
    session_store: Option<Arc<tokio::sync::Mutex<crate::tools::session::SessionStore>>>,
) -> Router {
    let shared_pool = pool;
    let app = Router::new()
        .route("/", get(root))
        .route("/healthz", get(health_check))
        .route("/api/health", get(health_check))
        .route("/api/tools/fat-loss", post(crate::api::fat_loss::calculate_fat_loss))
        .route("/api/tools/n26-analyzer", post(crate::api::n26_analyzer::analyze_n26_data))
        .route("/api/tools/bloodlevel/calculate", post(crate::api::bloodlevel::calculate_tolerance))
        .route("/api/tools/bloodlevel/substances", get(crate::api::bloodlevel::get_substances))
        .route("/api/tools/dice/roll", post(crate::api::dice::roll))
        .route("/api/tools/dice/save", post(crate::api::dice_history::save))
        .route("/api/tools/dice/history", get(crate::api::dice_history::history))
        .route(
            "/api/tools/elterngeld/inputs",
            get(crate::api::elterngeld::list_scenarios).post(crate::api::elterngeld::save_scenario),
        )
        .route("/api/tools/elterngeld/inputs/{id}", delete(crate::api::elterngeld::delete_scenario))
        .route("/api/auth/config", get(crate::api::auth::auth_config))
        .route("/api/auth/register", post(crate::api::auth::register))
        .route("/api/auth/login", post(crate::api::auth::login))
        .route("/api/auth/logout", post(crate::api::auth::logout))
        .route("/api/auth/me", get(crate::api::auth::get_profile))
        .route("/api/auth/profile", put(crate::api::auth::update_profile))
        .route("/api/auth/oidc/start", get(crate::api::oidc::start))
        .route("/api/auth/oidc/callback", get(crate::api::oidc::callback))
        // --- Training Tracker ---
        // Body measurements
        .route(
            "/api/tools/training/measurements",
            post(crate::api::training::create_measurement)
                .get(crate::api::training::list_measurements),
        )
        .route(
            "/api/tools/training/measurements/latest",
            get(crate::api::training::latest_measurement),
        )
        .route(
            "/api/tools/training/measurements/{id}",
            delete(crate::api::training::delete_measurement),
        )
        // Muscle groups
        .route("/api/tools/training/muscles", get(crate::api::training::list_muscles))
        // Exercises
        .route("/api/tools/training/exercises", get(crate::api::training::list_exercises))
        .route("/api/tools/training/exercises/{id}", get(crate::api::training::get_exercise))
        // Training plans
        .route(
            "/api/tools/training/plans",
            get(crate::api::training::list_plans).post(crate::api::training::create_plan),
        )
        .route(
            "/api/tools/training/plans/{id}",
            get(crate::api::training::get_plan)
                .put(crate::api::training::update_plan)
                .delete(crate::api::training::delete_plan),
        )
        .route(
            "/api/tools/training/plans/{plan_id}/exercises",
            post(crate::api::training::add_plan_exercise),
        )
        .route(
            "/api/tools/training/plans/{plan_id}/exercises/{id}",
            delete(crate::api::training::delete_plan_exercise),
        )
        // Workout sessions
        .route(
            "/api/tools/training/sessions",
            post(crate::api::training::start_session).get(crate::api::training::list_sessions),
        )
        .route(
            "/api/tools/training/sessions/{id}",
            get(crate::api::training::get_session).put(crate::api::training::update_session),
        )
        .route(
            "/api/tools/training/sessions/{session_id}/sets",
            post(crate::api::training::log_set),
        )
        .route(
            "/api/tools/training/sessions/{session_id}/sets/{id}",
            delete(crate::api::training::delete_set),
        )
        // Stats
        .route("/api/tools/training/stats/energy", get(crate::api::training::stats_energy))
        .route("/api/tools/training/stats/volume", get(crate::api::training::stats_volume))
        .route(
            "/api/tools/training/stats/muscle-energy",
            get(crate::api::training::stats_muscle_energy),
        )
        // Utilities
        .route("/api/tools/training/calculate-energy", post(crate::api::training::calculate_energy))
        .route("/api/tools/training/calculate-plates", post(crate::api::training::calculate_plates))
        // --- eBay Seller ---
        .route(
            "/api/tools/ebay/items",
            get(crate::api::ebay::list_items).post(crate::api::ebay::create_item),
        )
        .route(
            "/api/tools/ebay/items/{sku}",
            put(crate::api::ebay::update_item).delete(crate::api::ebay::delete_item),
        )
        .route("/api/tools/ebay/items/import-json", post(crate::api::ebay::import_json_catalog))
        .route("/api/tools/ebay/items/export-json", get(crate::api::ebay::export_json_catalog))
        .route("/api/tools/ebay/validate", post(crate::api::ebay::validate_items))
        .route("/api/tools/ebay/export-csv", post(crate::api::ebay::export_csv_handler))
        .route("/api/tools/ebay/import-results", post(crate::api::ebay::import_results_handler))
        .route("/api/tools/ebay/publish", post(crate::api::ebay::publish_handler))
        .route(
            "/api/tools/ebay/categories/search",
            get(crate::api::ebay::search_categories_handler),
        )
        .route(
            "/api/tools/ebay/categories/{category_id}/rules",
            get(crate::api::ebay::get_category_rules_handler),
        )
        .route("/api/tools/ebay/price-check", post(crate::api::ebay::price_check_handler))
        .route("/api/tools/ebay/images/{id}/crop", post(crate::api::ebay::crop_temp_image_handler))
        .route(
            "/api/tools/ebay/images/{id}/rotate",
            post(crate::api::ebay::rotate_temp_image_handler),
        )
        .route(
            "/api/tools/ebay/images/{id}/split",
            post(crate::api::ebay::split_temp_image_handler),
        )
        .route(
            "/api/tools/ebay/images/{id}",
            get(crate::api::ebay::serve_public_temp_image)
                .delete(crate::api::ebay::delete_temp_image_handler),
        )
        .route("/api/tools/ebay/images/check", post(crate::api::ebay::check_images_handler))
        .route(
            "/api/tools/ebay/settings",
            get(crate::api::ebay::get_settings_handler)
                .put(crate::api::ebay::update_settings_handler),
        )
        .route("/api/tools/ebay/auth/url", get(crate::api::ebay::ebay_auth_url_handler))
        .route("/api/tools/ebay/auth/exchange", post(crate::api::ebay::ebay_auth_exchange_handler))
        .route(
            "/api/tools/ebay/policies/discover",
            post(crate::api::ebay::discover_policies_handler),
        )
        .route(
            "/api/tools/ebay/tokens",
            get(crate::api::ebay::list_tokens_handler).post(crate::api::ebay::create_token_handler),
        )
        .route("/api/tools/ebay/tokens/{id}", delete(crate::api::ebay::delete_token_handler))
        .route("/api/tools/ebay/options", get(crate::api::ebay::get_options_handler))
        .route("/api/tools/ebay/agent-guide", get(crate::api::ebay::agent_guide_handler))
        // Limit standard request bodies to 1 MB to prevent abuse
        .layer(DefaultBodyLimit::max(1024 * 1024));

    // Separate router for photo upload and vision analysis endpoints (10 MB limit)
    let large_routes = Router::new()
        .route(
            "/api/tools/ebay/images",
            get(crate::api::ebay::list_temp_images_handler)
                .post(crate::api::ebay::upload_temp_image),
        )
        .route("/api/tools/ebay/analyze", post(crate::api::ebay::analyze_handler))
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024));

    app.merge(large_routes)
        .layer(axum::extract::Extension(shared_pool))
        .layer(axum::extract::Extension(session_store))
}
