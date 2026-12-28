//! Blackboard services: evidence intake, claims, review, coverage, reporting.
//! §4.1 invariants: observations immutable; AI cannot confirm; unknown/excluded
//! scope stays visible; every confirmed finding traces to requirement+evidence+review.
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, models::Role, policy};

pub fn digest_hex(data: &[u8]) -> String { format!("{:x}", Sha256::digest(data)) }

/// Evidence intake: quarantined, digest-linked, same-engagement only (§13, WP-03).
/// Artifact bytes go to the S3/MinIO vault in deployment; digest is the vault key.
pub async fn intake_observation(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid,
    source_id: &str, content: &[u8], fixture_revision: Option<&str>, suite_version: Option<&str>,
    summary: Option<&str>) -> Result<serde_json::Value> {
    if !matches!(role, Role::ApprovedTestService | Role::Operator | Role::Supervisor) {
        return Err(HorseError::Denied("role may not submit observations".into()));
    }
    if role == Role::ApprovedTestService && !policy::check_authorized(pool, engagement_id, source_id).await? {
        return Err(HorseError::Denied(format!("scope '{source_id}' is not declared-included")));
    }
    let digest = digest_hex(content);
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO observations(id,engagement_id,source_id,fixture_revision,suite_version,digest,summary,artifact_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id).bind(engagement_id).bind(source_id).bind(fixture_revision).bind(suite_version)
        .bind(&digest).bind(summary).bind(format!("s3://horse-vault/{engagement_id}/{digest}"))
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit(pool, actor, role.as_str(), "intake_observation", &id.to_string(), "accepted").await?;
    Ok(serde_json::json!({"id": id, "digest": digest, "sanitization_status": "quarantined"}))
}

/// Provisional claims only — submission can never set `confirmed` (ADR-003/004).
pub async fn submit_claim(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid,
    requirement_id: Uuid, observation_ids: &[Uuid], uncertainty: Option<&str>,
    alternative: Option<&str>, model_version: Option<&str>) -> Result<serde_json::Value> {
    for oid in observation_ids {
        let n: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM observations WHERE id=$1 AND engagement_id=$2")
            .bind(oid).bind(engagement_id).fetch_one(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
        if n.0 == 0 { return Err(HorseError::NotFound(format!("observation {oid} not in this engagement"))); }
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO claims(id,engagement_id,requirement_id,observation_ids,uncertainty,alternative_explanation,source,model_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id).bind(engagement_id).bind(requirement_id).bind(observation_ids).bind(uncertainty)
        .bind(alternative).bind(role.as_str()).bind(model_version)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit(pool, actor, role.as_str(), "submit_claim", &id.to_string(), "accepted").await?;
    Ok(serde_json::json!({"id": id, "status": "unreviewed"}))
}

/// Independent adjudication (Table 7). Re-review creates a new revision (§14.1).
pub async fn review_claim(pool: &PgPool, actor: &str, role: Role, claim_id: Uuid, decision: &str, rationale: Option<&str>) -> Result<serde_json::Value> {
    if role != Role::IndependentReviewer {
        return Err(HorseError::Denied("only independent_reviewer may adjudicate claims".into()));
    }
    if !matches!(decision, "confirmed" | "rejected" | "inconclusive") {
        return Err(HorseError::Invalid(format!("invalid disposition: {decision}")));
    }
    let rev: (i32,) = sqlx::query_as("SELECT revision FROM claims WHERE id=$1").bind(claim_id)
        .fetch_optional(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?
        .ok_or_else(|| HorseError::NotFound("unknown claim".into()))?;
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO reviews(id,claim_id,reviewer_id,decision,rationale,evidence_snapshot,claim_revision) VALUES ($1,$2,$3,$4,$5,'{}',$6)")
        .bind(id).bind(claim_id).bind(actor).bind(decision).bind(rationale).bind(rev.0)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("UPDATE claims SET status=$1, revision=revision+1 WHERE id=$2").bind(decision).bind(claim_id)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit(pool, actor, role.as_str(), "review_claim", &claim_id.to_string(), "accepted").await?;
    Ok(serde_json::json!({"id": id, "claim_id": claim_id, "decision": decision}))
}

/// JSON report (§5.3) + SARIF export (interchange, not proof of accuracy).
pub async fn build_report(pool: &PgPool, engagement_id: Uuid) -> Result<serde_json::Value> {
    let findings: Vec<(Uuid, Uuid, Vec<Uuid>, String)> = sqlx::query_as(
        "SELECT c.id, c.requirement_id, c.observation_ids, r.reviewer_id FROM claims c \
         JOIN reviews r ON r.claim_id=c.id AND r.decision='confirmed' WHERE c.engagement_id=$1 AND c.status='confirmed'")
        .bind(engagement_id).fetch_all(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let confirmed: Vec<_> = findings.iter().map(|(cid, rid, obs, reviewer)| serde_json::json!({
        "claim_id": cid, "requirement_id": rid, "evidence": obs, "reviewer": reviewer, "traceable": true })).collect();
    let coverage: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT requirement_id,status,reason FROM coverage WHERE engagement_id=$1")
        .bind(engagement_id).fetch_all(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({
        "engagement_id": engagement_id, "confirmed_findings": confirmed,
        "coverage": coverage.iter().map(|(r,s,why)| serde_json::json!({"requirement_id": r, "status": s, "reason": why})).collect::<Vec<_>>(),
        "limitations": "Black-box observed behavior only; no code-level root cause without supporting material (§5.3). Unassessed/excluded items disclosed, not implied tested."
    }))
}

pub fn to_sarif(report: &serde_json::Value) -> serde_json::Value {
    let results: Vec<_> = report["confirmed_findings"].as_array().cloned().unwrap_or_default().iter().map(|f| serde_json::json!({
        "ruleId": f["requirement_id"], "level": "error",
        "message": {"text": format!("Confirmed finding {} (reviewer: {})", f["claim_id"], f["reviewer"])},
        "properties": {"evidence": f["evidence"], "claim_id": f["claim_id"]}})).collect();
    serde_json::json!({"version": "2.1.0", "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "runs": [{"tool": {"driver": {"name": "HORSE", "version": "0.1.0"}}, "results": results}]})
}
