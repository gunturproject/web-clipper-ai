use axum::{extract::State, Json};
use serde::Serialize;

use crate::AppState;

#[derive(Serialize)]
pub struct HealthResp {
    status: &'static str,
    providers: Providers,
    security: SecurityInfo,
}
#[derive(Serialize)]
struct Providers { openai: bool, gemini: bool }
#[derive(Serialize)]
struct SecurityInfo { rate_limit: bool, ssrf_protection: bool, api_key_required_for_writes: bool, encrypted_secret_storage: bool }

pub async fn health(State(state): State<AppState>) -> Json<HealthResp> {
    Json(HealthResp {
        status: "ok",
        providers: Providers { openai: state.ai.has_openai(), gemini: state.ai.has_gemini() },
        security: SecurityInfo {
            rate_limit: true,
            ssrf_protection: true,
            api_key_required_for_writes: state.cfg.app_api_key.is_some(),
            encrypted_secret_storage: state.cfg.master_key.is_some(),
        },
    })
}
