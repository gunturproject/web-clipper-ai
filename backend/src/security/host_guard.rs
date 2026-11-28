use axum::{
    extract::State,
    http::{Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::AppState;

fn host_from_header(req: &Request<axum::body::Body>) -> Option<String> {
    let h = req.headers().get(axum::http::header::HOST)?.to_str().ok()?.trim();
    if h.is_empty() { return None; }
    // Strip port
    let host = if h.starts_with('[') {
        // IPv6 [::1]:port
        h.split(']').next().unwrap_or(h).trim_start_matches('[').to_string()
    } else {
        h.rsplit_once(':').map(|(a,b)| if b.chars().all(|c| c.is_ascii_digit()) { a } else { h }).unwrap_or(h).to_string()
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty() || host.len() > 255 { return None; }
    Some(host)
}

pub async fn enforce_host(State(state): State<AppState>, req: Request<axum::body::Body>, next: Next) -> Response {
    // If ALLOWED_HOSTS is not configured, don't block (backward compatible for local dev), but still do sanity.
    let host = match host_from_header(&req) {
        Some(h) => h,
        None => return (StatusCode::BAD_REQUEST, "bad request").into_response(),
    };

    // Basic sanity - reject obviously invalid host chars
    let ok = host.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.');
    if !ok {
        return (StatusCode::BAD_REQUEST, "bad request").into_response();
    }

    if !state.cfg.allowed_hosts.is_empty() {
        let allowed = state.cfg.allowed_hosts.iter().any(|h| h == &host);
        if !allowed {
            return (StatusCode::MISDIRECTED_REQUEST, "invalid host").into_response();
        }
    }

    next.run(req).await
}
