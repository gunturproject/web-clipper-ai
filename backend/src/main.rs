mod config;
mod db;
mod error;
mod models;
mod routes;
mod security;
mod services;

use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderValue, Method},
    middleware,
    routing::{get, post},
    Router,
};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use tower::ServiceBuilder;
use tower_http::{
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};
use tower_governor::{governor::GovernorConfigBuilder, GovernorLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{config::Config, db::Db, services::ai::AiClient, services::autoclip::spawn_autoclip_worker};

#[derive(Clone)]
pub struct AppState {
    pub cfg: Arc<Config>,
    pub db: Db,
    pub http: reqwest::Client,
    pub ai: AiClient,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,web_clipper_backend=debug,tower_http=info".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = Arc::new(Config::from_env()?);
    std::fs::create_dir_all(&cfg.data_dir)?;
    let db = db::connect(&cfg.database_url).await?;
    db::migrate(&db).await?;

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(cfg.fetch_timeout_secs))
        .redirect(reqwest::redirect::Policy::none()) // redirects handled manually with SSRF checks per hop
        .user_agent("ClipperAI/1.0 (+https://github.com/gunturproject)")
        .tcp_keepalive(Duration::from_secs(30))
        .pool_max_idle_per_host(4)
        .build()?;

    let state = AppState {
        ai: AiClient::new(http.clone(), cfg.clone()),
        cfg: cfg.clone(),
        db,
        http,
    };

    spawn_autoclip_worker(state.clone());

    let governor_conf = Arc::new(
        GovernorConfigBuilder::default()
            .per_second(1)
            .burst_size(12)
            .use_headers()
            .finish()
            .ok_or("failed to build rate limiter")?,
    );

    let cors = build_cors(&cfg.allowed_origins);
    let security_headers = ServiceBuilder::new()
        .layer(SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")))
        .layer(SetResponseHeaderLayer::overriding(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")))
        .layer(SetResponseHeaderLayer::overriding(header::HeaderName::from_static("permissions-policy"), HeaderValue::from_static("camera=(), microphone=(), geolocation=(), payment=()")))
        .layer(SetResponseHeaderLayer::overriding(header::HeaderName::from_static("cross-origin-opener-policy"), HeaderValue::from_static("same-origin")))
        .layer(SetResponseHeaderLayer::overriding(header::HeaderName::from_static("cross-origin-resource-policy"), HeaderValue::from_static("same-site")))
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL, HeaderValue::from_static("no-store")))
        .layer(SetResponseHeaderLayer::overriding(header::HeaderName::from_static("pragma"), HeaderValue::from_static("no-cache")))
        .layer(SetResponseHeaderLayer::overriding(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")))
        .layer(SetResponseHeaderLayer::overriding(header::STRICT_TRANSPORT_SECURITY, HeaderValue::from_static("max-age=31536000; includeSubDomains")));

    let api = Router::new()
        .route("/health", get(routes::health::health))
        .route("/clips", get(routes::clips::list_clips).post(routes::clips::create_clip))
        .route("/clips/:id", axum::routing::delete(routes::clips::delete_clip))
        .route("/clips/:id/summarize", post(routes::clips::summarize_clip))
        .route("/rules", get(routes::rules::list_rules).post(routes::rules::create_rule))
        .route("/rules/:id", axum::routing::patch(routes::rules::patch_rule).delete(routes::rules::delete_rule))
        .route("/clipper/capture", post(routes::clips::capture_clip))
        .route("/secrets", post(routes::secrets::create_secret))
        .route("/admin/login", post(routes::admin::admin_login))
        .route("/admin/logout", post(routes::admin::admin_logout))
        .route("/admin/secrets", get(routes::admin::list_secrets))
        .route("/admin/secrets/:id", axum::routing::delete(routes::admin::delete_secret))
        .route_layer(middleware::from_fn_with_state(state.clone(), security::auth::require_api_key_for_writes))
        .route_layer(middleware::from_fn(security::bot::anti_bot))
        .route_layer(middleware::from_fn(security::waf::waf))
        .route_layer(middleware::from_fn_with_state(state.clone(), security::host_guard::enforce_host))
        .route_layer(middleware::from_fn_with_state(state.clone(), security::ip_guard::anti_spoof_proxy));

    let app = Router::new()
        .nest("/api", api)
        .layer(TraceLayer::new_for_http())
        .layer(TimeoutLayer::with_status_code(axum::http::StatusCode::REQUEST_TIMEOUT, Duration::from_secs(20)))
        .layer(RequestBodyLimitLayer::new(cfg.max_body_bytes))
        .layer(DefaultBodyLimit::max(cfg.max_body_bytes))
        .layer(GovernorLayer { config: governor_conf })
        .layer(cors)
        .layer(security_headers)
        .with_state(state);

    let addr: SocketAddr = format!("{}:{}", cfg.host, cfg.port).parse()?;
    tracing::info!("listening on http://{}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await?;
    Ok(())
}

fn build_cors(origins: &[String]) -> CorsLayer {
    let allowed: Vec<HeaderValue> = origins.iter().filter_map(|o| HeaderValue::from_str(o).ok()).collect();
    let mut cors = CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT, header::AUTHORIZATION, header::HeaderName::from_static("x-api-key")])
        .max_age(Duration::from_secs(600));
    cors = if allowed.is_empty() { cors.allow_origin(tower_http::cors::Any) } else { cors.allow_origin(allowed) };
    cors
}
