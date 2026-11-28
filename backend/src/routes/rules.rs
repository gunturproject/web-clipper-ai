use axum::{extract::{Path, State}, Json};
use serde::Serialize;
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::{now_iso, AutoRule, CreateRuleInput, PatchRuleInput, RuleDto},
    security::{ssrf::validate_public_http_url, validate::{clean_optional_text, clean_tags, clean_text, validate_provider}},
    AppState,
};

#[derive(Serialize)]
pub struct ListResp { pub items: Vec<RuleDto> }
#[derive(Serialize)]
pub struct ItemResp { pub item: RuleDto }
#[derive(Serialize)]
pub struct OkResp { pub ok: bool }

pub async fn list_rules(State(state): State<AppState>) -> AppResult<Json<ListResp>> {
    let rows = sqlx::query_as::<_, AutoRule>("SELECT * FROM auto_rules ORDER BY created_at DESC LIMIT 100")
        .fetch_all(&state.db).await?;
    Ok(Json(ListResp { items: rows.into_iter().map(Into::into).collect() }))
}

pub async fn create_rule(State(state): State<AppState>, Json(input): Json<CreateRuleInput>) -> AppResult<Json<ItemResp>> {
    let name = clean_text(&input.name, 80, "name")?;
    let url = clean_text(&input.url, 500, "url")?;
    validate_public_http_url(&url)?;
    let provider = validate_provider(&input.provider.unwrap_or_else(|| "openai".into()))?;
    if !state.ai.has_openai() && provider == "openai" { return Err(AppError::BadRequest("openai not configured".into())); }
    if !state.ai.has_gemini() && provider == "gemini" { return Err(AppError::BadRequest("gemini not configured".into())); }
    let keywords = clean_tags(input.keywords.unwrap_or_default());
    let interval = input.interval_minutes.unwrap_or(60).clamp(5, 1440);
    let enabled = input.enabled.unwrap_or(true);
    let id = Uuid::new_v4().to_string();
    let now = now_iso();
    sqlx::query("INSERT INTO auto_rules (id,name,url,keywords,provider,enabled,interval_minutes,last_run_at,last_status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(&id).bind(&name).bind(&url).bind(serde_json::to_string(&keywords).unwrap_or("[]".into()))
        .bind(&provider).bind(if enabled {1} else {0}).bind(interval).bind::<Option<String>>(None).bind::<Option<String>>(None).bind(&now)
        .execute(&state.db).await?;
    let row = sqlx::query_as::<_, AutoRule>("SELECT * FROM auto_rules WHERE id=?").bind(&id).fetch_one(&state.db).await?;
    Ok(Json(ItemResp { item: row.into() }))
}

pub async fn patch_rule(State(state): State<AppState>, Path(id): Path<String>, Json(input): Json<PatchRuleInput>) -> AppResult<Json<ItemResp>> {
    let id = clean_text(&id, 64, "id")?;
    let mut row = sqlx::query_as::<_, AutoRule>("SELECT * FROM auto_rules WHERE id=?").bind(&id).fetch_optional(&state.db).await?.ok_or(AppError::NotFound)?;

    if let Some(name) = clean_optional_text(input.name, 80, "name")? { row.name = name; }
    if let Some(url) = clean_optional_text(input.url, 500, "url")? { validate_public_http_url(&url)?; row.url = url; }
    if let Some(provider) = input.provider { let p = validate_provider(&provider)?; row.provider = p; }
    if let Some(keywords) = input.keywords { row.keywords = serde_json::to_string(&clean_tags(keywords)).unwrap_or("[]".into()); }
    if let Some(enabled) = input.enabled { row.enabled = if enabled {1} else {0}; }
    if let Some(interval) = input.interval_minutes { row.interval_minutes = interval.clamp(5, 1440); }

    sqlx::query("UPDATE auto_rules SET name=?,url=?,keywords=?,provider=?,enabled=?,interval_minutes=? WHERE id=?")
        .bind(&row.name).bind(&row.url).bind(&row.keywords).bind(&row.provider).bind(row.enabled).bind(row.interval_minutes).bind(&id)
        .execute(&state.db).await?;
    let row = sqlx::query_as::<_, AutoRule>("SELECT * FROM auto_rules WHERE id=?").bind(&id).fetch_one(&state.db).await?;
    Ok(Json(ItemResp { item: row.into() }))
}

pub async fn delete_rule(State(state): State<AppState>, Path(id): Path<String>) -> AppResult<Json<OkResp>> {
    let id = clean_text(&id, 64, "id")?;
    let res = sqlx::query("DELETE FROM auto_rules WHERE id=?").bind(id).execute(&state.db).await?;
    if res.rows_affected() == 0 { return Err(AppError::NotFound); }
    Ok(Json(OkResp { ok: true }))
}
