use once_cell::sync::Lazy;
use regex::Regex;

use crate::error::AppError;

static CONTROL_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]").unwrap());
static SUSPICIOUS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(<\s*script|javascript:|data:text/html|onerror\s*=|onload\s*=|union\s+select|sleep\s*\(|\bor\b\s+1=1|--|/\*|\*/|@@|char\(|nchar\(|varchar\(|alter\s+table|drop\s+table|insert\s+into|xp_cmdshell)").unwrap()
});

pub fn clean_text(input: &str, max_len: usize, field: &str) -> Result<String, AppError> {
    let s = CONTROL_RE.replace_all(input, " ").trim().to_string();
    if s.chars().count() > max_len {
        return Err(AppError::BadRequest(format!("{field} too long")));
    }
    // Only block obvious injection patterns on short metadata fields.
    // Long-form clip/content fields may legitimately contain code snippets; we store as text and escape on render.
    let is_metadata = matches!(field, "id" | "url" | "provider" | "name" | "username" | "owner_hint" | "tag" | "title" | "password");
    if is_metadata && SUSPICIOUS_RE.is_match(&s) {
        return Err(AppError::BadRequest(format!("{field} contains suspicious pattern")));
    }
    Ok(s)
}

pub fn clean_optional_text(input: Option<String>, max_len: usize, field: &str) -> Result<Option<String>, AppError> {
    match input {
        Some(v) => {
            let c = clean_text(&v, max_len, field)?;
            if c.is_empty() { Ok(None) } else { Ok(Some(c)) }
        }
        None => Ok(None),
    }
}

pub fn validate_provider(p: &str) -> Result<String, AppError> {
    match p.to_ascii_lowercase().as_str() {
        "openai" | "gemini" => Ok(p.to_ascii_lowercase()),
        _ => Err(AppError::BadRequest("invalid provider".into())),
    }
}

pub fn clean_tags(tags: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for t in tags {
        let c = t.trim().to_lowercase();
        let c: String = c.chars().filter(|ch| ch.is_alphanumeric() || *ch == '-' || *ch == '_' || *ch == ' ').take(32).collect();
        let c = c.trim().to_string();
        if c.is_empty() { continue; }
        if !out.iter().any(|x: &String| x == &c) { out.push(c); }
        if out.len() >= 12 { break; }
    }
    out
}

pub fn sanitize_html_to_text(html: &str, max_chars: usize) -> String {
    let cleaned = ammonia::Builder::default()
        .tags(std::collections::HashSet::new())
        .clean(html)
        .to_string();
    let text = html2text::from_read(cleaned.as_bytes(), 100).unwrap_or_else(|_| cleaned);
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    compact.chars().take(max_chars).collect()
}
