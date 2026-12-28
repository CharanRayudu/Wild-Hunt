//! Integration tests for Phases 1-3. Requires DATABASE_URL_TEST pointing at a
//! disposable PostgreSQL; skips (passes) when unset so `cargo test` stays green
//! on machines without a database.
use horse_server::{models::Role, policy, services};
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

#[tokio::test]
async fn phases_1_to_3_integration() {
    let Ok(url) = std::env::var("DATABASE_URL_TEST") else {
        eprintln!("DATABASE_URL_TEST not set: skipping DB integration test");
        return;
    };
    std::env::set_var("HORSE_VAULT_DIR", std::env::temp_dir().join(format!("horse-vault-test-{}", Uuid::new_v4())));
    let pool = PgPoolOptions::new().max_connections(3).connect(&url).await.expect("connect test db");
    sqlx::migrate!("../../migrations").run(&pool).await.expect("migrations");

    // Phase 1: engagement + member + versioned scope revisions increase.
    let eng = policy::create_engagement(&pool, "sup-1", Role::Supervisor, "fixture-it").await.unwrap();
    let eid: Uuid = eng["id"].as_str().unwrap().parse().unwrap();
    policy::add_member(&pool, "sup-1", Role::Supervisor, eid, "owner-1", "application_owner").await.unwrap();
    let s1 = policy::set_scope(&pool, "owner-1", Role::ApplicationOwner, eid, "fixture-it", "included", None).await.unwrap();
    let s2 = policy::set_scope(&pool, "owner-1", Role::ApplicationOwner, eid, "prod", "excluded", None).await.unwrap();
    assert!(s2["policy_revision"].as_i64().unwrap() > s1["policy_revision"].as_i64().unwrap(), "scope revision must increase");
    assert!(policy::check_access(&pool, eid, "owner-1", Role::ApplicationOwner).await.unwrap());
    assert!(!policy::check_access(&pool, eid, "stranger", Role::Operator).await.unwrap());

    // Requirement + Phase 2: vault persists bytes, retrieval verifies integrity.
    let rid = Uuid::new_v4();
    sqlx::query("INSERT INTO requirements(id,engagement_id,req_code) VALUES ($1,$2,'ASVS-IT')")
        .bind(rid).bind(eid).execute(&pool).await.unwrap();
    let obs = services::intake_observation(&pool, "suite", Role::ApprovedTestService, eid, "fixture-it",
        b"500 Internal Error: stack trace", Some("v1"), Some("it-1"), Some("stack trace")).await.unwrap();
    let oid: Uuid = obs["id"].as_str().unwrap().parse().unwrap();
    let bytes = services::get_artifact(&pool, eid, oid).await.unwrap();
    assert_eq!(bytes, b"500 Internal Error: stack trace");

    // Immutable observation history enforced by DB trigger.
    assert!(sqlx::query("UPDATE observations SET summary='tampered' WHERE id=$1").bind(oid).execute(&pool).await.is_err());

    // Phase 3: review snapshots evidence; report traceability is computed.
    let claim = services::submit_claim(&pool, "ai", Role::AiService, eid, rid, &[oid], Some("heuristic"), None, Some("it")).await.unwrap();
    let cid: Uuid = claim["id"].as_str().unwrap().parse().unwrap();
    services::review_claim(&pool, "rev-1", Role::IndependentReviewer, cid, "confirmed", Some("sufficient")).await.unwrap();
    let report = services::build_report(&pool, eid).await.unwrap();
    assert_eq!(report["confirmed_findings"][0]["traceable"], true);
    assert!(report["confirmed_findings"][0]["snapshot_hash"].as_str().unwrap().len() == 64);
}
