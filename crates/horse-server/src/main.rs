//! HORSE server — Rust/Tokio/Axum modular monolith (spec §11, Table 15).
//! Usage: horse-server serve [--port 8000]   (DATABASE_URL must point at PostgreSQL)
use horse_server::{api, auth, telemetry};
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() {
    let _otel_provider = telemetry::init();
    { let _span = tracing::info_span!("horse_startup", service = "horse-server").entered(); tracing::info!("startup"); }
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("verify-vault") {
        // Recovery verification (Phase 4.1 P0): every observation in the
        // DATABASE_URL database must have vault bytes matching its digest.
        let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required for verify-vault");
        let pool = PgPoolOptions::new().max_connections(2).connect(&url).await.expect("connect PostgreSQL");
        let filter: Option<uuid::Uuid> = args.get(2).and_then(|s| s.parse().ok());
        let rows: Vec<(uuid::Uuid, uuid::Uuid, String)> = sqlx::query_as("SELECT id, engagement_id, digest FROM observations WHERE ($1::uuid IS NULL OR engagement_id = $1) ORDER BY created_at")
            .bind(filter).fetch_all(&pool).await.expect("read observations");
        let mut failed: Vec<String> = Vec::new();
        for (oid, eid, digest) in &rows {
            if horse_server::vault::retrieve(*eid, digest).await.is_err() { failed.push(oid.to_string()); }
        }
        // Extend recovery verification to review snapshots in the database.
        let snaps: Vec<(serde_json::Value,)> = sqlx::query_as("SELECT evidence_snapshot FROM reviews WHERE evidence_snapshot IS NOT NULL")
            .fetch_all(&pool).await.expect("read snapshots");
        let mut snap_invalid = 0;
        for (snap,) in &snaps {
            let mut body = snap.clone();
            let stored = body["snapshot_hash"].as_str().unwrap_or("").to_string();
            if let Some(o) = body.as_object_mut() { o.remove("snapshot_hash"); }
            if horse_server::services::digest_hex(serde_json::to_string(&body).unwrap_or_default().as_bytes()) != stored { snap_invalid += 1; }
        }
        println!("{}", serde_json::json!({"total": rows.len(), "verified": rows.len() - failed.len(), "failed": failed,
            "snapshots_checked": snaps.len(), "snapshots_invalid": snap_invalid}));
        std::process::exit(if failed.is_empty() { 0 } else { 1 });
    }
    if args.get(1).map(String::as_str) == Some("mark-unavailable") {
        // Preserve legacy unavailable-evidence records with an accurate
        // disposition (separate record; observations stay immutable).
        let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required for mark-unavailable");
        let pool = PgPoolOptions::new().max_connections(2).connect(&url).await.expect("connect PostgreSQL");
        let rows: Vec<(uuid::Uuid, uuid::Uuid, String)> = sqlx::query_as("SELECT id, engagement_id, digest FROM observations")
            .fetch_all(&pool).await.expect("read observations");
        let mut marked = 0;
        for (oid, eid, digest) in &rows {
            if horse_server::vault::retrieve(*eid, digest).await.is_err() {
                sqlx::query("INSERT INTO evidence_dispositions(observation_id,disposition,reason,marked_by) VALUES ($1,'unavailable_legacy','vault bytes unavailable at verification','verify-vault') ON CONFLICT (observation_id) DO NOTHING")
                    .bind(oid).execute(&pool).await.expect("insert disposition");
                marked += 1;
            }
        }
        println!("{}", serde_json::json!({"marked_unavailable_legacy": marked}));
        return;
    }
    if args.get(1).map(String::as_str) == Some("consistency-check") {
        // Canonical-state verification: exit 1 when derived history disagrees.
        let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required for consistency-check");
        let pool = PgPoolOptions::new().max_connections(2).connect(&url).await.expect("connect PostgreSQL");
        let eng: Option<uuid::Uuid> = args.get(2).and_then(|s| s.parse().ok());
        let report = horse_server::consistency::check(&pool, eng).await.expect("consistency check");
        println!("{}", report);
        std::process::exit(if report["consistent"].as_bool().unwrap_or(false) { 0 } else { 1 });
    }
    if args.get(1).map(String::as_str) != Some("serve") {
        eprintln!("usage: horse-server serve [--port 8000] | verify-vault | consistency-check | mark-unavailable");
        std::process::exit(2);
    }
    let port: u16 = args.iter().position(|a| a == "--port")
        .and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(8000);
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL required (PostgreSQL, Table 15)");
    let pool = PgPoolOptions::new().max_connections(5).connect(&url).await.expect("connect PostgreSQL");
    sqlx::migrate!("../../migrations").run(&pool).await.expect("run migrations");
    let auth_cfg = auth::load_from_env();
    let production = std::env::var("HORSE_ENV").map(|v| v == "production").unwrap_or(false);
    // Deployment profiles (Phase 5A residual): pilot also requires principals;
    // only development may run with the explicit header-auth fallback.
    if std::env::var("HORSE_ENV").map(|v| v == "pilot").unwrap_or(false) && auth_cfg.principals.is_empty() {
        eprintln!("pilot profile requires HORSE_PRINCIPALS_JSON or HORSE_PRINCIPALS_FILE");
        std::process::exit(2);
    }
    if let Err(e) = auth::validate_config(&auth_cfg, production) {
        eprintln!("production auth configuration invalid: {e}");
        std::process::exit(2);
    }
    // Storage startup validation (Phase 4.1 P0): production must name its
    // backend explicitly and the backend must be reachable/writable.
    if production {
        match horse_server::vault::startup_check(true).await {
            Ok(msg) => tracing::info!("storage: {msg}"),
            Err(e) => { eprintln!("production storage invalid: {e:?}"); std::process::exit(2); }
        }
    }
    if auth_cfg.principals.is_empty() && !auth_cfg.allow_header_auth {
        tracing::warn!("fail-closed: no HORSE_PRINCIPALS_JSON and HORSE_ALLOW_HEADER_AUTH != 1: all authenticated endpoints will deny (health remains public)");
    }
    if let Err(e) = api::serve(pool, auth_cfg, port).await { eprintln!("server error: {:?}", e); std::process::exit(1); }
}
