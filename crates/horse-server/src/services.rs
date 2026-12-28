//! Blackboard services: evidence intake, claims, review, coverage, reporting.
//! §4.1 invariants: observations immutable; AI cannot confirm; unknown/excluded
//! scope stays visible; every confirmed finding traces to requirement+evidence+review.
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, models::Role, policy, vault};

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
    // Actual vault persistence with verified integrity (Phase 2) — the bytes
    // are stored and re-read/verified, not just referenced.
    let artifact_ref = vault::store(engagement_id, &digest, content).await?;
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("INSERT INTO observations(id,engagement_id,source_id,fixture_revision,suite_version,digest,summary,artifact_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id).bind(engagement_id).bind(source_id).bind(fixture_revision).bind(suite_version)
        .bind(&digest).bind(summary).bind(&artifact_ref)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit_tx(&mut tx, actor, role.as_str(), "intake_observation", &id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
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
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("INSERT INTO claims(id,engagement_id,requirement_id,observation_ids,uncertainty,alternative_explanation,source,model_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id).bind(engagement_id).bind(requirement_id).bind(observation_ids).bind(uncertainty)
        .bind(alternative).bind(role.as_str()).bind(model_version)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit_tx(&mut tx, actor, role.as_str(), "submit_claim", &id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": id, "status": "unreviewed"}))
}

/// Build an evidence snapshot binding claim revision -> observation digests.
/// The snapshot hash makes later tampering detectable (Phase 3).
pub fn build_snapshot(claim_id: Uuid, claim_revision: i32, requirement_id: Uuid,
                      observations: &[(Uuid, String, String)]) -> serde_json::Value {
    let body = serde_json::json!({
        "claim_id": claim_id, "claim_revision": claim_revision, "requirement_id": requirement_id,
        "observations": observations.iter().map(|(id, digest, source)| serde_json::json!({"id": id, "digest": digest, "source_id": source})).collect::<Vec<_>>()});
    let hash = digest_hex(serde_json::to_string(&body).unwrap_or_default().as_bytes());
    let mut snap = body;
    snap["snapshot_hash"] = serde_json::json!(hash);
    snap
}

/// Verify a snapshot against database evidence: ids must match the claim,
/// digests must match stored observations, and the hash must recompute.
/// Traceability is established by this check — never asserted.
pub fn verify_snapshot(snapshot: &serde_json::Value, claim_observation_ids: &[Uuid],
                       db_digests: &std::collections::HashMap<Uuid, String>) -> bool {
    verify_snapshot_revision(snapshot, claim_observation_ids, db_digests, None)
}

/// As `verify_snapshot`, additionally requiring the snapshot's claim_revision
/// to equal the review record's claim_revision (review-revision consistency).
pub fn verify_snapshot_revision(snapshot: &serde_json::Value, claim_observation_ids: &[Uuid],
                       db_digests: &std::collections::HashMap<Uuid, String>, review_revision: Option<i32>) -> bool {
    if let Some(rev) = review_revision {
        if snapshot["claim_revision"].as_i64() != Some(rev as i64) { return false; }
    }
    let Some(obs) = snapshot["observations"].as_array() else { return false };
    if obs.len() != claim_observation_ids.len() { return false; }
    for o in obs {
        let (Some(id), Some(digest)) = (o["id"].as_str().and_then(|s| s.parse::<Uuid>().ok()), o["digest"].as_str()) else { return false };
        if !claim_observation_ids.contains(&id) { return false; }
        if db_digests.get(&id).map(String::as_str) != Some(digest) { return false; }
    }
    let mut body = snapshot.clone();
    let stored = body["snapshot_hash"].as_str().unwrap_or("").to_string();
    if let Some(obj) = body.as_object_mut() { obj.remove("snapshot_hash"); }
    digest_hex(serde_json::to_string(&body).unwrap_or_default().as_bytes()) == stored
}

/// Authorized artifact retrieval with integrity verification (Phase 2).
pub async fn get_artifact(pool: &PgPool, engagement_id: Uuid, observation_id: Uuid) -> Result<Vec<u8>> {
    let row: Option<(String,)> = sqlx::query_as("SELECT digest FROM observations WHERE id=$1 AND engagement_id=$2")
        .bind(observation_id).bind(engagement_id).fetch_optional(pool).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let (digest,) = row.ok_or_else(|| HorseError::NotFound("observation not in this engagement".into()))?;
    vault::retrieve(engagement_id, &digest).await
}

/// Authoritative adjudication contract shared by WebUI, TUI, CLI, and API
/// clients. Frontend checks are convenience only; this is the business rule.
pub const MIN_RATIONALE_CHARS: usize = 8;

pub fn validate_rationale(rationale: Option<&str>) -> Result<String> {
    let trimmed = rationale.unwrap_or("").trim();
    if trimmed.chars().count() < MIN_RATIONALE_CHARS {
        return Err(HorseError::Invalid(
            "human rationale is required (at least 8 characters after trimming); generic placeholder text is never substituted".into()));
    }
    Ok(trimmed.to_string())
}

/// Independent adjudication (Table 7). Re-review creates a new revision (§14.1).
/// `expected_revision` is the claim revision the human actually inspected;
/// a mismatch is a conflict, distinct from the database row lock.
pub async fn review_claim(pool: &PgPool, actor: &str, role: Role, claim_id: Uuid, decision: &str,
    rationale: Option<&str>, expected_revision: Option<i32>) -> Result<serde_json::Value> {
    if role != Role::IndependentReviewer {
        return Err(HorseError::Denied("only independent_reviewer may adjudicate claims".into()));
    }
    if !matches!(decision, "confirmed" | "rejected" | "inconclusive") {
        return Err(HorseError::Invalid(format!("invalid disposition: {decision}")));
    }
    let rationale = validate_rationale(rationale)?;
    let expected_revision = expected_revision.ok_or_else(|| HorseError::Invalid(
        "expected_revision is required so the adjudicated claim revision is explicit".into()))?;
    // Transactional adjudication (Phase 3): lock the claim, snapshot the exact
    // evidence digests reviewed, then insert review + update claim atomically.
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let claim_row: Option<(i32, Uuid, Uuid, Vec<Uuid>)> = sqlx::query_as(
        "SELECT revision, engagement_id, requirement_id, observation_ids FROM claims WHERE id=$1 FOR UPDATE")
        .bind(claim_id).fetch_optional(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let (rev, _eng, req_id, obs_ids) = claim_row.ok_or_else(|| HorseError::NotFound("unknown claim".into()))?;
    if expected_revision != rev {
        return Err(HorseError::Conflict(format!(
            "claim revision mismatch: inspected revision {expected_revision} but current revision is {rev}")));
    }
    let obs_rows: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT id, digest, source_id FROM observations WHERE id = ANY($1) ORDER BY id")
        .bind(&obs_ids).fetch_all(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    if obs_rows.len() != obs_ids.len() { return Err(HorseError::Conflict("claim evidence missing".into())); }
    let snapshot = build_snapshot(claim_id, rev, req_id, &obs_rows);
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO reviews(id,claim_id,reviewer_id,decision,rationale,evidence_snapshot,claim_revision) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(id).bind(claim_id).bind(actor).bind(decision).bind(&rationale).bind(&snapshot).bind(rev)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("UPDATE claims SET status=$1, revision=revision+1 WHERE id=$2").bind(decision).bind(claim_id)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    policy::audit_tx(&mut tx, actor, role.as_str(), "review_claim", &claim_id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": id, "claim_id": claim_id, "decision": decision, "reviewed_revision": rev, "claim_revision": rev + 1}))
}

/// JSON report (§5.3) + SARIF export (interchange, not proof of accuracy).
pub async fn build_report(pool: &PgPool, engagement_id: Uuid) -> Result<serde_json::Value> {
    // Latest review per claim only (review-revision consistency): a stale
    // confirmed review must not vouch for a claim whose revision has moved on.
    let findings: Vec<(Uuid, Uuid, String, Vec<Uuid>, String, serde_json::Value, i32)> = sqlx::query_as(
        "SELECT c.id, c.requirement_id, req.req_code, c.observation_ids, r.reviewer_id, r.evidence_snapshot, r.claim_revision FROM claims c \
         JOIN requirements req ON req.id=c.requirement_id \
         JOIN LATERAL (SELECT * FROM reviews WHERE claim_id=c.id ORDER BY claim_revision DESC, created_at DESC LIMIT 1) r ON TRUE \
         WHERE c.engagement_id=$1 AND c.status='confirmed' AND r.decision='confirmed'")
        .bind(engagement_id).fetch_all(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    // Traceability is computed: snapshot + revision verified against DB
    // digests AND the stored vault bytes for every evidence observation.
    let mut confirmed = Vec::new();
    let mut withheld: Vec<serde_json::Value> = Vec::new();
    for (cid, rid, req_code, obs, reviewer, snapshot, rev) in &findings {
        let rows: Vec<(Uuid, String)> = sqlx::query_as("SELECT id, digest FROM observations WHERE id = ANY($1) AND engagement_id=$2")
            .bind(obs).bind(engagement_id).fetch_all(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
        let db: std::collections::HashMap<Uuid, String> = rows.into_iter().collect();
        let mut vault_ok = true;
        for oid in obs { match db.get(oid) { Some(d) if vault::retrieve(engagement_id, d).await.is_ok() => {}, _ => vault_ok = false } }
        let traceable = vault_ok && verify_snapshot_revision(snapshot, obs, &db, Some(*rev));
        let finding = serde_json::json!({
            "claim_id": cid, "requirement_id": rid, "req_code": req_code, "evidence": obs, "reviewer": reviewer,
            "traceable": traceable, "snapshot_hash": snapshot["snapshot_hash"] });
        // Publication requirement (Phase 4.1 P0): a finding whose evidence
        // does not verify is WITHHELD from publication (and from SARIF, which
        // is built from confirmed_findings) -- visible here, never silently dropped.
        if traceable { confirmed.push(finding); } else { withheld.push(finding); }
    }
    let coverage: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT requirement_id,status,reason FROM coverage WHERE engagement_id=$1")
        .bind(engagement_id).fetch_all(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let incomplete_coverage = coverage.iter().any(|(_, s, _)| s == "not_assessed");
    Ok(serde_json::json!({
        "assessment_status": if !withheld.is_empty() { "withheld_evidence" } else if incomplete_coverage { "incomplete_coverage" } else { "complete" },
        "publication": if withheld.is_empty() { "publishable" } else { "blocked_withheld_findings" },
        "engagement_id": engagement_id, "confirmed_findings": confirmed,
        "withheld_findings": withheld.iter().map(|f| serde_json::json!({
            "claim_id": f["claim_id"], "requirement_id": f["requirement_id"],
            "reason": "evidence integrity verification failed (snapshot, revision, or vault bytes)" })).collect::<Vec<_>>(),
        "coverage": coverage.iter().map(|(r,s,why)| serde_json::json!({"requirement_id": r, "status": s, "reason": why})).collect::<Vec<_>>(),
        "limitations": "Black-box observed behavior only; no code-level root cause without supporting material (§5.3). Unassessed/excluded items disclosed, not implied tested."
    }))
}

/// Protected evidence publication (Phase 4): audiences without ExportSarif
/// privilege receive the report structure with evidence identifiers and
/// reviewer identity removed — counts and dispositions remain for triage.
pub fn redact_report(mut report: serde_json::Value, role: Role) -> serde_json::Value {
    if crate::auth::permitted(role, crate::auth::Action::ExportSarif) { return report; }
    if let Some(findings) = report["confirmed_findings"].as_array_mut() {
        for f in findings {
            f["evidence"] = serde_json::json!([]);
            f["reviewer"] = serde_json::json!("[redacted]");
            f["snapshot_hash"] = serde_json::json!("[redacted]");
        }
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshot_verification_detects_tampering() {
        let oid = Uuid::new_v4();
        let digest = digest_hex(b"evidence-bytes");
        let snap = build_snapshot(Uuid::new_v4(), 1, Uuid::new_v4(), &[(oid, digest.clone(), "fixture-1".into())]);
        let db: std::collections::HashMap<Uuid, String> = [(oid, digest)].into_iter().collect();
        assert!(verify_snapshot(&snap, &[oid], &db));
        let mut tampered = snap.clone();
        tampered["observations"][0]["digest"] = serde_json::json!("0".repeat(64));
        assert!(!verify_snapshot(&tampered, &[oid], &db));
        assert!(!verify_snapshot_revision(&snap, &[oid], &db, Some(99)), "stale revision must not verify");
    }
    #[test]
    fn rationale_policy_is_authoritative() {
        assert!(validate_rationale(None).is_err());
        assert!(validate_rationale(Some("")).is_err());
        assert!(validate_rationale(Some("   short")).is_err());
        assert!(validate_rationale(Some("1234567")).is_err());
        assert_eq!(validate_rationale(Some("  sufficient  ")).unwrap(), "sufficient");
    }
    #[test]
    fn report_redaction_by_audience() {
        let report = serde_json::json!({"confirmed_findings": [{"claim_id": "c", "evidence": ["o1"], "reviewer": "rev-1", "snapshot_hash": "abc"}]});
        let redacted = redact_report(report.clone(), Role::AiService);
        assert_eq!(redacted["confirmed_findings"][0]["evidence"], serde_json::json!([]));
        assert_eq!(redacted["confirmed_findings"][0]["reviewer"], "[redacted]");
        let full = redact_report(report, Role::IndependentReviewer);
        assert_eq!(full["confirmed_findings"][0]["reviewer"], "rev-1");
    }
}

pub fn to_sarif(report: &serde_json::Value) -> serde_json::Value {
    let results: Vec<_> = report["confirmed_findings"].as_array().cloned().unwrap_or_default().iter().map(|f| serde_json::json!({
        "ruleId": f["requirement_id"], "level": "error",
        "message": {"text": format!("Confirmed finding {} (reviewer: {})", f["claim_id"], f["reviewer"])},
        "properties": {"evidence": f["evidence"], "claim_id": f["claim_id"]}})).collect();
    serde_json::json!({"version": "2.1.0", "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "runs": [{"tool": {"driver": {"name": "HORSE", "version": "0.1.0"}}, "results": results}]})
}
