import { ApiError, type Engagement, type EngagementStatus, type KnowledgeItem, type LlmProvider, type Observation, type Report, type ScopeItem, type CoverageItem, type Session } from "./types";

// Same-origin API: dev/preview proxy `/api`, or served by the backend itself.
// Absolute override only for explicitly configured deployments, never a secret.
export const API_BASE = (import.meta.env.VITE_HORSE_API as string | undefined) ?? "/api";

export function getToken(): string | null { return sessionStorage.getItem("horse.token"); }
export function setToken(t: string | null) { t ? sessionStorage.setItem("horse.token", t) : sessionStorage.removeItem("horse.token"); }

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}), ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Backend unreachable");
  }
  if (!resp.ok) {
    let detail = resp.statusText;
    try { const j = await resp.json(); detail = j.detail ?? j.error ?? detail; } catch { /* keep status text */ }
    throw new ApiError(resp.status, detail);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  // raw fetch for non-API/mock intercept paths used by browser tests
  raw: req,
  health: () => req<{ status: string }>("/health"),
  session: () => req<Session>("/session"),
  engagements: () => req<Engagement[]>("/engagements/list"),
  createEngagement: (fixture_id: string) => req<Engagement>("/engagements", { method: "POST", body: JSON.stringify({ fixture_id }) }),
  status: (id: string) => req<EngagementStatus>(`/engagements/${id}/status`),
  scope: (id: string) => req<{ items: ScopeItem[] }>(`/engagements/${id}/scope`),
  coverage: (id: string) => req<CoverageItem[]>(`/engagements/${id}/coverage-list`),
  report: (id: string, format: "json" | "sarif" = "json") => req<Report>(`/reports/${id}?format=${format}`),
  observations: (id: string) => req<Observation[]>(`/engagements/${id}/observations`),
  redacted: (obsId: string, engId: string) => req(`/observations/${obsId}/redacted?engagement_id=${engId}`),
  review: (claimId: string, decision: string, rationale: string) =>
    req(`/claims/${claimId}/reviews`, { method: "POST", body: JSON.stringify({ decision, rationale }) }),
  knowledgeAll: (id: string) => req<KnowledgeItem[]>(`/engagements/${id}/knowledge/all`),
  knowledgeApproved: (id: string) => req<KnowledgeItem[]>(`/engagements/${id}/knowledge`),
  approveKnowledge: (id: string) => req(`/knowledge/${id}/approve`, { method: "POST" }),
  revokeKnowledge: (id: string, reason: string) => req(`/knowledge/${id}/revoke`, { method: "POST", body: JSON.stringify({ body: "", reason }) }),
  knowledgeVersions: (id: string) => req(`/knowledge/${id}/versions`),
  analysis: (id: string) => req(`/engagements/${id}/analysis`),
  runAnalysis: (id: string) => req(`/engagements/${id}/analysis`, { method: "POST" }),
  consistency: (id: string) => req(`/engagements/${id}/consistency`),
  stop: (id: string) => req(`/engagements/${id}/stop`, { method: "POST" }),
  audit: () => req<[string, string, string | null, string][]>("/audit"),
  llmProviders: () => req<{ providers: LlmProvider[]; selected: { provider: string; model: string } | null; deployed_default: string; note: string }>("/llm/providers"),
  llmSelection: (provider: string, model: string) => req("/llm/selection", { method: "POST", body: JSON.stringify({ provider, model }) }),
};
