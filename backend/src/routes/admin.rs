use axum::{extract::{Path, State}, http::HeaderMap, Json};
use serde::Serialize;
use uuid::Uuid;
use chrono::{Utc, Duration};

use crate::{
    error::{AppError, AppResult},
    models::{now_iso, AdminLoginInput, AdminLoginResp, SecretDto},
    security::crypto::{hash_password, verify_password, fingerprint},
    security::validate::clean_text,
    AppState,
};

#[derive(Serialize)]
pub struct OkResp { ok: bool }
#[derive(Serialize)]
pub struct SecretsResp { items: Vec<SecretDto> }

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let v = headers.get(axum::http::header::AUTHORIZATION)?.to_str().ok()?.trim();
    let token = v.strip_prefix("Bearer ")?.trim();
    if token.is_empty() || token.len() > 256 { return None; }
    Some(token.to_string())
}

async fn require_admin(state: &AppState, headers: &HeaderMap) -> AppResult<()> {
    let Some(token) = extract_bearer(headers) else { return Err(AppError::Unauthorized); };
    let token_hash = fingerprint(&token);
    let row: Option<(String,)> = sqlx::query_as("SELECT expires_at FROM admin_sessions WHERE token_hash=?")
        .bind(&token_hash).fetch_optional(&state.db).await?;
    let Some((exp,)) = row else { return Err(AppError::Unauthorized); };
    let Ok(exp_dt) = chrono::DateTime::parse_from_rfc3339(&exp) else { return Err(AppError::Unauthorized); };
    if exp_dt.with_timezone(&Utc) < Utc::now() {
        let _ = sqlx::query("DELETE FROM admin_sessions WHERE token_hash=?").bind(&token_hash).execute(&state.db).await;
        return Err(AppError::Unauthorized);
    }
    Ok(())
}

pub async fn admin_login(State(state): State<AppState>, Json(input): Json<AdminLoginInput>) -> AppResult<Json<AdminLoginResp>> {
    let username = clean_text(&input.username, 64, "username")?.to_lowercase();
    let password = clean_text(&input.password, 128, "password")?;
    if password.len() < 12 { return Err(AppError::Unauthorized); }

    let row: Option<(String,String)> = sqlx::query_as("SELECT id, password_hash FROM admin_users WHERE username=?")
        .bind(&username).fetch_optional(&state.db).await?;

    let user_id = if let Some((id, ph)) = row {
        if !verify_password(&password, &ph) { return Err(AppError::Unauthorized); }
        id
    } else {
        // Bootstrap: only if no admin exists. Require explicit hash or bootstrap password from env.
        let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM admin_users").fetch_one(&state.db).await?;
        if count.0 > 0 { return Err(AppError::Unauthorized); }
        let hash = if let Some(h) = state.cfg.admin_password_hash.clone() {
            h
        } else if let Some(pw) = state.cfg.admin_bootstrap_password.clone() {
            if pw.len() < 12 || pw != password { return Err(AppError::Unauthorized); }
            hash_password(&pw)?
        } else {
            return Err(AppError::Unauthorized);
        };
        let id = Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO admin_users (id,username,password_hash,created_at) VALUES (?,?,?,?)")
            .bind(&id).bind(&username).bind(&hash).bind(now_iso()).execute(&state.db).await?;
        id
    };

    let token = format!("adm_{}_{}", Uuid::new_v4(), Uuid::new_v4());
    let token_hash = fingerprint(&token);
    let exp = (Utc::now() + Duration::hours(2)).to_rfc3339();
    sqlx::query("INSERT INTO admin_sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)")
        .bind(&token_hash).bind(&user_id).bind(&exp).bind(now_iso()).execute(&state.db).await?;
    let _ = sqlx::query("DELETE FROM admin_sessions WHERE expires_at < ?").bind(Utc::now().to_rfc3339()).execute(&state.db).await;
    Ok(Json(AdminLoginResp { token, expires_at: exp }))
}

pub async fn admin_logout(State(state): State<AppState>, headers: HeaderMap) -> AppResult<Json<OkResp>> {
    if let Some(token) = extract_bearer(&headers) {
        let token_hash = fingerprint(&token);
        let _ = sqlx::query("DELETE FROM admin_sessions WHERE token_hash=?").bind(token_hash).execute(&state.db).await;
    }
    Ok(Json(OkResp { ok: true }))
}

pub async fn list_secrets(State(state): State<AppState>, headers: HeaderMap) -> AppResult<Json<SecretsResp>> {
    require_admin(&state, &headers).await?;
    let rows: Vec<(String,String,String,String,String,String,String,String)> = sqlx::query_as(
        "SELECT id, owner_hint, provider, name, fingerprint, last4, created_at, updated_at FROM user_secrets ORDER BY created_at DESC LIMIT 200"
    ).fetch_all(&state.db).await?;
    let items = rows.into_iter().map(|(id,owner_hint,provider,name,fingerprint,last4,created_at,updated_at)| SecretDto {
        id, owner_hint, provider, name, fingerprint, last4, created_at, updated_at
    }).collect();
    Ok(Json(SecretsResp { items }))
}

pub async fn delete_secret(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>) -> AppResult<Json<OkResp>> {
    require_admin(&state, &headers).await?;
    let id = clean_text(&id, 64, "id")?;
    let res = sqlx::query("DELETE FROM user_secrets WHERE id=?").bind(id).execute(&state.db).await?;
    if res.rows_affected() == 0 { return Err(AppError::NotFound); }
    Ok(Json(OkResp { ok: true }))
}
