//! Policy authority — the ONLY component that changes authorization (ADR-003).
//! Model output, application responses or inferred relationships cannot confer
//! authority (§10.2). Revocation is preventive and independent of console/model (ADR-009).
use sqlx::PgPool;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, models::Role};

pub async fn audit(pool: &PgPool, actor: &str, role: &str, op: &str, object_id: &str, outcome: &str) -> Result<()> {
    sqlx::query("INSERT INTO audit_events(id,actor,role,operation,object_id,outcome,correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(Uuid::new_v4()).bind(actor).bind(role).bind(op).bind(object_id).bind(outcome).bind(Uuid::new_v4())
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(())
}

pub async fn create_engagement(pool: &PgPool, actor: &str, role: Role, fixture_id: &str) -> Result<serde_json::Value> {
    if !matches!(role, Role::SecurityArchitect | Role::ApplicationOwner | Role::Supervisor) {
        return Err(HorseError::Denied("role may not create engagements".into()));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO engagements(id,owner,fixture_id) VALUES ($1,$2,$3)")
        .bind(id).bind(actor).bind(fixture_id).execute(pool).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit(pool, actor, role.as_str(), "create_engagement", &id.to_string(), "accepted").await?;
    Ok(serde_json::json!({"id": id, "fixture_id": fixture_id, "policy_revision": 1, "status": "authorized"}))
}

pub async fn set_scope(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid, name: &str, disposition: &str, reason: Option<&str>) -> Result<serde_json::Value> {
    if !matches!(role, Role::SecurityArchitect | Role::ApplicationOwner) {
        audit(pool, actor, role.as_str(), "set_scope", &engagement_id.to_string(), "denied").await.ok();
        return Err(HorseError::Denied("only security_architect/application_owner change scope".into()));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO scope_items(id,engagement_id,name,disposition,reason,policy_revision) SELECT $1,$2,$3,$4,$5,policy_revision FROM engagements WHERE id=$2")
        .bind(id).bind(engagement_id).bind(name).bind(disposition).bind(reason)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit(pool, actor, role.as_str(), "set_scope", &id.to_string(), "accepted").await?;
    Ok(serde_json::json!({"id": id, "disposition": disposition}))
}

/// Default-deny: only explicit `included` scope under a live (non-stopped) engagement authorizes work.
pub async fn check_authorized(pool: &PgPool, engagement_id: Uuid, scope_name: &str) -> Result<bool> {
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT s.disposition FROM scope_items s JOIN engagements e ON e.id=s.engagement_id \
         WHERE s.engagement_id=$1 AND s.name=$2 AND e.status NOT IN ('stopped','revoked') \
         ORDER BY s.policy_revision DESC LIMIT 1")
        .bind(engagement_id).bind(scope_name).fetch_optional(pool).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(matches!(row, Some((d,)) if d == "included"))
}

/// Supervisor stop, enforced here — never report stopped as completed (§14).
pub async fn stop(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid) -> Result<serde_json::Value> {
    if !matches!(role, Role::Supervisor | Role::SecurityArchitect) {
        return Err(HorseError::Denied("only supervisor/security_architect may stop".into()));
    }
    sqlx::query("UPDATE engagements SET status='stopped', stopped_at=now() WHERE id=$1").bind(engagement_id)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("UPDATE runs SET status='stopped', ended_at=now() WHERE engagement_id=$1 AND status='running'").bind(engagement_id)
        .execute(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit(pool, actor, role.as_str(), "stop", &engagement_id.to_string(), "accepted").await?;
    let status: (String,) = sqlx::query_as("SELECT status FROM engagements WHERE id=$1").bind(engagement_id)
        .fetch_one(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": engagement_id, "status": status.0, "confirmed": status.0 == "stopped"}))
}
