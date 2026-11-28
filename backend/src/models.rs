use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Clip {
    pub id: String,
    pub title: String,
    pub url: Option<String>,
    pub content: String,
    pub excerpt: String,
    pub summary: Option<String>,
    pub key_points: String,   // JSON array
    pub tags: String,         // JSON array
    pub action_items: String, // JSON array
    pub provider: Option<String>,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct AutoRule {
    pub id: String,
    pub name: String,
    pub url: String,
    pub keywords: String, // JSON array
    pub provider: String,
    pub enabled: i64,
    pub interval_minutes: i64,
    pub last_run_at: Option<String>,
    pub last_status: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateClipInput {
    pub url: Option<String>,
    pub title: Option<String>,
    pub content: Option<String>,
    pub provider: Option<String>,
    pub auto_summarize: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct SummarizeInput {
    pub provider: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateRuleInput {
    pub name: String,
    pub url: String,
    pub keywords: Option<Vec<String>>,
    pub provider: Option<String>,
    pub enabled: Option<bool>,
    pub interval_minutes: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct PatchRuleInput {
    pub name: Option<String>,
    pub url: Option<String>,
    pub keywords: Option<Vec<String>>,
    pub provider: Option<String>,
    pub enabled: Option<bool>,
    pub interval_minutes: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct ClipDto {
    pub id: String,
    pub title: String,
    pub url: Option<String>,
    pub content: String,
    pub excerpt: String,
    pub summary: Option<String>,
    pub key_points: Vec<String>,
    pub tags: Vec<String>,
    pub action_items: Vec<String>,
    pub provider: Option<String>,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct RuleDto {
    pub id: String,
    pub name: String,
    pub url: String,
    pub keywords: Vec<String>,
    pub provider: String,
    pub enabled: bool,
    pub interval_minutes: i64,
    pub last_run_at: Option<String>,
    pub last_status: Option<String>,
    pub created_at: String,
}

fn parse_json_vec(s: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(s).unwrap_or_default()
}

impl From<Clip> for ClipDto {
    fn from(c: Clip) -> Self {
        Self {
            id: c.id,
            title: c.title,
            url: c.url,
            content: c.content,
            excerpt: c.excerpt,
            summary: c.summary,
            key_points: parse_json_vec(&c.key_points),
            tags: parse_json_vec(&c.tags),
            action_items: parse_json_vec(&c.action_items),
            provider: c.provider,
            source: c.source,
            created_at: c.created_at,
            updated_at: c.updated_at,
        }
    }
}

impl From<AutoRule> for RuleDto {
    fn from(r: AutoRule) -> Self {
        Self {
            id: r.id,
            name: r.name,
            url: r.url,
            keywords: parse_json_vec(&r.keywords),
            provider: r.provider,
            enabled: r.enabled != 0,
            interval_minutes: r.interval_minutes,
            last_run_at: r.last_run_at,
            last_status: r.last_status,
            created_at: r.created_at,
        }
    }
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn _parse_dt(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s).ok().map(|d| d.with_timezone(&Utc))
}

#[derive(Debug, Deserialize)]
pub struct SecretCreateInput {
    pub provider: String,
    pub name: Option<String>,
    pub secret: String,
    pub owner_hint: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SecretDto {
    pub id: String,
    pub owner_hint: String,
    pub provider: String,
    pub name: String,
    pub fingerprint: String,
    pub last4: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct AdminLoginInput {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct AdminLoginResp {
    pub token: String,
    pub expires_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AdminUser {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AdminSession {
    pub token_hash: String,
    pub user_id: String,
    pub expires_at: String,
    pub created_at: String,
}
