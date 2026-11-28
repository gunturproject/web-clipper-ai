use axum::{
    http::{Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};

const BAD_UA_FRAGMENTS: &[&str] = &[
    "sqlmap", "nikto", "nmap", "masscan", "python-requests", "libwww-perl",
    "scrapy", "httpclient", "go-http-client", "java/", "okhttp", "crawler", "spider", "bot",
    "headless", "phantom", "acunetix", "nessus", "dirbuster", "fuzz", "scanner", "zgrab", "nuclei",
];

pub async fn anti_bot(req: Request<axum::body::Body>, next: Next) -> Response {
    let ua = req
        .headers()
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    // Allow browser-like or explicit app clients; reject obvious scanners and empty UA on write paths.
    let method = req.method().clone();
    let is_write = matches!(method.as_str(), "POST" | "PUT" | "PATCH" | "DELETE");
    let suspicious = BAD_UA_FRAGMENTS.iter().any(|f| ua.contains(f));
    let missing = ua.trim().is_empty();

    if (is_write && missing) || suspicious {
        // Allow legitimate curl for local dev only when explicitly marked.
        let allow_dev = req.headers().get("x-clipper-dev").and_then(|v| v.to_str().ok()) == "1";
        if !allow_dev {
            return (StatusCode::FORBIDDEN, "blocked").into_response();
        }
    }

    // Simple header sanity checks for common exploit/proxy abuse patterns.
    let has_bad_host_chars = req
        .headers()
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(|h| h.chars().any(|c| !(c.is_ascii_alphanumeric() || matches!(c, '.' | ':' | '-' | '[' | ']'))))
        .unwrap_or(false);
    if has_bad_host_chars {
        return (StatusCode::BAD_REQUEST, "bad request").into_response();
    }

    next.run(req).await
}
