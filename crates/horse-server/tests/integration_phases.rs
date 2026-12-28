//! Mandatory integration + security-control regression tests (closure pass).
//! These are acceptance gates: if DATABASE_URL_TEST is not set they FAIL —
//! a skipped test must never be reported as a passed gate.
//! Fixtures are isolated: every test builds a unique engagement, unique
//! actors/tokens, and a per-process temporary vault.
use axum::{body::Body, http::{Request, StatusCode}, Router};
use horse_server::{api, auth::AuthConfig, models::Role, policy, services, vault::{ArtifactStore, S3Store}};
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::sync::{Mutex, Once, OnceLock};
use tower::ServiceExt;
use uuid::Uuid;

fn db_lock() -> &'static Mutex<()> { static L: OnceLock<Mutex<()>> = OnceLock::new(); L.get_or_init(|| Mutex::new(())) }
fn vault_init() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| std::env::set_var("HORSE_VAULT_DIR",
        std::env::temp_dir().join(format!("horse-vault-it-{}", Uuid::new_v4()))));
}
fn mandatory_pool() -> PgPool {
    let url = std::env::var("DATABASE_URL_TEST")
        .expect("MANDATORY GATE: DATABASE_URL_TEST must point at a disposable PostgreSQL (test fails rather than skips)");
    vault_init();
    futures_connect(&url)
}
fn futures_connect(url: &str) -> PgPool {
    // Block-on inside tokio test via Handle is handled by PgPoolOptions lazily:
    // connect_lazy avoids needing a runtime at construction; first query runs in test runtime.
    PgPoolOptions::new().max_connections(3).connect_lazy(url).expect("pool")
}
async fn migrate(pool: &PgPool) { sqlx::migrate!("../../migrations").run(pool).await.expect("migrations"); }

async fn call(router: Router, method: &str, uri: &str, token: Option<&str>, spoof_role: Option<&str>, body: Option<serde_json::Value>) -> (StatusCode, serde_json::Value) {
    let mut b = Request::builder().method(method).uri(uri).header("content-type", "application/json");
    if let Some(t) = token { b = b.header("authorization", format!("Bearer {t}")); }
    if let Some(r) = spoof_role { b = b.header("x-horse-role", r); }
    let req = b.body(Body::from(body.map(|v| v.to_string()).unwrap_or_default())).unwrap();
    let resp = router.oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(serde_json::json!({"raw": String::from_utf8_lossy(&bytes).to_string()})))
}

#[tokio::test]
async fn phases_1_to_3_integration() {
    let _g = db_lock().lock().unwrap();
    let pool = mandatory_pool();
    migrate(&pool).await;
    let eng = policy::create_engagement(&pool, "sup-1", Role::Supervisor, "fixture-it").await.unwrap();
    let eid: Uuid = eng["id"].as_str().unwrap().parse().unwrap();
    policy::add_member(&pool, "sup-1", Role::Supervisor, eid, "owner-1", "application_owner").await.unwrap();
    let s1 = policy::set_scope(&pool, "owner-1", Role::ApplicationOwner, eid, "fixture-it", "included", None).await.unwrap();
    let s2 = policy::set_scope(&pool, "owner-1", Role::ApplicationOwner, eid, "prod", "excluded", None).await.unwrap();
    assert!(s2["policy_revision"].as_i64().unwrap() > s1["policy_revision"].as_i64().unwrap());
    assert!(policy::check_access(&pool, eid, "owner-1", Role::ApplicationOwner).await.unwrap());
    assert!(!policy::check_access(&pool, eid, "stranger", Role::Operator).await.unwrap());
    // Transactional audit: scope changes left audit rows in the same commit.
    let audits: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM audit_events WHERE operation='set_scope' AND object_id IN (SELECT id::text FROM scope_items WHERE engagement_id=$1)")
        .bind(eid).fetch_one(&pool).await.unwrap();
    assert!(audits.0 >= 2, "expected transactional audit rows for scope changes");
    let rid = Uuid::new_v4();
    sqlx::query("INSERT INTO requirements(id,engagement_id,req_code) VALUES ($1,$2,'ASVS-IT')").bind(rid).bind(eid).execute(&pool).await.unwrap();
    let obs = services::intake_observation(&pool, "suite", Role::ApprovedTestService, eid, "fixture-it",
        b"500 Internal Error: stack trace", Some("v1"), Some("it-1"), Some("stack trace")).await.unwrap();
    let oid: Uuid = obs["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(services::get_artifact(&pool, eid, oid).await.unwrap(), b"500 Internal Error: stack trace");
    assert!(sqlx::query("UPDATE observations SET summary='tampered' WHERE id=$1").bind(oid).execute(&pool).await.is_err(), "immutable trigger");
    let claim = services::submit_claim(&pool, "ai", Role::AiService, eid, rid, &[oid], Some("heuristic"), None, Some("it")).await.unwrap();
    let cid: Uuid = claim["id"].as_str().unwrap().parse().unwrap();
    services::review_claim(&pool, "rev-1", Role::IndependentReviewer, cid, "confirmed", Some("sufficient")).await.unwrap();
    let report = services::build_report(&pool, eid).await.unwrap();
    assert_eq!(report["confirmed_findings"][0]["traceable"], true, "traceability must be computed incl. vault bytes");
    assert!(report["confirmed_findings"][0]["snapshot_hash"].as_str().unwrap().len() == 64);
    // Review-revision consistency: a later inconclusive review supersedes the
    // confirmed one (latest review wins); re-confirming restores the finding.
    services::review_claim(&pool, "rev-1", Role::IndependentReviewer, cid, "inconclusive", Some("reconsidered")).await.unwrap();
    assert_eq!(services::build_report(&pool, eid).await.unwrap()["confirmed_findings"].as_array().unwrap().len(), 0);
    services::review_claim(&pool, "rev-1", Role::IndependentReviewer, cid, "confirmed", Some("sufficient on re-review")).await.unwrap();
    assert_eq!(services::build_report(&pool, eid).await.unwrap()["confirmed_findings"][0]["traceable"], true);
    // Cancellation integrity: an in-flight run is terminated by stop, never completed.
    let running = Uuid::new_v4();
    sqlx::query("INSERT INTO runs(id,engagement_id,profile_ref,status) VALUES ($1,$2,'it','running')").bind(running).bind(eid).execute(&pool).await.unwrap();
    let stop = policy::stop(&pool, "sup-1", Role::Supervisor, eid).await.unwrap();
    assert_eq!(stop["status"], "stopped");
    assert!(horse_server::automation::run_automation(&pool, "sup-1", Role::Supervisor, eid, "it").await.is_err());
    let run_status: (String,) = sqlx::query_as("SELECT status FROM runs WHERE id=$1").bind(running).fetch_one(&pool).await.unwrap();
    assert_eq!(run_status.0, "stopped", "in-flight run must terminate as stopped");
}

#[tokio::test]
async fn security_controls_regression() {
    let _g = db_lock().lock().unwrap();
    let pool = mandatory_pool();
    migrate(&pool).await;
    let s = Uuid::new_v4().simple().to_string();
    let s = &s[..8];
    let (sup, own, suite, ai, rev, stranger) =
        (format!("sup-{s}"), format!("owner-{s}"), format!("suite-{s}"), format!("ai-{s}"), format!("rev-{s}"), format!("stranger-{s}"));
    let cfg = AuthConfig::from_tokens(&[
        (&sup, "supervisor", "tok-sup"), (&own, "application_owner", "tok-owner"),
        (&suite, "approved_test_service", "tok-suite"), (&ai, "ai_service", "tok-ai"),
        (&rev, "independent_reviewer", "tok-rev"), (&stranger, "operator", "tok-stranger")]);
    let router = api::router(pool.clone(), cfg);

    // Fail-closed: a router with no principals and no explicit header mode denies.
    let closed = api::router(pool.clone(), AuthConfig::default());
    let (code, _) = call(closed, "GET", &format!("/engagements/{}/status", Uuid::new_v4()), None, Some("supervisor"), None).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "fail-closed auth");
    // No token / bad token denied.
    let (code, _) = call(router.clone(), "POST", "/engagements", None, None, Some(serde_json::json!({"fixture_id":"fx"}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    let (code, _) = call(router.clone(), "POST", "/engagements", Some("wrong"), None, Some(serde_json::json!({"fixture_id":"fx"}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN);

    let (code, eng) = call(router.clone(), "POST", "/engagements", Some("tok-sup"), None, Some(serde_json::json!({"fixture_id": format!("fx-{s}")}))).await;
    assert_eq!(code, StatusCode::OK);
    let eid = eng["id"].as_str().unwrap().to_string();
    // Previously unauthenticated writes are now guarded.
    let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/requirements"), None, None, Some(serde_json::json!({"req_code":"X"}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "add_requirement must require auth");
    let (code, _) = call(router.clone(), "GET", "/audit", Some("tok-ai"), None, None).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "audit is oversight-only");
    for (actor, role) in [(&own, "application_owner"), (&suite, "approved_test_service"), (&ai, "ai_service")] {
        let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/members"), Some("tok-sup"), None,
            Some(serde_json::json!({"actor": actor, "engagement_role": role}))).await;
        assert_eq!(code, StatusCode::OK, "add member {actor}");
    }
    let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/scope"), Some("tok-owner"), None,
        Some(serde_json::json!({"name": format!("fx-{s}"), "disposition":"included"}))).await;
    assert_eq!(code, StatusCode::OK);
    let (code, req) = call(router.clone(), "POST", &format!("/engagements/{eid}/requirements"), Some("tok-sup"), None, Some(serde_json::json!({"req_code":"ASVS-SEC"}))).await;
    assert_eq!(code, StatusCode::OK);
    let rid = req["id"].as_str().unwrap().to_string();
    let (code, obs) = call(router.clone(), "POST", "/observations", Some("tok-suite"), None,
        Some(serde_json::json!({"engagement_id": eid, "source_id": format!("fx-{s}"), "content":"500 stack trace", "summary":"stack trace"}))).await;
    assert_eq!(code, StatusCode::OK);
    let oid = obs["id"].as_str().unwrap().to_string();
    let (code, claim) = call(router.clone(), "POST", "/claims", Some("tok-ai"), None,
        Some(serde_json::json!({"engagement_id": eid, "requirement_id": rid, "observation_ids":[oid]}))).await;
    assert_eq!(code, StatusCode::OK);
    let cid = claim["id"].as_str().unwrap().to_string();
    // Role spoofing via header must not grant reviewer authority.
    let (code, _) = call(router.clone(), "POST", &format!("/claims/{cid}/reviews"), Some("tok-ai"), Some("independent_reviewer"),
        Some(serde_json::json!({"decision":"confirmed"}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "spoofed reviewer role");
    let (code, _) = call(router.clone(), "POST", &format!("/claims/{cid}/reviews"), Some("tok-rev"), None,
        Some(serde_json::json!({"decision":"confirmed","rationale":"sufficient"}))).await;
    assert_eq!(code, StatusCode::OK);
    // Non-member cannot read the report; supervisor can, traceability computed.
    let (code, _) = call(router.clone(), "GET", &format!("/reports/{eid}"), Some("tok-stranger"), None, None).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "non-member report access");
    let (code, rep) = call(router.clone(), "GET", &format!("/reports/{eid}"), Some("tok-sup"), None, None).await;
    assert_eq!(code, StatusCode::OK);
    assert_eq!(rep["confirmed_findings"][0]["traceable"], true);
    // Protected publication (Phase 4): AI audience sees a redacted report and
    // is denied SARIF export; least-privilege matrix blocks coverage writes.
    let (code, red) = call(router.clone(), "GET", &format!("/reports/{eid}"), Some("tok-ai"), None, None).await;
    assert_eq!(code, StatusCode::OK);
    assert_eq!(red["confirmed_findings"][0]["reviewer"], "[redacted]");
    assert_eq!(red["confirmed_findings"][0]["evidence"], serde_json::json!([]));
    let (code, _) = call(router.clone(), "GET", &format!("/reports/{eid}?format=sarif"), Some("tok-ai"), None, None).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "ai must not export SARIF");
    let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/coverage"), Some("tok-ai"), None,
        Some(serde_json::json!({"requirement_id": rid, "status":"assessed"}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "ai must not set coverage");
    // Cross-engagement artifact access resolves to not-found.
    let (_, eng2) = call(router.clone(), "POST", "/engagements", Some("tok-sup"), None, Some(serde_json::json!({"fixture_id":"other"}))).await;
    let eid2 = eng2["id"].as_str().unwrap();
    let (code, _) = call(router.clone(), "GET", &format!("/observations/{oid}/artifact?engagement_id={eid2}"), Some("tok-rev"), None, None).await;
    assert_eq!(code, StatusCode::NOT_FOUND, "cross-engagement artifact");
    // Cancellation: after stop, automation run is denied (never completes).
    let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/stop"), Some("tok-sup"), None, None).await;
    assert_eq!(code, StatusCode::OK);
    let (code, _) = call(router.clone(), "POST", &format!("/engagements/{eid}/automation/run"), Some("tok-sup"), None, Some(serde_json::json!({}))).await;
    assert_eq!(code, StatusCode::FORBIDDEN, "automation after stop");
}

#[tokio::test]
async fn s3_adapter_against_mock_s3() {
    // Isolated in-process S3-compatible fixture (no external service): a raw
    // HTTP server storing PUT bodies and serving them on GET. Validates the
    // SigV4 adapter + integrity verification end to end.
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex as StdMutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let store_map: Arc<StdMutex<HashMap<String, Vec<u8>>>> = Arc::new(StdMutex::new(HashMap::new()));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let map2 = store_map.clone();
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = listener.accept().await {
            let map = map2.clone();
            tokio::spawn(async move {
                let mut buf = vec![0u8; 65536];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let text = String::from_utf8_lossy(&buf[..n]).to_string();
                let mut parts = text.splitn(2, "\r\n\r\n");
                let head = parts.next().unwrap_or("");
                let mut lines = head.lines();
                let first = lines.next().unwrap_or("");
                let mut sp = first.split_whitespace();
                let method = sp.next().unwrap_or("").to_string();
                let path = sp.next().unwrap_or("").to_string();
                let clen: usize = head.lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap_or(0))).unwrap_or(0);
                let mut body = parts.next().unwrap_or("").as_bytes().to_vec();
                while body.len() < clen { let mut chunk = vec![0u8; 16384]; let m = sock.read(&mut chunk).await.unwrap_or(0); if m == 0 { break } body.extend_from_slice(&chunk[..m]); }
                body.truncate(clen);
                if method == "PUT" {
                    map.lock().unwrap().insert(path, body);
                    let _ = sock.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n").await;
                } else if let Some(data) = { let got = map.lock().unwrap().get(&path).cloned(); got } {
                    let resp = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n", data.len());
                    let _ = sock.write_all(resp.as_bytes()).await;
                    let _ = sock.write_all(&data).await;
                } else {
                    let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n").await;
                }
            });
        }
    });
    let s3 = S3Store::new(&format!("http://{addr}"), "horse-vault", "access", "secret", "us-east-1");
    let eng = Uuid::new_v4();
    let data = b"s3 evidence bytes";
    let digest = horse_server::services::digest_hex(data);
    s3.put(eng, &digest, data).await.unwrap();
    assert_eq!(s3.get(eng, &digest).await.unwrap(), data);
    // Tamper server-side: integrity verification must reject.
    for v in store_map.lock().unwrap().values_mut() { *v = b"evil".to_vec(); }
    assert!(s3.get(eng, &digest).await.is_err());
}
