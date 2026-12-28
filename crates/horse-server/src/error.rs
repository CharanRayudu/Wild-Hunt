//! Error taxonomy (§14): denied / invalid / conflict / unavailable / accepted
//! are explicitly differentiated — never collapsed into a generic failure.
use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde_json::json;

#[derive(Debug)]
pub enum HorseError {
    Denied(String),          // 403 — authorization denied by policy authority
    Invalid(String),         // 422 — schema/validation failure
    Conflict(String),        // 409 — state-transition / version conflict
    NotFound(String),        // 404 — unknown or cross-engagement reference
    Unavailable(String),     // 503 — dependency unavailable (fail closed)
}

impl IntoResponse for HorseError {
    fn into_response(self) -> Response {
        let (code, kind, msg) = match self {
            Self::Denied(m) => (StatusCode::FORBIDDEN, "denied", m),
            Self::Invalid(m) => (StatusCode::UNPROCESSABLE_ENTITY, "invalid", m),
            Self::Conflict(m) => (StatusCode::CONFLICT, "conflict", m),
            Self::NotFound(m) => (StatusCode::NOT_FOUND, "not_found", m),
            Self::Unavailable(m) => (StatusCode::SERVICE_UNAVAILABLE, "unavailable", m),
        };
        (code, Json(json!({"error": kind, "detail": msg}))).into_response()
    }
}
pub type Result<T> = std::result::Result<T, HorseError>;
