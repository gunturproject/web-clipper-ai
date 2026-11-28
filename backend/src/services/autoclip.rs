use std::time::Duration;
use chrono::{DateTime, Utc};

use crate::{
    AppState,
    models::now_iso,
    services::fetcher::fetch_page,
    security::validate::clean_text,
};

pub fn spawn_autoclip_worker(state: AppState) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(state.cfg.auto_clip_interval_secs));
        loop {
            ticker.tick().await;
            if let Err(e) = run_once(&state).await {
                tracing::warn!("autoclip worker error: {}", e);
            }
        }
    });
}

async fn run_once(state: &AppState) -> Result<(), String> {
    let rules = sqlx::query_as::<_, crate::models::AutoRule>("SELECT * FROM auto_rules WHERE enabled = 1 ORDER BY created_at DESC LIMIT 50")
        .fetch_all(&state.db).await.map_err(|e| e.to_string())?;

    for rule in rules {
        if !due(&rule) { continue; }
        let status = match process_rule(state, &rule).await {
            Ok(msg) => msg,
            Err(e) => format!("error: {}", e.chars().take(180).collect::<String>()),
        };
        let _ = sqlx::query("UPDATE auto_rules SET last_run_at = ?, last_status = ? WHERE id = ?")
            .bind(now_iso()).bind(status).bind(&rule.id).execute(&state.db).await;
    }
    Ok(())
}

fn due(rule: &crate::models::AutoRule) -> bool {
    let Some(last) = rule.last_run_at.as_ref() else { return true; };
    let Ok(dt) = DateTime::parse_from_rfc3339(last) else { return true; };
    let last = dt.with_timezone(&Utc);
    let mins = rule.interval_minutes.max(5) as i64;
    Utc::now().signed_duration_since(last).num_minutes() >= mins
}

async fn process_rule(state: &AppState, rule: &crate::models::AutoRule) -> Result<String, String> {
    let page = fetch_page(&state.http, &rule.url, state.cfg.max_content_chars).await.map_err(|e| e.to_string())?;
    let keywords: Vec<String> = serde_json::from_str(&rule.keywords).unwrap_or_default();
    if !keywords.is_empty() {
        let hay = format!("{} {}", page.title.clone().unwrap_or_default(), page.text).to_lowercase();
        if !keywords.iter().any(|k| hay.contains(&k.to_lowercase())) {
            return Ok("skipped: no keyword match".into());
        }
    }

    let title = clean_text(page.title.as_deref().unwrap_or(&rule.name), 180, "title").map_err(|e| e.to_string())?;
    let content = page.text;
    let excerpt: String = content.chars().take(240).collect();

    let provider = rule.provider.clone();
    let ai = state.ai.summarize(&provider, &title, &content).await.ok();

    let id = uuid::Uuid::new_v4().to_string();
    let now = now_iso();
    let (summary, key_points, tags, action_items, used_provider) = if let Some(s) = ai {
        (Some(s.summary), serde_json::to_string(&s.key_points).unwrap_or("[]".into()), serde_json::to_string(&s.tags).unwrap_or("[]".into()), serde_json::to_string(&s.action_items).unwrap_or("[]".into()), Some(provider))
    } else {
        (None, "[]".into(), "[]".into(), "[]".into(), None)
    };

    sqlx::query(
        "INSERT INTO clips (id,title,url,content,excerpt,summary,key_points,tags,action_items,provider,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
    .bind(&id).bind(&title).bind(&page.url).bind(&content).bind(&excerpt)
    .bind(&summary).bind(&key_points).bind(&tags).bind(&action_items)
    .bind(&used_provider).bind("auto").bind(&now).bind(&now)
    .execute(&state.db).await.map_err(|e| e.to_string())?;

    Ok("ok: clipped".into())
}
