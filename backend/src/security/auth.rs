use axum::{
    extract::State,
    http::{Method, Request},
    middleware::Next,
    response::Response,
};
use sha2::{Digest, Sha256};

use crate::{error::AppError, AppState};

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ha = Sha256::digest(a.as_bytes());
    let hb = Sha256::digest(b.as_bytes());
    ha == hb
}

pub async fn require_api_key_for_writes(
    State(state): State<AppState>,
    req: Request<axum::body::Body>,
    next: Next,
) -> Result<Response, AppError> {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let write = matches!(method, Method::POST | Method::PUT | Method::PATCH | Method::DELETE);
    if !write {
        return Ok(next.run(req).await);
    }
    // Admin auth uses Bearer token and has its own checks.
    if path.starts_with("/api/admin/") {
        return Ok(next.run(req).await);
    }
    // /api/secrets is a write endpoint; if APP_API_KEY is configured, require it like other writes.
    let Some(expected) = state.cfg.app_api_key.as_ref() else {
        return Ok(next.run(req).await);
    };

    let provided = req
        .headers()
        .get("x-api-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    match provided {
        Some(key) if constant_time_eq(key, expected) => Ok(next.run(req).await),
        _ => Err(AppError::Unauthorized),
    }
}
