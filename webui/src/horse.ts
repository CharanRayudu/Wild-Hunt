// HORSE WebUI (§15: accessible evidence comparison, role-aware navigation,
// dashboard, multi-user review, export). Shares the canonical Rust API —
// the UI is replaceable and is NOT a security boundary.
const API = import.meta.env.VITE_HORSE_API ?? "http://127.0.0.1:8000";

export interface Report {
  engagement_id: string;
  confirmed_findings: { claim_id: string; requirement_id: string; evidence: string[]; reviewer: string; traceable: boolean }[];
  coverage: { requirement_id: string; status: string; reason: string | null }[];
  limitations: string;
}

// Phase 1: when VITE_HORSE_TOKEN is set, identity/role come from the bearer
// credential server-side. The role argument is only a dev-fallback hint.
const TOKEN = import.meta.env.VITE_HORSE_TOKEN as string | undefined;
const headers = (role: string) => ({
  "Content-Type": "application/json",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
  "X-HORSE-Actor": "webui-operator",
  "X-HORSE-Role": role,
});

export async function getReport(engagementId: string, format: "json" | "sarif" = "json"): Promise<Report> {
  const r = await fetch(`${API}/reports/${engagementId}?format=${format}`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`report failed: ${r.status}`);
  return r.json();
}

export async function getStatus(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/status`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`status failed: ${r.status}`);
  return r.json();
}

/** Independent adjudication — server enforces independent_reviewer role (Table 7/8). */
export async function reviewClaim(claimId: string, decision: "confirmed" | "rejected" | "inconclusive", rationale: string) {
  const r = await fetch(`${API}/claims/${claimId}/reviews`, {
    method: "POST", headers: headers("independent_reviewer"),
    body: JSON.stringify({ decision, rationale }),
  });
  if (!r.ok) throw new Error(`review failed: ${r.status} (denied/invalid/conflict are distinct, §14)`);
  return r.json();
}

/** Coverage plan: only not_assessed requirements on included scope. */
export async function getPlan(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/plan`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`plan failed: ${r.status}`);
  return r.json();
}

/** Run the approved suite end-to-end. Claims filed stay provisional. */
export async function runAutomation(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/automation/run`, {
    method: "POST", headers: headers("supervisor"),
    body: JSON.stringify({ profile_ref: "pilot-suite-1" }),
  });
  if (!r.ok) throw new Error(`automation run failed: ${r.status}`);
  return r.json();
}

export async function getClusters(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/clusters`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`clusters failed: ${r.status}`);
  return r.json();
}

/** Phase 5A supervision: governed knowledge + offline analysis visibility. */
export async function getKnowledge(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/knowledge`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`knowledge failed: ${r.status}`);
  return r.json();
}
export async function runOfflineAnalysis(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/analysis`, {
    method: "POST", headers: headers("supervisor") });
  if (!r.ok) throw new Error(`analysis failed: ${r.status}`);
  return r.json();
}
export async function getAnalysis(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/analysis`, { headers: headers("operator") });
  if (!r.ok) throw new Error(`analysis list failed: ${r.status}`);
  return r.json();
}
export async function approveKnowledge(knowledgeId: string) {
  const r = await fetch(`${API}/knowledge/${knowledgeId}/approve`, {
    method: "POST", headers: headers("independent_reviewer") });
  if (!r.ok) throw new Error(`approve failed: ${r.status}`);
  return r.json();
}
export async function revokeKnowledge(knowledgeId: string, reason: string) {
  const r = await fetch(`${API}/knowledge/${knowledgeId}/revoke`, {
    method: "POST", headers: headers("supervisor"), body: JSON.stringify({ body: "", reason }) });
  if (!r.ok) throw new Error(`revoke failed: ${r.status}`);
  return r.json();
}

export async function getAllKnowledge(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/knowledge/all`, { headers: headers("supervisor") });
  if (!r.ok) throw new Error(`knowledge supervision failed: ${r.status}`);
  return r.json();
}
export async function getKnowledgeVersions(knowledgeId: string) {
  const r = await fetch(`${API}/knowledge/${knowledgeId}/versions`, { headers: headers("supervisor") });
  if (!r.ok) throw new Error(`versions failed: ${r.status}`);
  return r.json();
}
export async function getKnowledgeInterpretations(knowledgeId: string) {
  const r = await fetch(`${API}/knowledge/${knowledgeId}/interpretations`, { headers: headers("supervisor") });
  if (!r.ok) throw new Error(`knowledge interpretations failed: ${r.status}`);
  return r.json();
}

export interface LlmProvider { name: string; kind: string; base_url: string; api_key_configured: boolean; models: string[]; discovery: string }
export async function getLlmProviders(): Promise<{ providers: LlmProvider[]; selected: { provider: string; model: string } | null; deployed_default: string; note: string }> {
  const r = await fetch(`${API}/llm/providers`, { headers: headers("supervisor") });
  if (!r.ok) throw new Error(`llm providers failed: ${r.status}`);
  return r.json();
}
export async function setLlmSelection(provider: string, model: string) {
  const r = await fetch(`${API}/llm/selection`, {
    method: "POST", headers: headers("supervisor"), body: JSON.stringify({ provider, model }) });
  if (!r.ok) throw new Error(`llm selection failed: ${r.status}`);
  return r.json();
}

export async function stopEngagement(engagementId: string) {
  const r = await fetch(`${API}/engagements/${engagementId}/stop`, {
    method: "POST", headers: headers("supervisor"),
  });
  if (!r.ok) throw new Error(`stop failed: ${r.status}`);
  return r.json();
}
