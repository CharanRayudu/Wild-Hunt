export interface PageEnvelope<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  truncated: boolean;
}

export interface Session {
  actor: string;
  role: string;
  deployed_engine: string;
}

export interface Engagement {
  id: string;
  fixture_id: string;
  status: string;
  policy_revision: number;
  owner: string;
}

export interface Claim {
  id: string;
  status: string;
  requirement: string;
  revision: number;
  requirement_id?: string;
  observation_ids?: string[];
  uncertainty?: string | null;
  alternative_explanation?: string | null;
  source?: string | null;
  model_version?: string | null;
  created_at?: string;
}

export interface ClaimReview {
  id: string;
  reviewer_id: string;
  decision: string;
  rationale: string | null;
  claim_revision: number;
  snapshot_hash: string | null;
  created_at: string;
}

export interface EngagementStatus {
  engagement_id: string;
  observations: number;
  claims: Claim[];
  runs: [string, string, string][];
  knowledge_by_status: [string, number][];
}

export interface ScopeItem {
  id: string;
  name: string;
  disposition: string;
  reason: string | null;
  policy_revision?: number;
  expires_at?: string | null;
}

export interface CoverageItem {
  requirement_id: string;
  req_code: string;
  status: string;
  reason: string | null;
}

export interface Finding {
  claim_id: string;
  requirement_id: string;
  req_code?: string;
  evidence: string[];
  reviewer: string;
  traceable: boolean;
  snapshot_hash?: string;
}

export interface Report {
  engagement_id: string;
  publication?: string;
  assessment_status?: string;
  confirmed_findings: Finding[];
  withheld_findings?: { claim_id: string; requirement_id: string; reason: string }[];
  coverage: CoverageItem[];
  limitations: string;
}

export interface Observation {
  id: string;
  source_id: string;
  digest: string;
  sanitization_status: string;
  summary: string | null;
  fixture_revision?: string | null;
  suite_version?: string | null;
  artifact_ref?: string | null;
  created_at?: string;
}

export interface ObservationDetail {
  id: string;
  source_id: string;
  digest: string;
  summary: string | null;
  sanitization_status: string;
  artifact_ref: string | null;
  fixture_revision: string | null;
  suite_version: string | null;
  created_at: string;
  content: string;
  integrity_status: "verified" | "unavailable" | "integrity_failure" | "verification_pending" | "expired";
  integrity_verified: boolean;
  evidence_disposition: string;
  disposition_reason: string | null;
  associated_claims: { id: string; status: string; requirement: string; revision: number }[];
}

export interface KnowledgeItem {
  id: string;
  title: string;
  approval_status: string;
  version: number;
  approved_by?: string | null;
  body?: string;
  provenance_type?: string;
  source_refs?: string[];
}

export interface KnowledgeVersion {
  version: number;
  body: string;
  changed_by: string;
  change_reason: string | null;
  source_refs: string[];
  approval_status_at_version: string | null;
  created_at: string;
}

export interface AuditEvent {
  id: string;
  actor: string;
  role: string | null;
  operation: string;
  object_id: string | null;
  outcome: string;
  created_at: string;
}

export interface LlmProvider {
  name: string;
  kind: string;
  base_url: string;
  api_key_configured: boolean;
  models: string[];
  discovery: string;
}

export interface LlmSelection {
  provider: string;
  model: string;
}

export type ApiErrorKind = "offline" | "unauthenticated" | "denied" | "not_found" | "conflict" | "invalid" | "server";

const AUTH_CREDENTIAL_MESSAGES = [
  "invalid bearer token",
  "bearer token required",
  "authentication required",
];

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
  get kind(): ApiErrorKind {
    if (this.status === 0) return "offline";
    if (this.status === 401) return "unauthenticated";
    if (this.status === 403) {
      const lower = this.message.toLowerCase();
      if (AUTH_CREDENTIAL_MESSAGES.some((m) => lower.includes(m))) return "unauthenticated";
      return "denied";
    }
    if (this.status === 404) return "not_found";
    if (this.status === 409) return "conflict";
    if (this.status === 422) return "invalid";
    return "server";
  }
}
