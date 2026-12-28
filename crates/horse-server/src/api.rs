//! Assurance/review API (spec §14, Table 18). API-first; TUI/WebUI/CLI share it.
//! Pilot identity: X-HORSE-Actor / X-HORSE-Role headers stand in for the IdP.
//! No endpoint accepts arbitrary commands or model-generated executable steps.
use axum::{extract::{Path, Query, State}, http::HeaderMap, routing::{get, post}, Json, Router};
use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;
use crate::{auth as auth_mod, automation, consistency, error::{HorseError, Result}, knowledge, llm, models::Role, policy, services};

#[derive(Clone)]
pub struct AppState { pub pool: PgPool, pub auth: auth_mod::AuthConfig,
    pub llm_selection: std::sync::Arc<tokio::sync::RwLock<Option<(String, String)>>> }

/// Authenticated principal (Phase 1): role comes from the server-side
/// credential, never from a client-supplied role declaration alone.
fn auth(state: &AppState, headers: &HeaderMap) -> Result<(String, Role)> {
    auth_mod::resolve(headers, &state.auth)
}

/// Engagement-level access guard (Phase 1).
async fn guard(state: &AppState, engagement_id: Uuid, actor: &str, role: Role) -> Result<()> {
    if policy::check_access(&state.pool, engagement_id, actor, role).await? { Ok(()) }
    else { Err(HorseError::Denied("not an engagement member".into())) }
}
fn unavailable(e: sqlx::Error) -> HorseError { HorseError::Unavailable(e.to_string()) }

/// Least-privilege gate (Phase 4): central permission matrix in auth.rs.
fn require(role: Role, action: auth_mod::Action) -> Result<()> {
    if auth_mod::permitted(role, action) { Ok(()) } else { Err(HorseError::Denied(format!("role {} may not {action:?}", role.as_str()))) }
}

#[derive(Deserialize)] pub struct EngagementIn { fixture_id: String }
#[derive(Deserialize)] pub struct ScopeIn { name: String, disposition: String, reason: Option<String>, expires_at: Option<String> }
#[derive(Deserialize)] pub struct RequirementIn { req_code: String, applicability: Option<String> }
#[derive(Deserialize)] pub struct ObservationIn { engagement_id: Uuid, source_id: String, content: String, fixture_revision: Option<String>, suite_version: Option<String>, summary: Option<String> }
#[derive(Deserialize)] pub struct ClaimIn { engagement_id: Uuid, requirement_id: Uuid, observation_ids: Vec<Uuid>, uncertainty: Option<String>, alternative_explanation: Option<String>, model_version: Option<String> }
#[derive(Deserialize)] pub struct ReviewIn { decision: String, rationale: Option<String>, expected_revision: Option<i32> }
#[derive(Deserialize)] pub struct CoverageIn { requirement_id: Uuid, status: String, reason: Option<String>, scope_item: Option<String> }
#[derive(Deserialize)] pub struct ReportQuery { format: Option<String> }
#[derive(Deserialize)] pub struct PageQuery { limit: Option<i64>, offset: Option<i64> }
#[derive(Deserialize)] pub struct AutomationIn { profile_ref: Option<String> }

fn clamp_page(q: &PageQuery, default_limit: i64, max_limit: i64) -> (i64, i64) {
    let limit = q.limit.unwrap_or(default_limit).clamp(1, max_limit);
    let offset = q.offset.unwrap_or(0).max(0);
    (limit, offset)
}

async fn get_consistency(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    Ok(Json(consistency::check(&s.pool, Some(id)).await?))
}
async fn get_transitions(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let _ = auth(&s, &headers)?;
    Ok(Json(serde_json::json!(knowledge::list_transitions(&s.pool, id).await?)))
}
async fn get_plan(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let plan = automation::build_plan(&s.pool, id).await?;
    Ok(Json(serde_json::json!({"engagement_id": id, "steps": plan})))
}
async fn run_automation(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<AutomationIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::RunAutomation)?; guard(&s, id, &a, r).await?;
    Ok(Json(automation::run_automation(&s.pool, &a, r, id, b.profile_ref.as_deref().unwrap_or("pilot-suite-1")).await?))
}
async fn get_clusters(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    Ok(Json(automation::cluster_observations(&s.pool, id).await?))
}

#[derive(Deserialize)] pub struct LlmSelectionIn { provider: String, model: String }

async fn get_llm_providers(State(s): State<AppState>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let _ = auth(&s, &headers)?;
    let providers = llm::providers().await;
    let selected = s.llm_selection.read().await.clone();
    Ok(Json(serde_json::json!({
        "providers": providers,
        "selected": selected.map(|(p, m)| serde_json::json!({"provider": p, "model": m})),
        "deployed_default": "deterministic-offline",
        "note": "API keys are configured on the server (HORSE_LLM_*/provider env), never in the browser. LLM-backed analysis is experimental and not the deployed default."
    })))
}
async fn set_llm_selection(State(s): State<AppState>, headers: HeaderMap, Json(b): Json<LlmSelectionIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    if !matches!(r, Role::Supervisor | Role::SecurityArchitect) {
        return Err(HorseError::Denied("model selection requires supervisor/security_architect".into()));
    }
    *s.llm_selection.write().await = Some((b.provider.clone(), b.model.clone()));
    policy::audit(&s.pool, &a, r.as_str(), "llm_selection", &b.model, "accepted").await?;
    Ok(Json(serde_json::json!({"provider": b.provider, "model": b.model,
        "note": "selection recorded for experimental evaluation; deployed default unchanged"})))
}

async fn get_session(State(s): State<AppState>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    Ok(Json(serde_json::json!({"actor": a, "role": r.as_str(), "deployed_engine": "deterministic-offline"})))
}
async fn list_engagements(State(s): State<AppState>, Query(q): Query<PageQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    let (limit, offset) = clamp_page(&q, 50, 100);
    let oversight = matches!(r, Role::SecurityArchitect | Role::Supervisor | Role::IndependentReviewer);
    let total: (i64,) = if oversight {
        sqlx::query_as("SELECT COUNT(*) FROM engagements").fetch_one(&s.pool).await.map_err(unavailable)?
    } else {
        sqlx::query_as("SELECT COUNT(*) FROM engagements e JOIN engagement_members m ON m.engagement_id=e.id WHERE m.actor=$1")
            .bind(&a).fetch_one(&s.pool).await.map_err(unavailable)?
    };
    let rows: Vec<(Uuid, String, String, i32, String)> = if oversight {
        sqlx::query_as("SELECT id, fixture_id, status, policy_revision, owner FROM engagements ORDER BY created_at DESC LIMIT $1 OFFSET $2")
            .bind(limit).bind(offset).fetch_all(&s.pool).await.map_err(unavailable)?
    } else {
        sqlx::query_as("SELECT e.id, e.fixture_id, e.status, e.policy_revision, e.owner FROM engagements e JOIN engagement_members m ON m.engagement_id=e.id WHERE m.actor=$1 ORDER BY e.created_at DESC LIMIT $2 OFFSET $3")
            .bind(&a).bind(limit).bind(offset).fetch_all(&s.pool).await.map_err(unavailable)?
    };
    let items: Vec<serde_json::Value> = rows.into_iter().map(|(id, fx, st, rev, owner)| serde_json::json!({
        "id": id, "fixture_id": fx, "status": st, "policy_revision": rev, "owner": owner })).collect();
    let count = items.len() as i64;
    Ok(Json(serde_json::json!({
        "items": items, "total": total.0, "limit": limit, "offset": offset,
        "has_more": offset + count < total.0, "truncated": count < total.0
    })))
}
async fn list_observations(State(s): State<AppState>, Path(id): Path<Uuid>, Query(q): Query<PageQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let (limit, offset) = clamp_page(&q, 50, 200);
    let total: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM observations WHERE engagement_id=$1")
        .bind(id).fetch_one(&s.pool).await.map_err(unavailable)?;
    let rows: Vec<(Uuid, String, String, String, Option<String>, Option<String>, Option<String>, Option<String>, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT id, source_id, digest, sanitization_status, summary, fixture_revision, suite_version, artifact_ref, created_at FROM observations WHERE engagement_id=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3")
        .bind(id).bind(limit).bind(offset).fetch_all(&s.pool).await.map_err(unavailable)?;
    let items: Vec<serde_json::Value> = rows.into_iter().map(|(oid, src, d, st, sum, fref, sver, aref, at)| serde_json::json!({
        "id": oid, "source_id": src, "digest": d, "sanitization_status": st, "summary": sum,
        "fixture_revision": fref, "suite_version": sver, "artifact_ref": aref, "created_at": at })).collect();
    let count = items.len() as i64;
    Ok(Json(serde_json::json!({
        "items": items, "total": total.0, "limit": limit, "offset": offset,
        "has_more": offset + count < total.0, "truncated": count < total.0
    })))
}
async fn list_coverage(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let rows: Vec<(Uuid, String, String, Option<String>)> = sqlx::query_as(
        "SELECT c.requirement_id, r.req_code, c.status, c.reason FROM coverage c JOIN requirements r ON r.id=c.requirement_id WHERE c.engagement_id=$1 ORDER BY r.req_code")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!(rows.into_iter().map(|(rid, code, st, why)| serde_json::json!({
        "requirement_id": rid, "req_code": code, "status": st, "reason": why })).collect::<Vec<_>>())))
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({"status":"ok","service":"horse","version":"0.1.0"}))
}
async fn create_engagement(State(s): State<AppState>, headers: HeaderMap, Json(b): Json<EngagementIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    Ok(Json(policy::create_engagement(&s.pool, &a, r, &b.fixture_id).await?))
}
async fn set_scope(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<ScopeIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::SetScope)?; guard(&s, id, &a, r).await?;
    Ok(Json(policy::set_scope(&s.pool, &a, r, id, &b.name, &b.disposition, b.reason.as_deref(), b.expires_at.as_deref()).await?))
}
async fn get_scope(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let rows: Vec<(Uuid, String, String, Option<String>, i32, Option<chrono::DateTime<chrono::Utc>>)> = sqlx::query_as(
        "SELECT id,name,disposition,reason,policy_revision,expires_at FROM scope_items WHERE engagement_id=$1 ORDER BY policy_revision DESC, name")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    let items: Vec<serde_json::Value> = rows.into_iter().map(|(sid, name, disp, reason, rev, exp)| serde_json::json!({
        "id": sid, "name": name, "disposition": disp, "reason": reason, "policy_revision": rev, "expires_at": exp })).collect();
    Ok(Json(serde_json::json!({"engagement_id": id, "items": items})))
}
async fn get_status(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let n: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM observations WHERE engagement_id=$1").bind(id)
        .fetch_one(&s.pool).await.map_err(unavailable)?;
    let claims: Vec<(Uuid, String, String, i32, Uuid, Vec<Uuid>, Option<String>, Option<String>, Option<String>, Option<String>, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT c.id, c.status, r.req_code, c.revision, c.requirement_id, c.observation_ids, c.uncertainty, c.alternative_explanation, c.source, c.model_version, c.created_at FROM claims c JOIN requirements r ON r.id=c.requirement_id WHERE c.engagement_id=$1 ORDER BY c.created_at")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    let runs: Vec<(Uuid, String, String)> = sqlx::query_as("SELECT id, profile_ref, status FROM runs WHERE engagement_id=$1 ORDER BY created_at DESC LIMIT 10")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    let knowledge_counts: Vec<(String, i64)> = sqlx::query_as(
        "SELECT approval_status, COUNT(*) FROM knowledge_items WHERE engagement_id=$1 GROUP BY approval_status")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!({"engagement_id": id, "observations": n.0,
        "claims": claims.into_iter().map(|(cid, st, req, rev, rid, oids, unc, alt, src, mver, at)| serde_json::json!({
            "id": cid, "status": st, "requirement": req, "revision": rev, "requirement_id": rid,
            "observation_ids": oids, "uncertainty": unc, "alternative_explanation": alt,
            "source": src, "model_version": mver, "created_at": at })).collect::<Vec<_>>(),
        "runs": runs, "knowledge_by_status": knowledge_counts})))
}
async fn add_requirement(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<RequirementIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::AddRequirement)?; guard(&s, id, &a, r).await?;
    let rid = Uuid::new_v4();
    sqlx::query("INSERT INTO requirements(id,engagement_id,req_code,applicability) VALUES ($1,$2,$3,$4)")
        .bind(rid).bind(id).bind(&b.req_code).bind(b.applicability.as_deref().unwrap_or("applicable"))
        .execute(&s.pool).await.map_err(unavailable)?;
    sqlx::query("INSERT INTO coverage(id,engagement_id,requirement_id,status,reason) VALUES ($1,$2,$3,'not_assessed','declared, not yet assessed')")
        .bind(Uuid::new_v4()).bind(id).bind(rid).execute(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!({"id": rid, "req_code": b.req_code})))
}
async fn intake_observation(State(s): State<AppState>, headers: HeaderMap, Json(b): Json<ObservationIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::IntakeObservation)?; guard(&s, b.engagement_id, &a, r).await?;
    Ok(Json(services::intake_observation(&s.pool, &a, r, b.engagement_id, &b.source_id, b.content.as_bytes(),
        b.fixture_revision.as_deref(), b.suite_version.as_deref(), b.summary.as_deref()).await?))
}
async fn submit_claim(State(s): State<AppState>, headers: HeaderMap, Json(b): Json<ClaimIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::SubmitClaim)?; guard(&s, b.engagement_id, &a, r).await?;
    Ok(Json(services::submit_claim(&s.pool, &a, r, b.engagement_id, b.requirement_id, &b.observation_ids,
        b.uncertainty.as_deref(), b.alternative_explanation.as_deref(), b.model_version.as_deref()).await?))
}
async fn review_claim(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<ReviewIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    let eng: Option<(Uuid,)> = sqlx::query_as("SELECT engagement_id FROM claims WHERE id=$1").bind(id)
        .fetch_optional(&s.pool).await.map_err(unavailable)?;
    let (eng_id,) = eng.ok_or_else(|| HorseError::NotFound("unknown claim".into()))?;
    require(r, auth_mod::Action::ReviewClaim)?; guard(&s, eng_id, &a, r).await?;
    Ok(Json(services::review_claim(&s.pool, &a, r, id, &b.decision, b.rationale.as_deref(), b.expected_revision).await?))
}
async fn list_claim_reviews(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    let eng: Option<(Uuid,)> = sqlx::query_as("SELECT engagement_id FROM claims WHERE id=$1").bind(id)
        .fetch_optional(&s.pool).await.map_err(unavailable)?;
    let (eng_id,) = eng.ok_or_else(|| HorseError::NotFound("unknown claim".into()))?;
    guard(&s, eng_id, &a, r).await?;
    let rows: Vec<(Uuid, String, String, Option<String>, i32, Option<serde_json::Value>, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT id, reviewer_id, decision, rationale, claim_revision, evidence_snapshot, created_at FROM reviews WHERE claim_id=$1 ORDER BY claim_revision DESC, created_at DESC")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    let full = auth_mod::permitted(r, auth_mod::Action::ExportSarif);
    let reviews: Vec<serde_json::Value> = rows.into_iter().map(|(rid, reviewer, dec, rat, rev, snap, at)| {
        let snap_hash = snap.and_then(|v| v["snapshot_hash"].as_str().map(str::to_string));
        serde_json::json!({
            "id": rid, "reviewer_id": if full { reviewer } else { "[redacted]".into() },
            "decision": dec, "rationale": rat, "claim_revision": rev,
            "snapshot_hash": if full { snap_hash } else { Some("[redacted]".into()) },
            "created_at": at
        })
    }).collect();
    Ok(Json(serde_json::json!({"claim_id": id, "reviews": reviews})))
}
async fn set_coverage(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<CoverageIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::SetCoverage)?; guard(&s, id, &a, r).await?;
    sqlx::query("INSERT INTO coverage(id,engagement_id,requirement_id,scope_item,status,reason) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (engagement_id,requirement_id) DO UPDATE SET status=EXCLUDED.status, reason=EXCLUDED.reason")
        .bind(Uuid::new_v4()).bind(id).bind(b.requirement_id).bind(&b.scope_item).bind(&b.status).bind(&b.reason)
        .execute(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!({"status": b.status})))
}
async fn get_report(State(s): State<AppState>, Path(id): Path<Uuid>, Query(q): Query<ReportQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    if q.format.as_deref() == Some("sarif") { require(r, auth_mod::Action::ExportSarif)?; }
    let report = services::build_report(&s.pool, id).await?;
    Ok(Json(if q.format.as_deref() == Some("sarif") { services::to_sarif(&report) } else { services::redact_report(report, r) }))
}
async fn stop_engagement(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::Stop)?;
    Ok(Json(policy::stop(&s.pool, &a, r, id).await?))
}
#[derive(Deserialize)] pub struct KnowledgeIn { title: String, body: String, provenance_type: String, source_refs: Vec<Uuid> }
#[derive(Deserialize)] pub struct KnowledgeCorrectIn { body: String, reason: String }
#[derive(Deserialize)] pub struct KnowledgeQuery { query: Option<String>, budget: Option<usize> }

async fn propose_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<KnowledgeIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::ProposeKnowledge)?; guard(&s, id, &a, r).await?;
    Ok(Json(knowledge::propose_knowledge(&s.pool, &a, r, id, &b.title, &b.body, &b.provenance_type, &b.source_refs).await?))
}
async fn approve_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::ApproveKnowledge)?;
    Ok(Json(knowledge::approve_knowledge(&s.pool, &a, r, id).await?))
}
async fn revoke_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<KnowledgeCorrectIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::RevokeKnowledge)?;
    Ok(Json(knowledge::revoke_knowledge(&s.pool, &a, r, id, &b.reason).await?))
}
async fn correct_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<KnowledgeCorrectIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::ProposeKnowledge)?;
    Ok(Json(knowledge::correct_knowledge(&s.pool, &a, r, id, &b.body, &b.reason).await?))
}
async fn list_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, Query(q): Query<KnowledgeQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    Ok(Json(serde_json::json!(knowledge::retrieve_knowledge(&s.pool, id, q.query.as_deref().unwrap_or(""), q.budget.unwrap_or(4000)).await?)))
}
async fn list_versions(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    let _ = (a, r);
    Ok(Json(serde_json::json!(knowledge::list_versions(&s.pool, id).await?)))
}
async fn knowledge_interpretations(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    let _ = (a, r);
    Ok(Json(knowledge::interpretations_for_knowledge(&s.pool, id).await?))
}
async fn list_all_knowledge(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    // Supervision view (P2): all statuses, oversight/reviewer roles only.
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    if !matches!(r, Role::IndependentReviewer | Role::Supervisor | Role::SecurityArchitect) {
        return Err(HorseError::Denied("knowledge supervision requires reviewer/supervisor/architect".into()));
    }
    let rows: Vec<(Uuid, String, String, i32, Option<String>)> = sqlx::query_as(
        "SELECT id,title,approval_status,version,approved_by FROM knowledge_items WHERE engagement_id=$1 ORDER BY updated_at DESC")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!(rows.into_iter().map(|(id, title, st, v, by)| serde_json::json!({
        "id": id, "title": title, "approval_status": st, "version": v, "approved_by": by })).collect::<Vec<_>>())))
}
async fn run_analysis(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::RunAnalysis)?; guard(&s, id, &a, r).await?;
    Ok(Json(knowledge::run_offline_analysis(&s.pool, &a, r, id).await?))
}
async fn list_analysis(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; guard(&s, id, &a, r).await?;
    let runs: Vec<(Uuid, String, i32, i32, serde_json::Value)> = sqlx::query_as(
        "SELECT id, model_name, token_estimate, latency_ms, knowledge_ids FROM analysis_runs WHERE engagement_id=$1 ORDER BY created_at DESC LIMIT 20")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    let interps: Vec<(Uuid, Uuid, String, String)> = sqlx::query_as(
        "SELECT id, observation_id, interpretation, status FROM interpretations WHERE engagement_id=$1 ORDER BY created_at DESC LIMIT 50")
        .bind(id).fetch_all(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!({"runs": runs, "interpretations": interps})))
}
#[derive(Deserialize)] pub struct MemberIn { actor: String, engagement_role: String }
#[derive(Deserialize)] pub struct ArtifactQuery { engagement_id: Uuid }

async fn add_member(State(s): State<AppState>, Path(id): Path<Uuid>, headers: HeaderMap, Json(b): Json<MemberIn>) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?; require(r, auth_mod::Action::ManageMembers)?;
    Ok(Json(policy::add_member(&s.pool, &a, r, id, &b.actor, &b.engagement_role).await?))
}
async fn get_artifact(State(s): State<AppState>, Path(oid): Path<Uuid>, Query(q): Query<ArtifactQuery>, headers: HeaderMap) -> Result<axum::response::Response> {
    use axum::response::IntoResponse;
    let (a, r) = auth(&s, &headers)?;
    guard(&s, q.engagement_id, &a, r).await?;
    require(r, auth_mod::Action::RetrieveArtifact)?;
    let bytes = services::get_artifact(&s.pool, q.engagement_id, oid).await?;
    // Protected publication (Phase 4): evidence bytes are never cacheable.
    Ok(([(axum::http::header::CONTENT_TYPE, "application/octet-stream"),
         (axum::http::header::CACHE_CONTROL, "no-store"),
         (axum::http::header::HeaderName::from_static("x-content-type-options"), "nosniff")], bytes).into_response())
}
async fn get_redacted(State(s): State<AppState>, Path(oid): Path<Uuid>, Query(q): Query<ArtifactQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (a, r) = auth(&s, &headers)?;
    guard(&s, q.engagement_id, &a, r).await?;
    let row: Option<(String, String, Option<String>, String, Option<String>, Option<String>, Option<String>, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT source_id, digest, summary, sanitization_status, artifact_ref, fixture_revision, suite_version, created_at FROM observations WHERE id=$1 AND engagement_id=$2")
        .bind(oid).bind(q.engagement_id).fetch_optional(&s.pool).await.map_err(unavailable)?;
    let (source, digest, summary, status, aref, fref, sver, at) = row.ok_or_else(|| HorseError::NotFound("observation not in this engagement".into()))?;
    let retrieve = crate::vault::retrieve(q.engagement_id, &digest).await;
    let disp: Option<(String, Option<String>)> = sqlx::query_as(
        "SELECT disposition, reason FROM evidence_dispositions WHERE observation_id=$1")
        .bind(oid).fetch_optional(&s.pool).await.map_err(unavailable)?;
    let integrity_status = crate::vault::classify_integrity_status(&retrieve, disp.as_ref().map(|d| d.0.as_str()));
    let integrity_verified = integrity_status == "verified";
    let claims: Vec<(Uuid, String, String, i32)> = sqlx::query_as(
        "SELECT c.id, c.status, r.req_code, c.revision FROM claims c JOIN requirements r ON r.id=c.requirement_id WHERE c.engagement_id=$1 AND c.observation_ids @> ARRAY[$2] ORDER BY c.created_at DESC")
        .bind(q.engagement_id).bind(oid).fetch_all(&s.pool).await.map_err(unavailable)?;
    Ok(Json(serde_json::json!({
        "id": oid, "source_id": source, "digest": digest, "summary": summary,
        "sanitization_status": status, "artifact_ref": aref, "fixture_revision": fref,
        "suite_version": sver, "created_at": at, "content": "[redacted]",
        "integrity_status": integrity_status,
        "integrity_verified": integrity_verified,
        "evidence_disposition": disp.as_ref().map(|d| d.0.as_str()).unwrap_or("available"),
        "disposition_reason": disp.and_then(|d| d.1),
        "associated_claims": claims.into_iter().map(|(cid, st, req, rev)| serde_json::json!({
            "id": cid, "status": st, "requirement": req, "revision": rev })).collect::<Vec<_>>()
    })))
}
async fn get_audit(State(s): State<AppState>, Query(q): Query<PageQuery>, headers: HeaderMap) -> Result<Json<serde_json::Value>> {
    let (_a, r) = auth(&s, &headers)?;
    if !matches!(r, Role::SecurityArchitect | Role::Supervisor) {
        return Err(HorseError::Denied("audit requires security_architect/supervisor".into()));
    }
    let (limit, offset) = clamp_page(&q, 50, 100);
    let total: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM audit_events").fetch_one(&s.pool).await.map_err(unavailable)?;
    let rows: Vec<(Uuid, String, Option<String>, String, Option<String>, String, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
        "SELECT id,actor,role,operation,object_id,outcome,created_at FROM audit_events ORDER BY created_at DESC LIMIT $1 OFFSET $2")
        .bind(limit).bind(offset).fetch_all(&s.pool).await.map_err(unavailable)?;
    let items: Vec<serde_json::Value> = rows.into_iter().map(|(id, actor, role, op, obj, out, at)| serde_json::json!({
        "id": id, "actor": actor, "role": role, "operation": op, "object_id": obj, "outcome": out, "created_at": at })).collect();
    let count = items.len() as i64;
    Ok(Json(serde_json::json!({
        "items": items, "total": total.0, "limit": limit, "offset": offset,
        "has_more": offset + count < total.0, "truncated": count < total.0
    })))
}

pub fn router(pool: PgPool, auth_cfg: auth_mod::AuthConfig) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/llm/providers", get(get_llm_providers))
        .route("/llm/selection", post(set_llm_selection))
        .route("/engagements", post(create_engagement))
        .route("/session", get(get_session))
        .route("/engagements/list", get(list_engagements))
        .route("/engagements/{id}/observations", get(list_observations))
        .route("/engagements/{id}/coverage-list", get(list_coverage))
        .route("/engagements/{id}/scope", post(set_scope).get(get_scope))
        .route("/engagements/{id}/status", get(get_status))
        .route("/engagements/{id}/requirements", post(add_requirement))
        .route("/observations", post(intake_observation))
        .route("/claims", post(submit_claim))
        .route("/claims/{id}/reviews", post(review_claim).get(list_claim_reviews))
        .route("/engagements/{id}/coverage", post(set_coverage))
        .route("/reports/{id}", get(get_report))
        .route("/engagements/{id}/stop", post(stop_engagement))
        .route("/engagements/{id}/plan", get(get_plan))
        .route("/engagements/{id}/automation/run", post(run_automation))
        .route("/engagements/{id}/clusters", get(get_clusters))
        .route("/audit", get(get_audit))
        .route("/engagements/{id}/members", post(add_member))
        .route("/observations/{id}/artifact", get(get_artifact))
        .route("/observations/{id}/redacted", get(get_redacted))
        // Reliable operational limits: layer applies to the routes above it.
        .layer(axum::extract::DefaultBodyLimit::max(1_048_576))
        .route("/engagements/{id}/knowledge", post(propose_knowledge).get(list_knowledge))
        .route("/knowledge/{id}/approve", post(approve_knowledge))
        .route("/knowledge/{id}/revoke", post(revoke_knowledge))
        .route("/knowledge/{id}/correct", post(correct_knowledge))
        .route("/engagements/{id}/analysis", post(run_analysis).get(list_analysis))
        .route("/knowledge/{id}/versions", get(list_versions))
        .route("/knowledge/{id}/transitions", get(get_transitions))
        .route("/engagements/{id}/consistency", get(get_consistency))
        .route("/knowledge/{id}/interpretations", get(knowledge_interpretations))
        .route("/engagements/{id}/knowledge/all", get(list_all_knowledge))
        // Same-origin pilot deployment: serve the built WebUI when configured
        // (HORSE_WEBUI_DIR). Unset in tests/dev, API 404 behavior unchanged.
        .fallback_service({
            let dir = std::env::var("HORSE_WEBUI_DIR").unwrap_or_else(|_| "webui-dist-absent".to_string());
            tower_http::services::ServeDir::new(dir.clone())
                .fallback(tower_http::services::ServeFile::new(format!("{dir}/index.html")))
        })
        .with_state(AppState { pool, auth: auth_cfg, llm_selection: std::sync::Arc::new(tokio::sync::RwLock::new(
            match (std::env::var("HORSE_LLM_PROVIDER"), std::env::var("HORSE_LLM_MODEL")) {
                (Ok(p), Ok(m)) if !p.is_empty() && !m.is_empty() => Some((p, m)), _ => None })) })
}

pub async fn serve(pool: PgPool, auth_cfg: auth_mod::AuthConfig, port: u16) -> Result<()> {
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    tracing::info!("HORSE server on 0.0.0.0:{port}");
    // The API answers at the root (CLI/TUI/clients) and under /api (the
    // WebUI's same-origin base), so one deployment serves both.
    let api = router(pool, auth_cfg);
    let app = Router::new().merge(api.clone()).nest("/api", api);
    axum::serve(listener, app).await.map_err(|e| HorseError::Unavailable(e.to_string()))
}
