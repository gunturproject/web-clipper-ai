use reqwest::header::{CONTENT_TYPE, LOCATION};
use url::Url;

use crate::{error::AppError, security::{ssrf::validate_public_http_url, validate::sanitize_html_to_text}};

pub struct FetchedPage {
    pub url: String,
    pub title: Option<String>,
    pub text: String,
}

const MAX_REDIRECTS: usize = 5;
const MAX_BYTES: usize = 1_500_000;

pub async fn fetch_page(http: &reqwest::Client, raw_url: &str, max_chars: usize) -> Result<FetchedPage, AppError> {
    let mut current = validate_public_http_url(raw_url)?;

    for _ in 0..=MAX_REDIRECTS {
        let resp = http
            .get(current.clone())
            .header(reqwest::header::ACCEPT, "text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.1")
            .header(reqwest::header::USER_AGENT, "ClipperAI/1.0")
            .send()
            .await
            .map_err(|_| AppError::Upstream("fetch failed".into()))?;

        if resp.status().is_redirection() {
            let loc = resp.headers().get(LOCATION).and_then(|v| v.to_str().ok())
                .ok_or_else(|| AppError::BadRequest("invalid redirect".into()))?;
            let next = current.join(loc).map_err(|_| AppError::BadRequest("invalid redirect".into()))?;
            // Block credentialed redirects and scheme tricks
            if !next.username().is_empty() || next.password().is_some() {
                return Err(AppError::Forbidden("redirect not allowed".into()));
            }
            current = validate_public_http_url(next.as_str())?;
            continue;
        }

        if !resp.status().is_success() {
            return Err(AppError::Upstream("fetch failed".into()));
        }

        // Re-validate final URL (defense in depth) and enforce no credentials
        let final_url = resp.url().clone();
        if !final_url.username().is_empty() || final_url.password().is_some() {
            return Err(AppError::Forbidden("url not allowed".into()));
        }
        let final_url = validate_public_http_url(final_url.as_str())?;

        let content_type = resp.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_lowercase();
        if !(content_type.contains("text/html") || content_type.contains("text/plain") || content_type.contains("application/xhtml+xml") || content_type.is_empty()) {
            return Err(AppError::BadRequest("unsupported content type".into()));
        }
        if let Some(len) = resp.content_length() {
            if len as usize > MAX_BYTES { return Err(AppError::BadRequest("page too large".into())); }
        }

        let bytes = read_limited(resp, MAX_BYTES).await?;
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
        return Ok(FetchedPage { url: final_url.to_string(), title, text });
    }

    Err(AppError::BadRequest("too many redirects".into()))
}

async fn read_limited(resp: reqwest::Response, max: usize) -> Result<Vec<u8>, AppError> {
    let mut out: Vec<u8> = Vec::new();
    let mut stream = resp;
    while let Some(chunk) = stream.chunk().await.map_err(|_| AppError::Upstream("fetch failed".into()))? {
        if out.len() + chunk.len() > max { return Err(AppError::BadRequest("page too large".into())); }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

fn extract_title(html: &str) -> Option<String> {
    let lower = html.to_lowercase();
    let start = lower.find("<title>")? + 7;
    let end = lower[start..].find("</title>")? + start;
    let t = html[start..end].split_whitespace().collect::<Vec<_>>().join(" ");
    let t = t.chars().take(140).collect::<String>();
    if t.is_empty() { None } else { Some(t) }
}
