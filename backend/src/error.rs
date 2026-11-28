use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("bad request: {0}")]
    BadRequest(String),
    #[error("unauthorized")]
    Unauthorized,
    #[error("not found")]
    NotFound,
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("too many requests")]
    RateLimited,
    #[error("upstream error: {0}")]
    Upstream(String),
    #[error(transparent)]
    Sqlx(#[from] sqlx::Error),
    #[error(transparent)]
    Reqwest(#[from] reqwest::Error),
    #[error(transparent)]
    Url(#[from] url::ParseError),
    #[error(transparent)]
    Anyhow(String),
}

#[derive(Serialize)]
struct ErrBody { error: String }

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, msg) = match &self {
            // Avoid leaking internal details to clients; log server-side in real deployments.
            AppError::BadRequest(_) => (StatusCode::BAD_REQUEST, "bad request".into()),
            AppError::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized".into()),
            AppError::NotFound => (StatusCode::NOT_FOUND, "not found".into()),
            AppError::Forbidden(_) => (StatusCode::FORBIDDEN, "forbidden".into()),
            AppError::RateLimited => (StatusCode::TOO_MANY_REQUESTS, "too many requests".into()),
            AppError::Upstream(_) => (StatusCode::BAD_GATEWAY, "upstream error".into()),
            AppError::Sqlx(_) => (StatusCode::INTERNAL_SERVER_ERROR, "internal error".into()),
            AppError::Reqwest(_) => (StatusCode::BAD_GATEWAY, "upstream error".into()),
            AppError::Url(_) => (StatusCode::BAD_REQUEST, "invalid url".into()),
            AppError::Anyhow(_) => (StatusCode::INTERNAL_SERVER_ERROR, "internal error".into()),
        };
        (status, Json(ErrBody { error: msg })).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;
