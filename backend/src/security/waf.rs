use axum::{
    body::to_bytes,
    http::{Method, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use once_cell::sync::Lazy;
use regex::Regex;

static SQLI_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(\bunion\b.{1,20}\bselect\b|\bselect\b.{1,40}\bfrom\b|\binsert\b.{1,20}\binto\b|\bupdate\b.{1,20}\bset\b|\bdelete\b.{1,20}\bfrom\b|\bdrop\b\s+\b(table|database)\b|--|#|/\*|\*/|;\s*(shutdown|drop|alter)|\bor\b\s+['\"]?\d+['\"]?\s*=\s*['\"]?\d+['\"]?|\band\b\s+['\"]?\d+['\"]?\s*=\s*['\"]?\d+['\"]?)").unwrap()
});
static XSS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(<\s*script\b|javascript\s*:|on\w+\s*=|<\s*iframe\b|<\s*object\b|<\s*embed\b|<\s*svg\b[^>]*on\w+=|data\s*:\s*text/html)").unwrap()
});
static PATH_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\.\./|\.\.\\|%2e%2e|/etc/passwd|/proc/self|\\windows\\system32)").unwrap());
static CMD_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(\b(wget|curl|nc|netcat|bash|sh|cmd\.exe|powershell)\b\s+|`[^`]+`|\$\([^)]+\))").unwrap());

fn is_suspicious(s: &str) -> bool {
    let t = s.trim();
    if t.is_empty() { return false; }
    // Ignore very large bodies here; they are size-limited elsewhere.
    if t.len() > 64_000 { return true; }
    SQLI_RE.is_match(t) || XSS_RE.is_match(t) || PATH_RE.is_match(t) || CMD_RE.is_match(t)
}

pub async fn waf(req: Request<axum::body::Body>, next: Next) -> Response {
    let method = req.method().clone();
    let path_q = req.uri().path_and_query().map(|pq| pq.as_str()).unwrap_or(req.uri().path()).to_string();
    if is_suspicious(&path_q) {
        return (StatusCode::BAD_REQUEST, "blocked").into_response();
    }

    // Enforce JSON content-type for write API calls with bodies.
    if matches!(method, Method::POST | Method::PUT | Method::PATCH) && req.uri().path().starts_with("/api/") {
        let ct = req.headers().get(axum::http::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
        if !ct.to_lowercase().starts_with("application/json") {
            return (StatusCode::UNSUPPORTED_MEDIA_TYPE, "content-type must be application/json").into_response();
        }
    }

    // Inspect small bodies for obvious payloads.
    if matches!(method, Method::POST | Method::PUT | Method::PATCH | Method::DELETE) {
        let (parts, body) = req.into_parts();
        let bytes = match to_bytes(body, 256 * 1024).await {
            Ok(b) => b,
            Err(_) => return (StatusCode::PAYLOAD_TOO_LARGE, "payload too large").into_response(),
        };
        if let Ok(text) = std::str::from_utf8(&bytes) {
            if is_suspicious(text) {
                return (StatusCode::BAD_REQUEST, "blocked").into_response();
            }
        }
        let req = Request::from_parts(parts, axum::body::Body::from(bytes));
        return next.run(req).await;
    }

    next.run(req).await
}
