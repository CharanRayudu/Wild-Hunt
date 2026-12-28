import {
  ApiError,
  type AuditEvent,
  type ClaimReview,
  type CoverageItem,
  type Engagement,
  type EngagementStatus,
  type KnowledgeItem,
  type KnowledgeVersion,
  type LlmProvider,
  type LlmSelection,
  type Observation,
  type ObservationDetail,
  type PageEnvelope,
  type Report,
  type ScopeItem,
  type Session,
} from "./types";

// Same-origin API: dev/preview proxy `/api`, or served by the backend itself.
// Absolute override only for explicitly configured deployments, never a secret.
export const API_BASE = (import.meta.env.VITE_HORSE_API as string | undefined) ?? "/api";

export function getToken(): string | null {
  return sessionStorage.getItem("horse.token");
}
export function setToken(t: string | null) {
  if (t) sessionStorage.setItem("horse.token", t);
  else sessionStorage.removeItem("horse.token");
}

type InvalidSessionListener = (reason: string) => void;
const invalidListeners = new Set<InvalidSessionListener>();
export function onSessionInvalidated(fn: InvalidSessionListener): () => void {
  invalidListeners.add(fn);
  return () => { invalidListeners.delete(fn); };
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function req<T>(path: string, init: RequestInit = {}, opts: { notifyOnUnauth?: boolean } = {}): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(0, "Backend service is unreachable.");
  }
  if (!resp.ok) {
    let detail = resp.statusText;
    try {
      const j = await resp.json();
      detail = j.detail ?? j.error ?? detail;
    } catch {
      /* keep status text */
    }
    const err = new ApiError(resp.status, detail);
    if (opts.notifyOnUnauth !== false && err.kind === "unauthenticated" && getToken()) {
      for (const fn of invalidListeners) fn(detail);
    }
    throw err;
  }
  return resp.json() as Promise<T>;
}

/** Normalize either a paginated envelope or a bare array (legacy mock safety). */
function toPage<T>(raw: PageEnvelope<T> | T[], limit: number, offset: number): PageEnvelope<T> {
  if (Array.isArray(raw)) {
    return { items: raw, total: raw.length, limit, offset, has_more: false, truncated: false };
  }
  return raw;
}

export const api = {
  raw: req,
  health: () => req<{ status: string }>("/health", {}, { notifyOnUnauth: false }),
  session: (notify = true) => req<Session>("/session", {}, { notifyOnUnauth: notify }),
  engagements: async (limit = 50, offset = 0) =>
    toPage(await req<PageEnvelope<Engagement> | Engagement[]>(`/engagements/list${qs({ limit, offset })}`), limit, offset),
  createEngagement: (fixture_id: string) =>
    req<Engagement>("/engagements", { method: "POST", body: JSON.stringify({ fixture_id }) }),
  status: (id: string) => req<EngagementStatus>(`/engagements/${id}/status`),
  scope: (id: string) => req<{ engagement_id: string; items: ScopeItem[] }>(`/engagements/${id}/scope`),
  coverage: (id: string) => req<CoverageItem[]>(`/engagements/${id}/coverage-list`),
  report: (id: string, format: "json" | "sarif" = "json") => req<Report>(`/reports/${id}?format=${format}`),
  observations: async (id: string, limit = 50, offset = 0) =>
    toPage(await req<PageEnvelope<Observation> | Observation[]>(`/engagements/${id}/observations${qs({ limit, offset })}`), limit, offset),
  redacted: (obsId: string, engId: string) =>
    req<ObservationDetail>(`/observations/${obsId}/redacted?engagement_id=${engId}`),
  claimReviews: (claimId: string) => req<{ claim_id: string; reviews: ClaimReview[] }>(`/claims/${claimId}/reviews`),
  review: (claimId: string, decision: string, rationale: string, expectedRevision: number) =>
    req(`/claims/${claimId}/reviews`, { method: "POST", body: JSON.stringify({ decision, rationale, expected_revision: expectedRevision }) }),
  knowledgeAll: (id: string) => req<KnowledgeItem[]>(`/engagements/${id}/knowledge/all`),
  knowledgeApproved: (id: string) => req<KnowledgeItem[]>(`/engagements/${id}/knowledge`),
  approveKnowledge: (id: string) => req(`/knowledge/${id}/approve`, { method: "POST" }),
  revokeKnowledge: (id: string, reason: string) =>
    req(`/knowledge/${id}/revoke`, { method: "POST", body: JSON.stringify({ body: "", reason }) }),
  knowledgeVersions: (id: string) => req<KnowledgeVersion[]>(`/knowledge/${id}/versions`),
  analysis: (id: string) => req(`/engagements/${id}/analysis`),
  runAnalysis: (id: string) => req(`/engagements/${id}/analysis`, { method: "POST" }),
  consistency: (id: string) => req(`/engagements/${id}/consistency`),
  stop: (id: string) => req(`/engagements/${id}/stop`, { method: "POST" }),
  audit: async (limit = 50, offset = 0) =>
    toPage(await req<PageEnvelope<AuditEvent> | AuditEvent[]>(`/audit${qs({ limit, offset })}`), limit, offset),
  llmProviders: () =>
    req<{ providers: LlmProvider[]; selected: LlmSelection | null; deployed_default: string; note: string }>("/llm/providers"),
  llmSelection: (selection: LlmSelection) =>
    req("/llm/selection", { method: "POST", body: JSON.stringify(selection) }),
};
