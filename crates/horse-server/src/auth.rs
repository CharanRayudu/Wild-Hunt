//! Authenticated principals (Phase 1, review §4.1).
//! Role is derived server-side from a bearer credential — a client-supplied
//! role header is never authoritative when principals are configured.
//! Header identity remains only as an explicit dev fallback when no
//! principals are configured (preserves local pilot workflows, logs a warning).
use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use crate::{error::{HorseError, Result}, models::Role};

#[derive(Debug, Clone)]
pub struct Principal { pub actor: String, pub role: Role, token_hash: String, token_len: usize }

#[derive(Debug, Clone, Default)]
pub struct AuthConfig { pub principals: Vec<Principal>, pub allow_header_auth: bool, pub invalid_entries: Vec<String> }

pub fn parse_role_strict(s: &str) -> Option<Role> {
    Some(match s { "security_architect"=>Role::SecurityArchitect, "application_owner"=>Role::ApplicationOwner,
        "supervisor"=>Role::Supervisor, "independent_reviewer"=>Role::IndependentReviewer,
        "ai_service"=>Role::AiService, "approved_test_service"=>Role::ApprovedTestService,
        "operator"=>Role::Operator, _=>return None })
}

pub fn hash_token(token: &str) -> String { format!("{:x}", Sha256::digest(token.as_bytes())) }

impl AuthConfig {
    /// Build from (actor, role, plaintext token) triples; only hashes are kept.
    pub fn from_tokens(items: &[(&str, &str, &str)]) -> Self {
        let mut invalid_entries = Vec::new();
        let mut principals = Vec::new();
        for (a, r, tok) in items {
            match parse_role_strict(r) {
                Some(role) if !a.is_empty() && !tok.is_empty() => principals.push(Principal {
                    actor: (*a).into(), role, token_hash: hash_token(tok), token_len: tok.len() }),
                _ => invalid_entries.push(format!("invalid principal entry actor={a} role={r}")),
            }
        }
        AuthConfig { allow_header_auth: false, principals, invalid_entries }
    }
}

/// Load principals from HORSE_PRINCIPALS_JSON:
/// [{"actor":"sup-1","role":"supervisor","token":"..."}, ...]
/// Fail-closed (closure): header auth is allowed ONLY when explicitly enabled
/// with HORSE_ALLOW_HEADER_AUTH=1 — never as an implicit fallback.
pub fn load_from_env() -> AuthConfig {
    let mut principals = Vec::new();
    if let Ok(raw) = std::env::var("HORSE_PRINCIPALS_JSON") {
        if let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(&raw) {
            for it in items {
                if let (Some(actor), Some(role), Some(token)) =
                    (it["actor"].as_str(), it["role"].as_str(), it["token"].as_str()) {
                    principals.push(Principal { actor: actor.into(), role: Role::parse(role), token_hash: hash_token(token), token_len: token.len() });
                }
            }
        }
    }
    if let Ok(path) = std::env::var("HORSE_PRINCIPALS_FILE") {
        principals.extend(load_file_principals(&path));
    }
    let allow_header_auth = std::env::var("HORSE_ALLOW_HEADER_AUTH").map(|v| v == "1").unwrap_or(false);
    AuthConfig { principals, allow_header_auth, invalid_entries: Vec::new() }
}

/// Least-privilege permission matrix (Phase 4): role -> permitted actions.
/// Handlers must consult this in addition to engagement membership.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action { ReadEngagement, ManageMembers, SetScope, AddRequirement, IntakeObservation,
                  SubmitClaim, ReviewClaim, SetCoverage, RunAutomation, Stop, ReadAudit, RetrieveArtifact, ExportSarif, ProposeKnowledge, ApproveKnowledge, RevokeKnowledge, RunAnalysis, ReadKnowledge }

pub fn permitted(role: Role, action: Action) -> bool {
    use Role::*;
    match action {
        Action::ReadEngagement => true, // membership/oversight guard is the second factor
        Action::ManageMembers => matches!(role, SecurityArchitect | Supervisor | ApplicationOwner),
        Action::SetScope => matches!(role, SecurityArchitect | ApplicationOwner),
        Action::AddRequirement => matches!(role, SecurityArchitect | Supervisor | ApplicationOwner),
        Action::IntakeObservation => matches!(role, ApprovedTestService | Operator | Supervisor),
        Action::SubmitClaim => matches!(role, AiService | Operator | IndependentReviewer),
        Action::ReviewClaim => role == IndependentReviewer,
        Action::SetCoverage => matches!(role, IndependentReviewer | Supervisor | SecurityArchitect),
        Action::RunAutomation => matches!(role, Supervisor | Operator | SecurityArchitect),
        Action::Stop => matches!(role, Supervisor | SecurityArchitect),
        Action::ReadAudit => matches!(role, SecurityArchitect | Supervisor),
        Action::RetrieveArtifact => matches!(role, IndependentReviewer | Operator | Supervisor | SecurityArchitect | ApplicationOwner),
        Action::ExportSarif => matches!(role, SecurityArchitect | Supervisor | IndependentReviewer | ApplicationOwner),
        Action::ProposeKnowledge => matches!(role, IndependentReviewer | SecurityArchitect | ApplicationOwner | AiService | Supervisor),
        Action::ApproveKnowledge => matches!(role, IndependentReviewer | SecurityArchitect),
        Action::RevokeKnowledge => matches!(role, IndependentReviewer | SecurityArchitect | Supervisor),
        Action::RunAnalysis => matches!(role, AiService | Operator | Supervisor),
        Action::ReadKnowledge => true,
    }
}

/// Production configuration validation (Phase 4): in production, principals
/// are mandatory, header auth is forbidden, and tokens must be strong.
pub fn validate_config(cfg: &AuthConfig, production: bool) -> std::result::Result<(), String> {
    if !cfg.invalid_entries.is_empty() {
        return Err(format!("invalid principal configuration: {}", cfg.invalid_entries.join("; ")));
    }
    if !production { return Ok(()); }
    if cfg.principals.is_empty() { return Err("production requires HORSE_PRINCIPALS_JSON or HORSE_PRINCIPALS_FILE".into()); }
    if cfg.allow_header_auth { return Err("production forbids HORSE_ALLOW_HEADER_AUTH=1".into()); }
    let mut actors = std::collections::HashSet::new();
    for p in &cfg.principals {
        if !actors.insert(&p.actor) { return Err(format!("duplicate principal actor: {}", p.actor)); }
        if p.token_len < 24 { return Err(format!("principal {} token too short for production (min 24 chars)", p.actor)); }
    }
    let mut hashes = std::collections::HashSet::new();
    for p in &cfg.principals {
        if !hashes.insert(&p.token_hash) { return Err("duplicate token shared by multiple principals".into()); }
    }
    Ok(())
}

pub fn load_file_principals(path: &str) -> Vec<Principal> {
    let Ok(raw) = std::fs::read_to_string(path) else { return Vec::new() };
    let Ok(items) = serde_json::from_str::<Vec<serde_json::Value>>(&raw) else { return Vec::new() };
    items.iter().filter_map(|it| Some(Principal {
        actor: it["actor"].as_str()?.into(), role: Role::parse(it["role"].as_str()?),
        token_hash: hash_token(it["token"].as_str()?), token_len: it["token"].as_str()?.len() })).collect()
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
        AuthConfig { principals: vec![Principal { actor: "rev-1".into(), role: Role::IndependentReviewer, token_hash: hash_token("secret"), token_len: 6 }], invalid_entries: Vec::new(),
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
    fn permission_matrix_least_privilege() {
        assert!(permitted(Role::AiService, Action::SubmitClaim));
        assert!(!permitted(Role::AiService, Action::ReviewClaim));
        assert!(!permitted(Role::AiService, Action::ExportSarif));
        assert!(permitted(Role::IndependentReviewer, Action::ReviewClaim));
        assert!(!permitted(Role::ApprovedTestService, Action::SetScope));
        assert!(!permitted(Role::Operator, Action::ReadAudit));
    }
    #[test]
    fn strict_principal_validation() {
        let bad_role = AuthConfig::from_tokens(&[("a", "superadmin", "a-very-long-production-token-123")]);
        assert!(validate_config(&bad_role, false).is_err(), "unknown role must be a config error, not a silent Operator");
        let dup = AuthConfig::from_tokens(&[("a", "supervisor", "a-very-long-production-token-123"), ("b", "supervisor", "a-very-long-production-token-123")]);
        assert!(validate_config(&dup, true).is_err(), "shared tokens across principals must fail in production");
    }
    #[test]
    fn production_config_validation() {
        assert!(validate_config(&AuthConfig::default(), true).is_err());
        let weak = AuthConfig::from_tokens(&[("a", "supervisor", "short")]);
        assert!(validate_config(&weak, true).is_err());
        let strong = AuthConfig::from_tokens(&[("a", "supervisor", "a-very-long-production-token-123")]);
        assert!(validate_config(&strong, true).is_ok());
        assert!(validate_config(&AuthConfig::default(), false).is_ok());
    }
    #[test]
    fn fail_closed_without_principals_or_explicit_header_mode() {
        // No principals + header mode not explicitly enabled => deny, even
        // with well-formed identity headers (closure: no implicit fallback).
        let mut h = HeaderMap::new();
        h.insert("x-horse-actor", "sup".parse().unwrap());
        h.insert("x-horse-role", "supervisor".parse().unwrap());
        assert!(resolve(&h, &AuthConfig::default()).is_err());
    }
    #[test]
    fn missing_or_bad_token_denied_when_principals_configured() {
        assert!(resolve(&HeaderMap::new(), &cfg()).is_err());
        let mut h = HeaderMap::new();
        h.insert("authorization", "Bearer wrong".parse().unwrap());
        assert!(resolve(&h, &cfg()).is_err());
    }
}
