use crate::tools::auth::AuthUser;
use crate::tools::session::SessionStore;
use axum::extract::FromRequestParts;
use axum::http::StatusCode;
use axum::http::{header, request::Parts};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use sqlx::Row;
use std::sync::Arc;
use tokio::sync::Mutex;

pub const PAT_PREFIX: &str = "tools_pat_";

pub struct AuthenticatedUser(pub AuthUser);

pub fn hash_pat_token(raw_token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_token.as_bytes());
    hex::encode(hasher.finalize())
}

impl<S> FromRequestParts<S> for AuthenticatedUser
where
    S: Send + Sync,
{
    type Rejection = (StatusCode, String);

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let headers = &parts.headers;

        // 1. Check Personal Access Token (Authorization: Bearer tools_pat_...) for AI agents / CLI
        if let Some(auth_val) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
            let trimmed = auth_val.trim();
            if let Some(token) =
                trimmed.strip_prefix("Bearer ").or_else(|| trimmed.strip_prefix("bearer "))
            {
                let token = token.trim();
                if !token.starts_with(PAT_PREFIX) || token.len() <= PAT_PREFIX.len() {
                    return Err((StatusCode::UNAUTHORIZED, "Invalid API token".to_string()));
                }

                let pool = parts
                    .extensions
                    .get::<Arc<PgPool>>()
                    .ok_or((StatusCode::INTERNAL_SERVER_ERROR, "DB pool missing".to_string()))?
                    .clone();

                let token_hash = hash_pat_token(token);
                let row = sqlx::query(
                    "SELECT t.id AS token_id, u.id AS user_id \
                     FROM user_api_tokens t \
                     JOIN users u ON u.id = t.user_id \
                     WHERE t.token_hash = $1 \
                       AND u.is_active = TRUE \
                       AND (t.expires_at IS NULL OR t.expires_at > now())",
                )
                .bind(&token_hash)
                .fetch_optional(&*pool)
                .await
                .map_err(|e| {
                    tracing::error!("PAT lookup error: {e}");
                    (StatusCode::INTERNAL_SERVER_ERROR, "Authentication lookup failed".to_string())
                })?;

                return match row {
                    Some(row) => {
                        let token_id: sqlx::types::Uuid = row.try_get("token_id").map_err(|e| {
                            tracing::error!("PAT token_id parse error: {e}");
                            (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                "Authentication lookup failed".to_string(),
                            )
                        })?;
                        let user_id: sqlx::types::Uuid = row.try_get("user_id").map_err(|e| {
                            tracing::error!("PAT user_id parse error: {e}");
                            (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                "Authentication lookup failed".to_string(),
                            )
                        })?;

                        // Best-effort update of last_used_at
                        if let Err(e) = sqlx::query(
                            "UPDATE user_api_tokens SET last_used_at = now() WHERE id = $1",
                        )
                        .bind(token_id)
                        .execute(&*pool)
                        .await
                        {
                            tracing::warn!("Failed to update token last_used_at: {e}");
                        }

                        Ok(Self(AuthUser { id: user_id }))
                    }
                    None => {
                        Err((StatusCode::UNAUTHORIZED, "Invalid or expired API token".to_string()))
                    }
                };
            }
        }

        // 2. Fall back to HttpOnly session cookie (`sid`)
        let cookie_header = headers.get(header::COOKIE).and_then(|v| v.to_str().ok()).unwrap_or("");
        if cookie_header.is_empty() {
            return Err((StatusCode::UNAUTHORIZED, "No session cookie".to_string()));
        }

        // parse sid from cookie header using the SessionStore helper
        let sid = crate::tools::session::SessionStore::parse_sid_from_cookie(cookie_header)
            .ok_or((StatusCode::UNAUTHORIZED, "No sid cookie".to_string()))?;

        // Extract session store from request extensions (expected to be Extension<Option<Arc<Mutex<SessionStore>>>>)
        let store = parts
            .extensions
            .get::<Option<Arc<Mutex<SessionStore>>>>()
            .ok_or((
                StatusCode::INTERNAL_SERVER_ERROR,
                "Session store extension missing".to_string(),
            ))?
            .clone()
            .ok_or((StatusCode::UNAUTHORIZED, "No session store configured".to_string()))?;

        // Lock and query session
        let mut guard = store.lock().await;
        match guard.get_session(&sid).await {
            Ok(Some(sess)) => {
                // Load user from DB
                let pool = parts
                    .extensions
                    .get::<Arc<PgPool>>()
                    .ok_or((StatusCode::INTERNAL_SERVER_ERROR, "DB pool missing".to_string()))?
                    .clone();
                let row = sqlx::query("SELECT id FROM users WHERE id = $1")
                    .bind(sess.user_id)
                    .fetch_one(&*pool)
                    .await
                    .map_err(|e| {
                        tracing::error!("Session user DB error: {e}");
                        (
                            StatusCode::INTERNAL_SERVER_ERROR,
                            "Authentication lookup failed".to_string(),
                        )
                    })?;

                let id: sqlx::types::Uuid = row.try_get("id").map_err(|e| {
                    tracing::error!("Session user row parse error: {e}");
                    (StatusCode::INTERNAL_SERVER_ERROR, "Authentication lookup failed".to_string())
                })?;
                let user = AuthUser { id };

                Ok(Self(user))
            }
            Ok(None) => Err((StatusCode::UNAUTHORIZED, "Session not found".to_string())),
            Err(e) => {
                tracing::error!("Session Redis error: {e}");
                Err((StatusCode::INTERNAL_SERVER_ERROR, "Session service unavailable".to_string()))
            }
        }
    }
}
