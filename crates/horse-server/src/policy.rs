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

/// Audit inside the caller's transaction (closure): the audit record commits
/// or rolls back together with the operation it describes — never post-commit.
pub async fn audit_tx(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, actor: &str, role: &str, op: &str, object_id: &str, outcome: &str) -> Result<()> {
    sqlx::query("INSERT INTO audit_events(id,actor,role,operation,object_id,outcome,correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(Uuid::new_v4()).bind(actor).bind(role).bind(op).bind(object_id).bind(outcome).bind(Uuid::new_v4())
        .execute(&mut **tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(())
}

pub async fn create_engagement(pool: &PgPool, actor: &str, role: Role, fixture_id: &str) -> Result<serde_json::Value> {
    if !matches!(role, Role::SecurityArchitect | Role::ApplicationOwner | Role::Supervisor) {
        return Err(HorseError::Denied("role may not create engagements".into()));
    }
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("INSERT INTO engagements(id,owner,fixture_id) VALUES ($1,$2,$3)")
        .bind(id).bind(actor).bind(fixture_id).execute(&mut *tx).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("INSERT INTO engagement_members(engagement_id,actor,engagement_role) VALUES ($1,$2,$3)")
        .bind(id).bind(actor).bind(role.as_str()).execute(&mut *tx).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit_tx(&mut tx, actor, role.as_str(), "create_engagement", &id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": id, "fixture_id": fixture_id, "policy_revision": 1, "status": "authorized"}))
}

pub async fn set_scope(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid, name: &str, disposition: &str, reason: Option<&str>, expires_at: Option<&str>) -> Result<serde_json::Value> {
    if !matches!(role, Role::SecurityArchitect | Role::ApplicationOwner) {
        audit(pool, actor, role.as_str(), "set_scope", &engagement_id.to_string(), "denied").await.ok();
        return Err(HorseError::Denied("only security_architect/application_owner change scope".into()));
    }
    // Versioned scope (Phase 1): every change bumps the engagement policy
    // revision inside one transaction; prior scope rows are immutable history.
    let id = Uuid::new_v4();
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let revision: (i32,) = sqlx::query_as("UPDATE engagements SET policy_revision = policy_revision + 1 WHERE id=$1 RETURNING policy_revision")
        .bind(engagement_id).fetch_optional(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?
        .ok_or_else(|| HorseError::NotFound("unknown engagement".into()))?;
    let expires: Option<chrono::DateTime<chrono::Utc>> = expires_at
        .map(|s| chrono::DateTime::parse_from_rfc3339(s).map(|d| d.with_timezone(&chrono::Utc)))
        .transpose().map_err(|_| HorseError::Invalid("expires_at must be RFC3339".into()))?;
    sqlx::query("INSERT INTO scope_items(id,engagement_id,name,disposition,reason,policy_revision,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)")
        .bind(id).bind(engagement_id).bind(name).bind(disposition).bind(reason).bind(revision.0).bind(expires)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit_tx(&mut tx, actor, role.as_str(), "set_scope", &id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": id, "disposition": disposition, "policy_revision": revision.0}))
}

/// Engagement-level access (Phase 1): oversight roles (architect, supervisor,
/// independent reviewer) may access any engagement; all other principals must
/// be engagement members. Enforced server-side, independent of the frontend.
pub async fn check_access(pool: &PgPool, engagement_id: Uuid, actor: &str, role: Role) -> Result<bool> {
    if matches!(role, Role::SecurityArchitect | Role::Supervisor | Role::IndependentReviewer) { return Ok(true); }
    let n: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM engagement_members WHERE engagement_id=$1 AND actor=$2")
        .bind(engagement_id).bind(actor).fetch_one(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(n.0 > 0)
}

pub async fn add_member(pool: &PgPool, actor: &str, role: Role, engagement_id: Uuid, member_actor: &str, member_role: &str) -> Result<serde_json::Value> {
    if !matches!(role, Role::SecurityArchitect | Role::Supervisor | Role::ApplicationOwner) {
        return Err(HorseError::Denied("role may not manage engagement members".into()));
    }
    if !check_access(pool, engagement_id, actor, role).await? {
        return Err(HorseError::Denied("not an engagement member".into()));
    }
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("INSERT INTO engagement_members(engagement_id,actor,engagement_role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING")
        .bind(engagement_id).bind(member_actor).bind(member_role).execute(&mut *tx).await
        .map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit_tx(&mut tx, actor, role.as_str(), "add_member", &engagement_id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"engagement_id": engagement_id, "actor": member_actor, "engagement_role": member_role}))
}

/// Default-deny: only explicit `included` scope under a live (non-stopped) engagement authorizes work.
pub async fn check_authorized(pool: &PgPool, engagement_id: Uuid, scope_name: &str) -> Result<bool> {
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT s.disposition FROM scope_items s JOIN engagements e ON e.id=s.engagement_id \
         WHERE s.engagement_id=$1 AND s.name=$2 AND e.status NOT IN ('stopped','revoked') \
         AND (s.expires_at IS NULL OR s.expires_at > now()) AND (e.expires_at IS NULL OR e.expires_at > now()) \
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
    // Transactional stop (Phase 3): engagement + running runs change atomically.
    let mut tx = pool.begin().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("UPDATE engagements SET status='stopped', stopped_at=now() WHERE id=$1").bind(engagement_id)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    sqlx::query("UPDATE runs SET status='stopped', ended_at=now() WHERE engagement_id=$1 AND status='running'").bind(engagement_id)
        .execute(&mut *tx).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    audit_tx(&mut tx, actor, role.as_str(), "stop", &engagement_id.to_string(), "accepted").await?;
    tx.commit().await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    let status: (String,) = sqlx::query_as("SELECT status FROM engagements WHERE id=$1").bind(engagement_id)
        .fetch_one(pool).await.map_err(|e| HorseError::Unavailable(e.to_string()))?;
    Ok(serde_json::json!({"id": engagement_id, "status": status.0, "confirmed": status.0 == "stopped"}))
}
