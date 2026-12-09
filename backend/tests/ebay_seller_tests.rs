//! Integration tests for the eBay Seller API, Personal Access Token (PAT) auth,
//! temporary image hosting/cropping/splitting, and strict per-user isolation.
//! Requires `TEST_DATABASE_URL` and `REDIS_URL`; skips cleanly otherwise.

use axum_test::TestServer;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use image::{ImageFormat, RgbImage};
use serde_json::json;
use sqlx::PgPool;
use std::env;
use std::io::Cursor;
use std::sync::Arc;
use tools_backend::tools::auth as auth_tools;
use tools_backend::tools::session::SessionStore;

struct Harness {
    server: TestServer,
    alice_cookie: String,
    bob_cookie: String,
}

async fn setup() -> Option<Harness> {
    let db_url = env::var("TEST_DATABASE_URL").ok().or_else(|| {
        eprintln!("TEST_DATABASE_URL not set — skipping ebay_seller_tests");
        None
    })?;
    let redis_url = env::var("REDIS_URL").ok()?;

    let pool = PgPool::connect(&db_url).await.expect("connect db");
    sqlx::migrate!("./migrations").run(&pool).await.unwrap_or_else(|e| {
        let msg = e.to_string();
        if !msg.contains("duplicate key value") && !msg.contains("_sqlx_migrations_pkey") {
            panic!("Migration failed: {e}");
        }
    });
    let pool = Arc::new(pool);

    let store = Arc::new(tokio::sync::Mutex::new(
        SessionStore::new(&redis_url, "tools_test").await.expect("create store"),
    ));
    let server = TestServer::new(tools_backend::app::build_app(pool.clone(), Some(store.clone())));

    let mut cookies = Vec::new();
    for who in ["alice", "bob"] {
        let email = format!("ebay_{who}_{}@example.com", uuid::Uuid::new_v4());
        let uid = auth_tools::register_user(&pool, &email, "password123", Some(who))
            .await
            .expect("register user");
        let sid = store.lock().await.create_session(uid, 3600).await.expect("create session");
        cookies.push(format!("sid={sid}; HttpOnly; Path=/"));
    }

    Some(Harness { server, alice_cookie: cookies.remove(0), bob_cookie: cookies.remove(0) })
}

fn tiny_png_b64(w: u32, h: u32) -> String {
    let img = RgbImage::new(w, h);
    let mut cursor = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img).write_to(&mut cursor, ImageFormat::Png).unwrap();
    B64.encode(cursor.into_inner())
}

#[tokio::test]
async fn agent_guide_is_public_and_unauthenticated_items_rejected() {
    let Some(h) = setup().await else { return };
    let guide = h.server.get("/api/tools/ebay/agent-guide").await;
    assert_eq!(guide.status_code(), 200);
    let body: serde_json::Value = guide.json();
    assert_eq!(body["auth"]["type"], "Bearer");

    let unauth = h.server.get("/api/tools/ebay/items").await;
    assert_eq!(unauth.status_code(), 401);
}

#[tokio::test]
async fn pat_auth_catalog_crud_csv_export_and_user_isolation() {
    let Some(h) = setup().await else { return };

    // Create a Personal Access Token as Alice
    let tok_res = h
        .server
        .post("/api/tools/ebay/tokens")
        .add_header("cookie", &h.alice_cookie)
        .json(&json!({ "name": "Test Agent", "expiresInDays": 30 }))
        .await;
    assert_eq!(tok_res.status_code(), 201);
    let tok_json: serde_json::Value = tok_res.json();
    let pat = tok_json["token"].as_str().expect("pat").to_string();
    assert!(pat.starts_with("tools_pat_"));
    let bearer = format!("Bearer {pat}");

    // Upload a temp image using PAT auth (simulating remote AI agent)
    let up_res = h
        .server
        .post("/api/tools/ebay/images")
        .add_header("authorization", &bearer)
        .json(&json!({
            "filename": "photo.png",
            "dataBase64": tiny_png_b64(600, 400),
            "ttlHours": 48
        }))
        .await;
    assert_eq!(up_res.status_code(), 201);
    let up_json: serde_json::Value = up_res.json();
    let img_id = up_json["id"].as_str().unwrap().to_string();
    let public_url = up_json["publicUrl"].as_str().unwrap().to_string();
    let token = up_json["token"].as_str().unwrap().to_string();

    // Public image endpoint works without auth
    let public_get = h.server.get(&format!("/api/tools/ebay/images/{token}")).await;
    assert_eq!(public_get.status_code(), 200);
    assert!(public_get.as_bytes().starts_with(&[0xff, 0xd8]));

    // Crop the uploaded image
    let crop_res = h
        .server
        .post(&format!("/api/tools/ebay/images/{img_id}/crop"))
        .add_header("authorization", &bearer)
        .json(&json!({ "left": 0.0, "top": 0.0, "right": 0.5, "bottom": 1.0 }))
        .await;
    assert_eq!(crop_res.status_code(), 201);
    assert_eq!(crop_res.json::<serde_json::Value>()["width"], 300);

    // Split the uploaded image 2x1
    let split_res = h
        .server
        .post(&format!("/api/tools/ebay/images/{img_id}/split"))
        .add_header("authorization", &bearer)
        .json(&json!({ "columns": 2, "rows": 1 }))
        .await;
    assert_eq!(split_res.status_code(), 201);
    assert_eq!(split_res.json::<serde_json::Value>()["images"].as_array().unwrap().len(), 2);

    // Create item as Alice via PAT
    let create_res = h
        .server
        .post("/api/tools/ebay/items")
        .add_header("authorization", &bearer)
        .json(&json!({
            "sku": "AGENT-SKU-1",
            "title": "Dell USB-C Dock WD19 130W",
            "categoryId": "175690",
            "price": 49.99,
            "startPrice": 24.99,
            "listingFormat": "Auction",
            "quantity": 1,
            "condition": "USED_EXCELLENT",
            "brand": "Dell",
            "model": "WD19",
            "aspects": { "Marke": ["Dell"] },
            "description": "<p>Getestet und voll funktionsfähig.</p>",
            "images": ["photo.jpg"],
            "imageUrls": [public_url]
        }))
        .await;
    assert_eq!(create_res.status_code(), 201);

    // Bob cannot see or delete Alice's item or temp image
    let bob_items: serde_json::Value =
        h.server.get("/api/tools/ebay/items").add_header("cookie", &h.bob_cookie).await.json();
    assert!(bob_items["items"].as_array().unwrap().is_empty());

    let bob_del = h
        .server
        .delete("/api/tools/ebay/items/AGENT-SKU-1")
        .add_header("cookie", &h.bob_cookie)
        .await;
    assert_eq!(bob_del.status_code(), 404);

    let bob_crop = h
        .server
        .post(&format!("/api/tools/ebay/images/{img_id}/crop"))
        .add_header("cookie", &h.bob_cookie)
        .json(&json!({ "left": 0.0, "top": 0.0, "right": 0.5, "bottom": 1.0 }))
        .await;
    assert_eq!(bob_crop.status_code(), 404);

    // Export CSV
    let csv_res = h
        .server
        .post("/api/tools/ebay/export-csv")
        .add_header("authorization", &bearer)
        .json(&json!({ "action": "Add" }))
        .await;
    assert_eq!(csv_res.status_code(), 200);
    let csv_text = csv_res.text();
    assert!(csv_text.contains("AGENT-SKU-1"));
    assert!(csv_text.contains("Dell USB-C Dock WD19 130W"));

    // Import Seller Hub report marking SKU as Listed
    let rep_res = h
        .server
        .post("/api/tools/ebay/import-results")
        .add_header("authorization", &bearer)
        .json(&json!({
            "csvContent": "Action,Status,CustomLabel,ItemID,ErrorMessage\nAdd,Success,AGENT-SKU-1,9988776655,\n"
        }))
        .await;
    assert_eq!(rep_res.status_code(), 200);
    assert_eq!(rep_res.json::<serde_json::Value>()["updated"], 1);

    // Settings encryption never returns raw secrets
    let set_res = h
        .server
        .put("/api/tools/ebay/settings")
        .add_header("cookie", &h.alice_cookie)
        .json(&json!({
            "llmBaseUrl": "https://api.openai.com/v1",
            "llmModel": "gpt-4o-mini",
            "llmApiKey": "sk-secret-value-999"
        }))
        .await;
    assert_eq!(set_res.status_code(), 200);
    let set_body = set_res.text();
    assert!(!set_body.contains("sk-secret-value-999"));
    assert_eq!(set_res.json::<serde_json::Value>()["hasLlmApiKey"], true);
}
