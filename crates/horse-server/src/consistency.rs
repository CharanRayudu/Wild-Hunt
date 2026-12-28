//! Canonical state consistency checks (Phase 5A closure).
//! Derived history is authoritative: a record whose stored status disagrees
//! with its latest review/version/run history is a violation, reported —
//! never silently repaired.
use sqlx::PgPool;
use uuid::Uuid;
use crate::error::{HorseError, Result};

fn unavailable(e: sqlx::Error) -> HorseError { HorseError::Unavailable(e.to_string()) }

pub async fn check(pool: &PgPool, engagement_id: Option<Uuid>) -> Result<serde_json::Value> {
    let mut violations: Vec<serde_json::Value> = Vec::new();
    let mut add = |rows: Vec<(String, String)>, kind: &str, v: &mut Vec<serde_json::Value>| {
        for (id, detail) in rows { v.push(serde_json::json!({"kind": kind, "id": id, "detail": detail})); }
    };
    // 1) Claim status must equal its latest review decision (or unreviewed).
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT c.id::text, c.status || ' vs latest review ' || COALESCE(r.decision, 'none') FROM claims c \
         LEFT JOIN LATERAL (SELECT decision FROM reviews WHERE claim_id=c.id ORDER BY claim_revision DESC, created_at DESC LIMIT 1) r ON TRUE \
         WHERE ($1::uuid IS NULL OR c.engagement_id=$1) \
         AND ((r.decision IS NULL AND c.status != 'unreviewed') OR (r.decision IS NOT NULL AND c.status != r.decision))")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    add(rows, "claim_status_vs_latest_review", &mut violations);
    // 2) Coverage semantics (formally defined): `assessed` means the
    // requirement was examined; it does NOT imply a confirmed finding
    // (assessed-with-no-issue is a legitimate, common outcome). The only
    // coverage violation is an assessed item with no assessment record at
    // all: no reason recorded, no claim for the requirement, no run for the
    // engagement. Excluded/not_assessed/inconclusive never require findings.
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT cov.id::text, 'assessed without any assessment record (no reason, claim, or run)' FROM coverage cov \
         WHERE cov.status='assessed' AND ($1::uuid IS NULL OR cov.engagement_id=$1) \
         AND cov.reason IS NULL \
         AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.engagement_id=cov.engagement_id AND c.requirement_id=cov.requirement_id) \
         AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.engagement_id=cov.engagement_id)")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    add(rows, "coverage_assessed_without_record", &mut violations);
    // 3) Knowledge current body/version must match its latest version row.
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT k.id::text, 'item v' || k.version || ' vs history v' || COALESCE(v.version, 0) FROM knowledge_items k \
         LEFT JOIN LATERAL (SELECT version, body FROM knowledge_versions WHERE knowledge_id=k.id ORDER BY version DESC LIMIT 1) v ON TRUE \
         WHERE ($1::uuid IS NULL OR k.engagement_id=$1) AND (v.version IS NULL OR v.version != k.version OR v.body != k.body)")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    add(rows, "knowledge_vs_version_history", &mut violations);
    // 4) Review snapshot hashes must recompute.
    let snaps: Vec<(String, serde_json::Value)> = sqlx::query_as(
        "SELECT r.id::text, r.evidence_snapshot FROM reviews r JOIN claims c ON c.id=r.claim_id \
         WHERE ($1::uuid IS NULL OR c.engagement_id=$1) AND r.evidence_snapshot IS NOT NULL")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    for (id, snap) in snaps {
        let mut body = snap.clone();
        let stored = body["snapshot_hash"].as_str().unwrap_or("").to_string();
        if let Some(o) = body.as_object_mut() { o.remove("snapshot_hash"); }
        if crate::services::digest_hex(serde_json::to_string(&body).unwrap_or_default().as_bytes()) != stored {
            violations.push(serde_json::json!({"kind": "invalid_review_snapshot", "id": id, "detail": "snapshot hash does not recompute"}));
        }
    }
    // 5) Analysis runs: stored status/token fields must be internally sane.
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT id::text, 'token_estimate negative or status unknown: ' || status FROM analysis_runs \
         WHERE ($1::uuid IS NULL OR engagement_id=$1) AND (token_estimate < 0 OR status NOT IN ('completed','incomplete_budget','failed'))")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    add(rows, "analysis_run_state", &mut violations);

    Ok(serde_json::json!({"engagement_id": engagement_id, "violations": violations.clone(),
        "violation_count": violations.len(), "consistent": violations.is_empty()}))
}
