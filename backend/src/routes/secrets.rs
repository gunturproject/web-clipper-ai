use axum::{extract::State, Json};
use serde::Serialize;
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::{now_iso, SecretCreateInput, SecretDto},
    security::crypto::{encrypt_secret, fingerprint, last4},
    security::validate::{clean_text, clean_optional_text},
    AppState,
};

#[derive(Serialize)]
pub struct ItemResp { pub item: SecretDto }

pub async fn create_secret(State(state): State<AppState>, Json(input): Json<SecretCreateInput>) -> AppResult<Json<ItemResp>> {
    let Some(master) = state.cfg.master_key.as_ref() else {
        return Err(AppError::Forbidden("secret storage not configured".into()));
    };
    let provider = clean_text(&input.provider, 32, "provider")?.to_lowercase();
    if !matches!(provider.as_str(), "openai" | "gemini" | "other") {
        return Err(AppError::BadRequest("invalid provider".into()));
    }
    let name = clean_optional_text(input.name, 80, "name")?.unwrap_or_else(|| "API Key".into());
    let owner_hint = clean_optional_text(input.owner_hint, 80, "owner_hint")?.unwrap_or_else(|| "anonymous".into());
    // Do not apply suspicious-pattern filter to secret material; it can contain arbitrary chars.
    let secret = input.secret.trim().to_string();
    if secret.chars().count() < 8 || secret.chars().count() > 512 {
        return Err(AppError::BadRequest("invalid secret".into()));
    }
    if secret.chars().any(|c| c.is_control()) {
        return Err(AppError::BadRequest("invalid secret".into()));
    }

    let id = Uuid::new_v4().to_string();
    let aad = format!("secret:{}:{}", provider, id);
    let ciphertext = encrypt_secret(master, &secret, &aad)?;
    let fp = fingerprint(&secret);
    let l4 = last4(&secret);
    let now = now_iso();
    sqlx::query("INSERT INTO user_secrets (id,owner_hint,provider,name,ciphertext,key_version,fingerprint,last4,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(&id).bind(&owner_hint).bind(&provider).bind(&name).bind(&ciphertext).bind(1i64).bind(&fp).bind(&l4).bind(&now).bind(&now)
        .execute(&state.db).await?;

    Ok(Json(ItemResp { item: SecretDto { id, owner_hint, provider, name, fingerprint: fp, last4: l4, created_at: now.clone(), updated_at: now } }))
}
