//! Automation *within approved scope* (spec §1/§10.3): routine pre-authorized
//! suites run end-to-end without per-step approval. The policy authority still
//! owns scope and stop/revoke; excluded/unknown scope is never planned, and
//! analysis output remains provisional until independent review.
use sqlx::PgPool;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, models::Role, policy, services};

fn unavailable(e: sqlx::Error) -> HorseError { HorseError::Unavailable(e.to_string()) }

/// Heuristic evidence markers — handling heuristics only, never proof of a finding.
pub const MARKERS: &[&str] = &["stack trace", "sql syntax", "internal error", "debug=true", "traceback"];

pub fn marker_category(summary: &str) -> Option<&'static str> {
    let t = summary.to_lowercase();
    MARKERS.iter().find(|m| t.contains(**m)).copied()
}

/// Cluster key: observations group by (source, marker category) for triage.
pub fn cluster_key(source_id: &str, summary: &str) -> String {
    format!("{}::{}", source_id, marker_category(summary).unwrap_or("no-marker"))
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PlanStep { pub requirement_id: Uuid, pub req_code: String, pub scope_item: String }

/// Coverage planner: only not_assessed requirements on declared-included scope.
pub async fn build_plan(pool: &PgPool, engagement_id: Uuid) -> Result<Vec<PlanStep>> {
    let rows: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT c.requirement_id, r.req_code, s.name FROM coverage c \
         JOIN requirements r ON r.id = c.requirement_id \
         JOIN scope_items s ON s.engagement_id = c.engagement_id AND s.disposition = 'included' \
         WHERE c.engagement_id = $1 AND c.status = 'not_assessed' \
         ORDER BY r.req_code, s.name")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    // Deduplicate by requirement (a requirement may match multiple included items).
    let mut seen = std::collections::HashSet::new();
    Ok(rows.into_iter().filter(|(rid, _, _)| seen.insert(*rid))
        .map(|(requirement_id, req_code, scope_item)| PlanStep { requirement_id, req_code, scope_item }).collect())
}

/// Group unclaimed observations for an engagement by cluster key.
pub async fn cluster_observations(pool: &PgPool, engagement_id: Uuid) -> Result<serde_json::Value> {
    let rows: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT id, source_id, summary FROM observations WHERE engagement_id = $1 ORDER BY source_id, created_at")
        .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
    let mut clusters: std::collections::BTreeMap<String, Vec<Uuid>> = std::collections::BTreeMap::new();
    for (id, source, summary) in rows {
        clusters.entry(cluster_key(&source, summary.as_deref().unwrap_or(""))).or_default().push(id);
    }
    Ok(serde_json::json!(clusters.iter().map(|(k, v)| serde_json::json!({"cluster": k, "observations": v})).collect::<Vec<_>>()))
}

/// Run the plan end-to-end. State: authorized -> running -> completed|incomplete.
/// Analysis auto-files provisional claims for unclaimed, marker-bearing
/// observations; coverage moves to `inconclusive` (evidence awaiting review),
/// never to a confirmed finding. Stopped engagements deny execution.
pub async fn run_automation(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid, profile_ref: &str) -> Result<serde_json::Value> {
    if !matches!(role, Role::Supervisor | Role::Operator | Role::SecurityArchitect) {
        return Err(HorseError::Denied("role may not run approved suites".into()));
    }
    let status: Option<(String,)> = sqlx::query_as("SELECT status FROM engagements WHERE id=$1")
        .bind(engagement_id).fetch_optional(pool).await.map_err(unavailable)?;
    match status { None => return Err(HorseError::NotFound("unknown engagement".into())),
                   Some((s,)) if s == "stopped" => return Err(HorseError::Denied("engagement stopped by supervisor".into())), _ => {} }

    let plan = build_plan(pool, engagement_id).await?;
    let run_id = Uuid::new_v4();
    // Run creation + audit commit atomically (closure).
    let mut tx = pool.begin().await.map_err(unavailable)?;
    sqlx::query("INSERT INTO runs(id,engagement_id,profile_ref,status) VALUES ($1,$2,$3,'running')")
        .bind(run_id).bind(engagement_id).bind(profile_ref).execute(&mut *tx).await.map_err(unavailable)?;
    policy::audit_tx(&mut tx, actor, role.as_str(), "automation_run_start", &run_id.to_string(), "accepted").await?;
    tx.commit().await.map_err(unavailable)?;

    let mut claims_filed = 0usize;
    let mut steps_done = 0usize;
    for step in &plan {
        // Unclaimed observations in this engagement are triage candidates.
        let candidates: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
            "SELECT o.id, o.source_id, o.summary FROM observations o \
             WHERE o.engagement_id=$1 AND NOT EXISTS ( \
               SELECT 1 FROM claims c WHERE c.engagement_id=$1 AND c.observation_ids @> ARRAY[o.id])")
            .bind(engagement_id).fetch_all(pool).await.map_err(unavailable)?;
        let hit: Vec<Uuid> = candidates.iter()
            .filter(|(_, _, s)| marker_category(s.as_deref().unwrap_or("")).is_some())
            .map(|(id, _, _)| *id).collect();
        if !hit.is_empty() {
            services::submit_claim(pool, "analysis-automation", Role::AiService, engagement_id, step.requirement_id,
                &hit, Some("automation: heuristic marker match; competing explanations remain"),
                Some("fixture/debug configuration or expected error handling"), Some("rust-analysis-0.1")).await?;
            claims_filed += 1;
            sqlx::query("UPDATE coverage SET status='inconclusive', reason='evidence collected by approved suite; awaiting independent review', updated_at=now() WHERE engagement_id=$1 AND requirement_id=$2")
                .bind(engagement_id).bind(step.requirement_id).execute(pool).await.map_err(unavailable)?;
        }
        steps_done += 1;
    }
    // Cancellation integrity (closure): final transition is guarded — if a
    // supervisor stop landed during the run, this update must not resurrect
    // the run to completed/incomplete. Final state + audit commit atomically.
    let mut tx = pool.begin().await.map_err(unavailable)?;
    let eng_status: (String,) = sqlx::query_as("SELECT status FROM engagements WHERE id=$1 FOR UPDATE")
        .bind(engagement_id).fetch_one(&mut *tx).await.map_err(unavailable)?;
    let planned_final = if plan.is_empty() || claims_filed == 0 { "incomplete" } else { "completed" };
    let final_status = if eng_status.0 == "stopped" { "stopped" } else { planned_final };
    let updated = sqlx::query("UPDATE runs SET status=$1, ended_at=now() WHERE id=$2 AND status='running'")
        .bind(final_status).bind(run_id).execute(&mut *tx).await.map_err(unavailable)?;
    // rows_affected == 0 means policy stop already terminated the run.
    let final_status = if updated.rows_affected() == 0 { "stopped" } else { final_status };
    policy::audit_tx(&mut tx, actor, role.as_str(), "automation_run_end", &run_id.to_string(), final_status).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(serde_json::json!({"run_id": run_id, "status": final_status, "planned_steps": plan.len(),
                          "steps_processed": steps_done, "provisional_claims_filed": claims_filed,
                          "note": "provisional claims require independent review; no finding is confirmed by automation"}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn markers_and_clusters() {
        assert_eq!(marker_category("500 Internal Error: stack trace"), Some("stack trace"));
        assert_eq!(marker_category("all good"), None);
        assert_eq!(cluster_key("fixture-1", "SQL syntax error"), "fixture-1::sql syntax");
        assert_eq!(cluster_key("fixture-1", "ok"), "fixture-1::no-marker");
    }
}
