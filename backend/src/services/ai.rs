use serde::{Deserialize, Serialize};
use std::sync::Arc;

use crate::{config::Config, error::AppError};

#[derive(Clone)]
pub struct AiClient {
    http: reqwest::Client,
    cfg: Arc<Config>,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct AiSummary {
    pub summary: String,
    pub key_points: Vec<String>,
    pub tags: Vec<String>,
    pub action_items: Vec<String>,
}

impl AiClient {
    pub fn new(http: reqwest::Client, cfg: Arc<Config>) -> Self {
        Self { http, cfg }
    }

    pub fn has_openai(&self) -> bool { self.cfg.openai_api_key.is_some() }
    pub fn has_gemini(&self) -> bool { self.cfg.gemini_api_key.is_some() }

    pub fn pick_provider(&self, requested: Option<&str>) -> Result<String, AppError> {
        if let Some(p) = requested {
            let p = p.to_lowercase();
            return match p.as_str() {
                "openai" if self.has_openai() => Ok(p),
                "gemini" if self.has_gemini() => Ok(p),
                "openai" | "gemini" => Err(AppError::BadRequest(format!("provider {p} not configured"))),
                _ => Err(AppError::BadRequest("invalid provider".into())),
            };
        }
        if self.has_openai() { return Ok("openai".into()); }
        if self.has_gemini() { return Ok("gemini".into()); }
        Err(AppError::BadRequest("no AI provider configured".into()))
    }

    pub async fn summarize(&self, provider: &str, title: &str, content: &str) -> Result<AiSummary, AppError> {
        match provider {
            "openai" => self.summarize_openai(title, content).await,
            "gemini" => self.summarize_gemini(title, content).await,
            _ => Err(AppError::BadRequest("invalid provider".into())),
        }
    }

    fn prompt(title: &str, content: &str) -> String {
        format!(
            "You are a web clipping assistant. Analyze the content and return STRICT JSON with keys: summary (string, concise), key_points (array of strings, max 6), tags (array of short lowercase strings, max 8), action_items (array of strings, max 5). No markdown, no extra keys.\n\nTitle: {}\n\nContent:\n{}",
            title,
            content.chars().take(12000).collect::<String>()
        )
    }

    async fn summarize_openai(&self, title: &str, content: &str) -> Result<AiSummary, AppError> {
        let key = self.cfg.openai_api_key.as_ref().ok_or_else(|| AppError::BadRequest("OpenAI not configured".into()))?;
        #[derive(Serialize)]
        struct Req<'a> { model: &'a str, temperature: f32, messages: Vec<Msg<'a>>, response_format: RF<'a> }
        #[derive(Serialize)] struct Msg<'a> { role: &'a str, content: &'a str }
        #[derive(Serialize)] struct RF<'a> { #[serde(rename = "type")] t: &'a str }
        #[derive(Deserialize)] struct Resp { choices: Vec<Choice> }
        #[derive(Deserialize)] struct Choice { message: MsgOut }
        #[derive(Deserialize)] struct MsgOut { content: String }

        let prompt = Self::prompt(title, content);
        let body = Req {
            model: &self.cfg.openai_model,
            temperature: 0.2,
            messages: vec![Msg { role: "system", content: "Return only valid JSON." }, Msg { role: "user", content: &prompt }],
            response_format: RF { t: "json_object" },
        };
        let resp = self.http.post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(key)
            .json(&body)
            .send().await?;
        if !resp.status().is_success() {
            let t = resp.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!("openai error: {}", t.chars().take(300).collect::<String>())));
        }
        let data: Resp = resp.json().await?;
        let content = data.choices.first().map(|c| c.message.content.clone()).unwrap_or_default();
        parse_ai_json(&content)
    }

    async fn summarize_gemini(&self, title: &str, content: &str) -> Result<AiSummary, AppError> {
        let key = self.cfg.gemini_api_key.as_ref().ok_or_else(|| AppError::BadRequest("Gemini not configured".into()))?;
        #[derive(Serialize)]
        struct Req<'a> { contents: Vec<Content<'a>>, #[serde(rename = "generationConfig")] generation_config: GenCfg<'a> }
        #[derive(Serialize)] struct Content<'a> { parts: Vec<Part<'a>> }
        #[derive(Serialize)] struct Part<'a> { text: &'a str }
        #[derive(Serialize)] struct GenCfg<'a> { temperature: f32, #[serde(rename = "responseMimeType")] response_mime_type: &'a str }
        #[derive(Deserialize)] struct Resp { candidates: Option<Vec<Cand>> }
        #[derive(Deserialize)] struct Cand { content: CandContent }
        #[derive(Deserialize)] struct CandContent { parts: Vec<CandPart> }
        #[derive(Deserialize)] struct CandPart { text: Option<String> }

        let prompt = Self::prompt(title, content);
        let url = format!("https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}", self.cfg.gemini_model, key);
        let body = Req {
            contents: vec![Content { parts: vec![Part { text: &prompt }] }],
            generation_config: GenCfg { temperature: 0.2, response_mime_type: "application/json" },
        };
        let resp = self.http.post(url).json(&body).send().await?;
        if !resp.status().is_success() {
            let t = resp.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!("gemini error: {}", t.chars().take(300).collect::<String>())));
        }
        let data: Resp = resp.json().await?;
        let text = data.candidates.unwrap_or_default().into_iter()
            .flat_map(|c| c.content.parts.into_iter())
            .filter_map(|p| p.text)
            .collect::<Vec<_>>().join("\n");
        parse_ai_json(&text)
    }
}

fn parse_ai_json(raw: &str) -> Result<AiSummary, AppError> {
    let trimmed = raw.trim();
    let candidate = if trimmed.starts_with('{') {
        trimmed.to_string()
    } else if let (Some(s), Some(e)) = (trimmed.find('{'), trimmed.rfind('}')) {
        trimmed[s..=e].to_string()
    } else {
        trimmed.to_string()
    };
    let mut v: serde_json::Value = serde_json::from_str(&candidate)
        .map_err(|_| AppError::Upstream("AI returned invalid JSON".into()))?;
    if !v.is_object() {
        return Err(AppError::Upstream("AI returned unexpected format".into()));
    }
    let summary = v.get("summary").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
    let key_points = read_str_array(v.get_mut("key_points"), 6);
    let tags = read_str_array(v.get_mut("tags"), 8).into_iter().map(|t| t.to_lowercase()).collect();
    let action_items = read_str_array(v.get_mut("action_items"), 5);
    Ok(AiSummary { summary, key_points, tags, action_items })
}

fn read_str_array(v: Option<&mut serde_json::Value>, max: usize) -> Vec<String> {
    let Some(arr) = v.and_then(|x| x.as_array_mut()) else { return vec![]; };
    arr.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).take(max).collect()
}
