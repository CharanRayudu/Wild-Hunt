// Client-side UX role-awareness helpers mirroring crates/horse-server/src/auth.rs.
// UX ONLY: server-side authorization is the authoritative security boundary.

export function canViewAudit(role?: string | null): boolean {
  return role === "security_architect" || role === "supervisor";
}

export function canAdjudicateClaims(role?: string | null): boolean {
  return role === "independent_reviewer";
}

export function canSuperviseKnowledge(role?: string | null): boolean {
  return role === "independent_reviewer" || role === "supervisor" || role === "security_architect";
}

export function canApproveKnowledge(role?: string | null): boolean {
  return role === "independent_reviewer" || role === "security_architect";
}

export function canRevokeKnowledge(role?: string | null): boolean {
  return role === "independent_reviewer" || role === "security_architect" || role === "supervisor";
}

export function canSelectLlm(role?: string | null): boolean {
  return role === "supervisor" || role === "security_architect";
}

export function canExportSarif(role?: string | null): boolean {
  return role === "security_architect" || role === "supervisor" || role === "independent_reviewer" || role === "application_owner";
}

export function canRetrieveArtifact(role?: string | null): boolean {
  return role === "independent_reviewer" || role === "operator" || role === "supervisor" || role === "security_architect" || role === "application_owner";
}

export function isOversightRole(role?: string | null): boolean {
  return role === "security_architect" || role === "supervisor" || role === "independent_reviewer";
}
