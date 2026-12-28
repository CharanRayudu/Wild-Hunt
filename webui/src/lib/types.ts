export interface Session { actor: string; role: string; deployed_engine: string }
export interface Engagement { id: string; fixture_id: string; status: string; policy_revision: number; owner: string }
export interface Claim { id: string; status: string; requirement: string; revision: number }
export interface EngagementStatus { engagement_id: string; observations: number; claims: Claim[]; runs: [string, string, string][]; knowledge_by_status: [string, number][] }
export interface ScopeItem { id: string; name: string; disposition: string; reason: string | null }
export interface CoverageItem { requirement_id: string; req_code: string; status: string; reason: string | null }
export interface Finding { claim_id: string; requirement_id: string; evidence: string[]; reviewer: string; traceable: boolean; snapshot_hash?: string }
export interface Report { engagement_id: string; publication?: string; assessment_status?: string; confirmed_findings: Finding[]; withheld_findings?: { claim_id: string; requirement_id: string; reason: string }[]; coverage: CoverageItem[]; limitations: string }
export interface Observation { id: string; source_id: string; digest: string; sanitization_status: string; summary: string | null }
export interface KnowledgeItem { id: string; title: string; approval_status: string; version: number; approved_by?: string | null; body?: string; provenance_type?: string; source_refs?: string[] }
export interface LlmProvider { name: string; kind: string; base_url: string; api_key_configured: boolean; models: string[]; discovery: string }
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
  get kind() {
    if (this.status === 0) return "offline";
    if (this.status === 401 || this.status === 403) return "denied";
    return "server";
  }
}
