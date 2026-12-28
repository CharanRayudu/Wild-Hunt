//! Authenticated principals (Phase 1, review §4.1).
//! Role is derived server-side from a bearer credential — a client-supplied
//! role header is never authoritative when principals are configured.
//! Header identity remains only as an explicit dev fallback when no
//! principals are configured (preserves local pilot workflows, logs a warning).
use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use crate::{error::{HorseError, Result}, models::Role};

#[derive(Debug, Clone)]
pub struct Principal { pub actor: String, pub role: Role, token_hash: String }

#[derive(Debug, Clone, Default)]
pub struct AuthConfig { pub principals: Vec<Principal>, pub allow_header_auth: bool }

pub fn hash_token(token: &str) -> String { format!("{:x}", Sha256::digest(token.as_bytes())) }

/// Load principals from HORSE_PRINCIPALS_JSON:
/// [{"actor":"sup-1","role":"supervisor","token":"..."}, ...]
pub fn load_from_env() -> AuthConfig {
    let mut principals = Vec::new();
    if let Ok(raw) = std::env::var("HORSE_PRINCIPALS_JSON") {
        if let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(&raw) {
            for it in items {
                if let (Some(actor), Some(role), Some(token)) =
                    (it["actor"].as_str(), it["role"].as_str(), it["token"].as_str()) {
                    principals.push(Principal { actor: actor.into(), role: Role::parse(role), token_hash: hash_token(token) });
                }
            }
        }
    }
    let allow_header_auth = std::env::var("HORSE_ALLOW_HEADER_AUTH").map(|v| v == "1").unwrap_or(principals.is_empty());
    AuthConfig { principals, allow_header_auth }
}

/// Resolve the authenticated principal. Bearer token wins; any X-HORSE-Role
/// header sent alongside a token is ignored (spoofing it changes nothing).
pub fn resolve(headers: &HeaderMap, cfg: &AuthConfig) -> Result<(String, Role)> {
    if let Some(tok) = headers.get("authorization").and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer ")) {
        let h = hash_token(tok);
        if let Some(p) = cfg.principals.iter().find(|p| p.token_hash == h) {
            return Ok((p.actor.clone(), p.role));
        }
        return Err(HorseError::Denied("invalid bearer token".into()));
    }
    if !cfg.principals.is_empty() {
        return Err(HorseError::Denied("bearer token required".into()));
    }
    if cfg.allow_header_auth {
        let actor = headers.get("x-horse-actor").and_then(|v| v.to_str().ok()).unwrap_or("anon").to_string();
        let role = headers.get("x-horse-role").and_then(|v| v.to_str().ok()).unwrap_or("operator");
        return Ok((actor, Role::parse(role)));
    }
    Err(HorseError::Denied("authentication required".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn cfg() -> AuthConfig {
        AuthConfig { principals: vec![Principal { actor: "rev-1".into(), role: Role::IndependentReviewer, token_hash: hash_token("secret") }],
                     allow_header_auth: false }
    }
    #[test]
    fn token_role_cannot_be_spoofed_by_header() {
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer secret".parse().unwrap());
        h.insert("x-horse-role", "ai_service".parse().unwrap()); // spoof attempt
        let (actor, role) = resolve(&h, &cfg()).unwrap();
        assert_eq!(actor, "rev-1");
        assert_eq!(role, Role::IndependentReviewer);
    }
    #[test]
    fn missing_or_bad_token_denied_when_principals_configured() {
        assert!(resolve(&HeaderMap::new(), &cfg()).is_err());
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer wrong".parse().unwrap());
        assert!(resolve(&h, &cfg()).is_err());
    }
}
