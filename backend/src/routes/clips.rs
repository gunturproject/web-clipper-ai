use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    error::{AppError, AppResult},
    models::{now_iso, Clip, ClipDto, CreateClipInput, SummarizeInput},
    security::validate::{clean_optional_text, clean_text, validate_provider},
    services::fetcher::fetch_page,
    AppState,
};

#[derive(Deserialize)]
pub struct ListQuery {
    pub q: Option<String>,
    pub tag: Option<String>,
    pub provider: Option<String>,
}

#[derive(Serialize)]
pub struct ListResp { pub items: Vec<ClipDto> }
#[derive(Serialize)]
pub struct ItemResp { pub item: ClipDto }
#[derive(Serialize)]
pub struct OkResp { pub ok: bool }

pub async fn list_clips(State(state): State<AppState>, Query(q): Query<ListQuery>) -> AppResult<Json<ListResp>> {
    let qtext = q.q.unwrap_or_default().trim().to_lowercase();
    let tag = q.tag.unwrap_or_default().trim().to_lowercase();
    let provider = q.provider.unwrap_or_default().trim().to_lowercase();

    let mut rows = sqlx::query_as::<_, Clip>("SELECT * FROM clips ORDER BY created_at DESC LIMIT 200")
        .fetch_all(&state.db)
        .await?;

    rows.retain(|c| {
        let ok_q = qtext.is_empty() || format!("{} {} {} {}", c.title, c.excerpt, c.summary.clone().unwrap_or_default(), c.tags).to_lowercase().contains(&qtext);
        let ok_tag = tag.is_empty() || c.tags.to_lowercase().contains(&format!("\"{}\"", tag)) || c.tags.to_lowercase().contains(&tag);
        let ok_p = provider.is_empty() || c.provider.clone().unwrap_or_default().to_lowercase() == provider;
        ok_q && ok_tag && ok_p
    });

    Ok(Json(ListResp { items: rows.into_iter().map(Into::into).collect() }))
}

pub async fn create_clip(State(state): State<AppState>, Json(input): Json<CreateClipInput>) -> AppResult<Json<ItemResp>> {
    let url = clean_optional_text(input.url, 500, "url")?;
    let mut title = clean_optional_text(input.title, 180, "title")?;
    let mut content = clean_optional_text(input.content, state.cfg.max_content_chars, "content")?.unwrap_or_default();
    let auto_summarize = input.auto_summarize.unwrap_or(true);
    let requested_provider = clean_optional_text(input.provider, 20, "provider")?;

    if url.is_none() && content.trim().is_empty() {
        return Err(AppError::BadRequest("url or content required".into()));
    }

    let mut source = "manual".to_string();
    let final_url = if let Some(u) = url.as_ref() {
        let page = fetch_page(&state.http, u, state.cfg.max_content_chars).await?;
        if content.trim().is_empty() { content = page.text; }
        if title.as_ref().map(|t| t.trim().is_empty()).unwrap_or(true) { title = page.title; }
        source = "url".to_string();
        Some(page.url)
    } else { None };

    let title = title.unwrap_or_else(|| content.split_whitespace().take(10).collect::<Vec<_>>().join(" "));
    let title = clean_text(&title, 180, "title")?;
    let content = clean_text(&content, state.cfg.max_content_chars, "content")?;
    let excerpt: String = content.chars().take(240).collect();

    let mut summary = None;
    let mut key_points = "[]".to_string();
    let mut tags = "[]".to_string();
    let mut action_items = "[]".to_string();
    let mut used_provider: Option<String> = None;

    if auto_summarize {
        if let Ok(p) = state.ai.pick_provider(requested_provider.as_deref()) {
            let ai = state.ai.summarize(&p, &title, &content).await?;
            summary = Some(clean_text(&ai.summary, 2000, "summary")?);
            key_points = serde_json::to_string(&ai.key_points.into_iter().take(6).collect::<Vec<_>>()).unwrap_or("[]".into());
            tags = serde_json::to_string(&ai.tags.into_iter().take(8).collect::<Vec<_>>()).unwrap_or("[]".into());
            action_items = serde_json::to_string(&ai.action_items.into_iter().take(5).collect::<Vec<_>>()).unwrap_or("[]".into());
            used_provider = Some(p);
        } else if requested_provider.is_some() {
            return Err(AppError::BadRequest("requested provider not configured".into()));
        }
    }

    let id = Uuid::new_v4().to_string();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO clips (id,title,url,content,excerpt,summary,key_points,tags,action_items,provider,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
    .bind(&id).bind(&title).bind(&final_url).bind(&content).bind(&excerpt)
    .bind(&summary).bind(&key_points).bind(&tags).bind(&action_items)
    .bind(&used_provider).bind(&source).bind(&now).bind(&now)
    .execute(&state.db).await?;

    let clip = sqlx::query_as::<_, Clip>("SELECT * FROM clips WHERE id = ?").bind(&id).fetch_one(&state.db).await?;
    Ok(Json(ItemResp { item: clip.into() }))
}

pub async fn summarize_clip(State(state): State<AppState>, Path(id): Path<String>, Json(input): Json<SummarizeInput>) -> AppResult<Json<ItemResp>> {
    let id = clean_text(&id, 64, "id")?;
    let clip = sqlx::query_as::<_, Clip>("SELECT * FROM clips WHERE id = ?").bind(&id).fetch_optional(&state.db).await?.ok_or(AppError::NotFound)?;
    let provider = validate_provider(&input.provider.unwrap_or_else(|| "openai".into()))?;
    let p = state.ai.pick_provider(Some(&provider))?;
    let ai = state.ai.summarize(&p, &clip.title, &clip.content).await?;
    let now = now_iso();
    sqlx::query("UPDATE clips SET summary=?, key_points=?, tags=?, action_items=?, provider=?, updated_at=? WHERE id=?")
        .bind(clean_text(&ai.summary, 2000, "summary")?)
        .bind(serde_json::to_string(&ai.key_points).unwrap_or("[]".into()))
        .bind(serde_json::to_string(&ai.tags).unwrap_or("[]".into()))
        .bind(serde_json::to_string(&ai.action_items).unwrap_or("[]".into()))
        .bind(&p)
        .bind(&now)
        .bind(&id)
        .execute(&state.db).await?;
    let clip = sqlx::query_as::<_, Clip>("SELECT * FROM clips WHERE id = ?").bind(&id).fetch_one(&state.db).await?;
    Ok(Json(ItemResp { item: clip.into() }))
}

pub async fn delete_clip(State(state): State<AppState>, Path(id): Path<String>) -> AppResult<Json<OkResp>> {
    let id = clean_text(&id, 64, "id")?;
    let res = sqlx::query("DELETE FROM clips WHERE id = ?").bind(id).execute(&state.db).await?;
    if res.rows_affected() == 0 { return Err(AppError::NotFound); }
    Ok(Json(OkResp { ok: true }))
}

pub async fn capture_clip(State(state): State<AppState>, Json(input): Json<CreateClipInput>) -> AppResult<Json<ItemResp>> {
    // Alias for browser extension/bookmarklet capture.
    create_clip(State(state), Json(input)).await
}
