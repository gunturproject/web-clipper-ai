use reqwest::header::CONTENT_TYPE;

use crate::{error::AppError, security::{ssrf::validate_public_http_url, validate::sanitize_html_to_text}};

pub struct FetchedPage {
    pub url: String,
    pub title: Option<String>,
    pub text: String,
}

pub async fn fetch_page(http: &reqwest::Client, raw_url: &str, max_chars: usize) -> Result<FetchedPage, AppError> {
    let url = validate_public_http_url(raw_url)?;
    let resp = http
        .get(url.clone())
        .header(reqwest::header::ACCEPT, "text/html,text/plain,application/xhtml+xml")
        .send()
        .await
        .map_err(AppError::Reqwest)?;
    if !resp.status().is_success() {
        return Err(AppError::Upstream(format!("fetch failed: {}", resp.status())));
    }
    let final_url = resp.url().to_string();
    crate::security::ssrf::validate_public_http_url(&final_url)?; // re-check after redirects
    let content_type = resp.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_lowercase();
    if !(content_type.contains("text/html") || content_type.contains("text/plain") || content_type.contains("application/xhtml+xml") || content_type.is_empty()) {
        return Err(AppError::BadRequest("unsupported content type".into()));
    }
    if let Some(len) = resp.content_length() {
        if len > 1_500_000 { return Err(AppError::BadRequest("page too large".into())); }
    }
    let bytes = resp.bytes().await.map_err(AppError::Reqwest)?;
    if bytes.len() > 1_500_000 {
        return Err(AppError::BadRequest("page too large".into()));
    }
    let body = String::from_utf8_lossy(&bytes).to_string();
    let title = extract_title(&body);
    let text = if content_type.contains("text/plain") {
        body.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max_chars).collect()
    } else {
        sanitize_html_to_text(&body, max_chars)
    };
    if text.trim().is_empty() {
        return Err(AppError::Upstream("no readable content found".into()));
    }
    Ok(FetchedPage { url: url.to_string(), title, text })
}

fn extract_title(html: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let start = lower.find("<title>")? + 7;
    let end = lower[start..].find("</title>")? + start;
    let t = html[start..end].split_whitespace().collect::<Vec<_>>().join(" ");
    let t = t.chars().take(140).collect::<String>();
    if t.is_empty() { None } else { Some(t) }
}
