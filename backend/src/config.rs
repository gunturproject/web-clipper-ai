use std::{env, path::PathBuf};

#[derive(Clone, Debug)]
pub struct Config {
    pub host: String,
    pub port: u16,
    pub database_url: String,
    pub data_dir: PathBuf,
    pub allowed_origins: Vec<String>,
    pub allowed_hosts: Vec<String>,
    pub trusted_proxies: Vec<std::net::IpAddr>,
    pub block_proxy_headers: bool,
    pub block_private_client_ips: bool,
    pub app_api_key: Option<String>,
    pub openai_api_key: Option<String>,
    pub openai_model: String,
    pub gemini_api_key: Option<String>,
    pub gemini_model: String,
    pub auto_clip_interval_secs: u64,
    pub fetch_timeout_secs: u64,
    pub max_content_chars: usize,
    pub max_body_bytes: usize,
    pub master_key: Option<String>,
    pub admin_password_hash: Option<String>,
    pub admin_bootstrap_password: Option<String>,
}

impl Config {
    pub fn from_env() -> Result<Self, Box<dyn std::error::Error>> {
        let database_url = env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite://./data/clipper.db".into());
        let data_dir = PathBuf::from("./data");
        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .unwrap_or_else(|_| "http://localhost:4321,http://127.0.0.1:4321".into())
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let allowed_hosts = env::var("ALLOWED_HOSTS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        let app_api_key = env::var("APP_API_KEY").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let trusted_proxies = env::var("TRUSTED_PROXIES")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse().ok())
            .collect();
        let block_proxy_headers = env::var("BLOCK_PROXY_HEADERS").map(|v| v == "1" || v.eq_ignore_ascii_case("true")).unwrap_or(true);
        let block_private_client_ips = env::var("BLOCK_PRIVATE_CLIENT_IPS").map(|v| v == "1" || v.eq_ignore_ascii_case("true")).unwrap_or(true);
        Ok(Self {
            host: env::var("HOST").unwrap_or_else(|_| "0.0.0.0".into()),
            port: env::var("PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(8080),
            database_url,
            data_dir,
            allowed_origins,
            allowed_hosts,
            trusted_proxies,
            block_proxy_headers,
            block_private_client_ips,
            app_api_key,
            openai_api_key: env::var("OPENAI_API_KEY").ok().filter(|s| !s.trim().is_empty()),
            openai_model: env::var("OPENAI_MODEL").unwrap_or_else(|_| "gpt-4.1-mini".into()),
            gemini_api_key: env::var("GEMINI_API_KEY").ok().filter(|s| !s.trim().is_empty()),
            gemini_model: env::var("GEMINI_MODEL").unwrap_or_else(|_| "gemini-2.0-flash".into()),
            auto_clip_interval_secs: env::var("AUTO_CLIP_INTERVAL_SECS").ok().and_then(|v| v.parse().ok()).unwrap_or(60).max(15),
            fetch_timeout_secs: env::var("FETCH_TIMEOUT_SECS").ok().and_then(|v| v.parse().ok()).unwrap_or(15).clamp(5, 30),
            max_content_chars: env::var("MAX_CONTENT_CHARS").ok().and_then(|v| v.parse().ok()).unwrap_or(30_000).clamp(1_000, 100_000),
            max_body_bytes: 256 * 1024,
            master_key: env::var("MASTER_KEY").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
            admin_password_hash: env::var("ADMIN_PASSWORD_HASH").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
            admin_bootstrap_password: env::var("ADMIN_BOOTSTRAP_PASSWORD").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        })
    }
}
