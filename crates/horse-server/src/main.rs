//! HORSE server — Rust/Tokio/Axum modular monolith (spec §11, Table 15).
//! Usage: horse-server serve [--port 8000]   (DATABASE_URL must point at PostgreSQL)
use horse_server::{api, auth, telemetry};
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() {
    let _otel_provider = telemetry::init();
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) != Some("serve") {
        eprintln!("usage: horse-server serve [--port 8000]");
        std::process::exit(2);
    }
    let port: u16 = args.iter().position(|a| a == "--port")
        .and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(8000);
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required (PostgreSQL, Table 15)");
    let pool = PgPoolOptions::new().max_connections(5).connect(&url).await.expect("connect PostgreSQL");
    sqlx::migrate!("../../migrations").run(&pool).await.expect("run migrations");
    let auth_cfg = auth::load_from_env();
    let production = std::env::var("HORSE_ENV").map(|v| v == "production").unwrap_or(false);
    if let Err(e) = auth::validate_config(&auth_cfg, production) {
        eprintln!("production auth configuration invalid: {e}");
        std::process::exit(2);
    }
    if auth_cfg.principals.is_empty() && !auth_cfg.allow_header_auth {
        tracing::warn!("fail-closed: no HORSE_PRINCIPALS_JSON and HORSE_ALLOW_HEADER_AUTH != 1: all authenticated endpoints will deny (health remains public)");
    }
    if let Err(e) = api::serve(pool, auth_cfg, port).await { eprintln!("server error: {:?}", e); std::process::exit(1); }
}
