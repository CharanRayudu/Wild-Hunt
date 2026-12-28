//! LLM provider configuration (experimental, not the deployed default).
//!
//! WHERE TO CONFIGURE (the only supported places):
//! - Server environment / secret store: HORSE_LLM_PROVIDER,
//!   HORSE_LLM_BASE_URL, HORSE_LLM_API_KEY (or OPENAI_API_KEY /
//!   ANTHROPIC_API_KEY / OLLAMA_HOST). Never in the repo, never in the
//!   browser, never returned by any API.
//! - The WebUI only *selects* among server-detected providers/models.
//!
//! The deployed default remains the deterministic offline classifier.
//! Anything LLM-backed is labeled experimental until measured on the
//! evaluation fixtures (experimental != demonstrated capability).
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ProviderView {
    pub name: String,
    pub kind: String,
    pub base_url: String,
    pub api_key_configured: bool,
    pub models: Vec<String>,
    pub discovery: String, // live | fallback | unavailable
}

pub fn parse_openai_models(v: &serde_json::Value) -> Vec<String> {
    v["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str().map(str::to_string)).collect()).unwrap_or_default()
}
pub fn parse_ollama_models(v: &serde_json::Value) -> Vec<String> {
    v["models"].as_array().map(|a| a.iter().filter_map(|m| m["name"].as_str().map(str::to_string)).collect()).unwrap_or_default()
}

/// Candidate providers from server-side signals only (env/keys present).
pub fn detect_candidates(openai_key: bool, anthropic_key: bool, custom_url: Option<&str>, ollama_url: Option<&str>) -> Vec<ProviderView> {
    let mut out = vec![ProviderView { name: "deterministic-offline".into(), kind: "builtin".into(),
        base_url: "".into(), api_key_configured: false, models: vec!["marker-heuristic-0.1".into()], discovery: "builtin".into() }];
    if openai_key {
        out.push(ProviderView { name: "openai".into(), kind: "openai".into(), base_url: "https://api.openai.com/v1".into(),
            api_key_configured: true, models: vec![], discovery: "pending".into() });
    }
    if anthropic_key {
        out.push(ProviderView { name: "anthropic".into(), kind: "anthropic".into(), base_url: "https://api.anthropic.com/v1".into(),
            api_key_configured: true, models: vec![], discovery: "pending".into() });
    }
    if let Some(u) = custom_url {
        out.push(ProviderView { name: "openai-compatible".into(), kind: "openai".into(), base_url: u.into(),
            api_key_configured: true, models: vec![], discovery: "pending".into() });
    }
    if let Some(u) = ollama_url {
        out.push(ProviderView { name: "ollama".into(), kind: "ollama".into(), base_url: u.into(),
            api_key_configured: false, models: vec![], discovery: "pending".into() });
    }
    out
}

fn env_key(names: &[&str]) -> Option<String> {
    names.iter().find_map(|n| std::env::var(n).ok()).filter(|v| !v.is_empty())
}

/// Detect providers from the server environment and try live model
/// discovery (short timeout; failures fall back to HORSE_LLM_MODELS).
pub async fn providers() -> Vec<ProviderView> {
    let generic_key = env_key(&["HORSE_LLM_API_KEY"]);
    let openai = generic_key.is_some() && std::env::var("HORSE_LLM_PROVIDER").map(|p| p == "openai").unwrap_or(false)
        || env_key(&["OPENAI_API_KEY"]).is_some();
    let anthropic = generic_key.is_some() && std::env::var("HORSE_LLM_PROVIDER").map(|p| p == "anthropic").unwrap_or(false)
        || env_key(&["ANTHROPIC_API_KEY"]).is_some();
    let custom = std::env::var("HORSE_LLM_BASE_URL").ok().filter(|v| !v.is_empty());
    let ollama = std::env::var("OLLAMA_HOST").ok()
        .or_else(|| std::env::var("HORSE_LLM_PROVIDER").ok().filter(|p| p == "ollama").map(|_| "http://127.0.0.1:11434".to_string()));
    let fallback: Vec<String> = std::env::var("HORSE_LLM_MODELS").unwrap_or_default()
        .split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let mut candidates = detect_candidates(openai, anthropic, custom.as_deref(), ollama.as_deref());
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(2)).build()
        .unwrap_or_else(|_| reqwest::Client::new());
    for c in candidates.iter_mut().filter(|c| c.discovery == "pending") {
        let key = match c.kind.as_str() {
            "anthropic" => env_key(&["ANTHROPIC_API_KEY", "HORSE_LLM_API_KEY"]),
            _ => env_key(&["OPENAI_API_KEY", "HORSE_LLM_API_KEY", "ANTHROPIC_API_KEY"]),
        };
        let mut req = if c.kind == "ollama" {
            client.get(format!("{}/api/tags", c.base_url))
        } else {
            client.get(format!("{}/models", c.base_url))
        };
        if c.kind == "anthropic" {
            if let Some(k) = &key { req = req.header("x-api-key", k).header("anthropic-version", "2023-06-01"); }
        } else if let Some(k) = &key {
            req = req.bearer_auth(k);
        }
        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(v) = resp.json::<serde_json::Value>().await {
                    c.models = if c.kind == "ollama" { parse_ollama_models(&v) } else { parse_openai_models(&v) };
                    c.discovery = "live".into();
                }
            }
            _ => {
                c.models = fallback.clone();
                c.discovery = if fallback.is_empty() { "unavailable".into() } else { "fallback".into() };
            }
        }
    }
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parsing_and_candidates() {
        assert_eq!(parse_openai_models(&serde_json::json!({"data":[{"id":"gpt-x"},{"id":"gpt-y"}]})), vec!["gpt-x", "gpt-y"]);
        assert_eq!(parse_ollama_models(&serde_json::json!({"models":[{"name":"llama3"}]})), vec!["llama3"]);
        let cs = detect_candidates(true, false, Some("http://local:1234/v1"), None);
        assert_eq!(cs[0].name, "deterministic-offline", "deterministic is always the first/default option");
        assert!(cs.iter().any(|c| c.name == "openai") && cs.iter().any(|c| c.name == "openai-compatible"));
        // Views serialize without any key material.
        assert!(!serde_json::to_string(&cs).unwrap().contains("api_key\""));
    }
}
