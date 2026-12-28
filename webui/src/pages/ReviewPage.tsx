import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CheckCircle2, HelpCircle, Lock, XCircle } from "lucide-react";
import { api } from "../lib/api";
import { useAuth, useEngagement } from "../lib/auth";
import { canAdjudicateClaims } from "../lib/permissions";
import { statusTone } from "../lib/status";
import { Badge, Button, Card, Mono, Textarea } from "../components/ui/primitives";
import { Empty, ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { IntegrityBadge } from "../components/IntegrityBadge";
import { PageHeader } from "../components/PageHeader";
import type { Claim } from "../lib/types";

const MIN_RATIONALE_LEN = 8;

export function ReviewPage() {
  const { engagementId } = useEngagement();
  const { session } = useAuth();
  const qc = useQueryClient();

  const status = useQuery({
    queryKey: ["status", engagementId],
    queryFn: () => api.status(engagementId!),
    enabled: !!engagementId,
    retry: false,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Claim-specific rationale drafts — never shared across claims, never auto-filled.
  const [rationales, setRationales] = useState<Record<string, string>>({});
  // Revision the reviewer actually inspected, distinct from a later refresh.
  const [inspectedRevisions, setInspectedRevisions] = useState<Record<string, number>>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const claims = status.data?.claims ?? [];
  useEffect(() => {
    if (claims.length === 0) {
      setSelectedId(null);
    } else if (!selectedId || !claims.some((c) => c.id === selectedId)) {
      const firstPending = claims.find((c) => c.status === "unreviewed") ?? claims[0];
      setSelectedId(firstPending.id);
    }
  }, [claims, selectedId]);

  const selectedClaim: Claim | null = claims.find((c) => c.id === selectedId) ?? null;
  useEffect(() => {
    if (!selectedClaim) return;
    setInspectedRevisions((prev) =>
      prev[selectedClaim.id] === undefined ? { ...prev, [selectedClaim.id]: selectedClaim.revision } : prev
    );
  }, [selectedClaim]);
  const inspectedRevision = selectedClaim ? (inspectedRevisions[selectedClaim.id] ?? selectedClaim.revision) : null;
  const revisionChanged = !!selectedClaim && inspectedRevision !== null && selectedClaim.revision !== inspectedRevision;

  const reviewsQuery = useQuery({
    queryKey: ["claim-reviews", selectedClaim?.id],
    queryFn: () => api.claimReviews(selectedClaim!.id),
    enabled: !!selectedClaim,
    retry: false,
  });

  const evidenceIds = selectedClaim?.observation_ids ?? [];
  const evidenceQueries = useQueries({
    queries: evidenceIds.map((oid) => ({
      queryKey: ["redacted", oid, engagementId],
      queryFn: () => api.redacted(oid, engagementId!),
      enabled: !!engagementId && !!selectedClaim,
      retry: false,
    })),
  });

  const reviewerAllowed = canAdjudicateClaims(session?.role);
  const currentRationale = selectedClaim ? (rationales[selectedClaim.id] ?? "") : "";

  const submitReview = useMutation({
    mutationFn: (v: { id: string; decision: string; rationale: string; expectedRevision: number }) =>
      api.review(v.id, v.decision, v.rationale, v.expectedRevision),
    onSuccess: (_data, vars) => {
      setFeedback({ kind: "ok", text: `Decision recorded (${vars.decision}) for claim ${vars.id.slice(0, 8)}… at inspected revision ${vars.expectedRevision}.` });
      setValidationError(null);
      setRationales((prev) => ({ ...prev, [vars.id]: "" }));
      setInspectedRevisions((prev) => {
        const next = { ...prev };
        delete next[vars.id];
        return next;
      });
      qc.invalidateQueries({ queryKey: ["status", engagementId] });
      qc.invalidateQueries({ queryKey: ["report", engagementId] });
      qc.invalidateQueries({ queryKey: ["claim-reviews", vars.id] });
    },
    onError: (e) => {
      setFeedback({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    },
  });

  function handleAdjudicate(decision: "confirmed" | "rejected" | "inconclusive") {
    if (!selectedClaim || inspectedRevision === null) return;
    if (revisionChanged) {
      setValidationError(`This claim is now at revision ${selectedClaim.revision}. You inspected revision ${inspectedRevision}. Re-inspect the current revision before adjudicating.`);
      return;
    }
    const trimmed = currentRationale.trim();
    if (trimmed.length < MIN_RATIONALE_LEN) {
      setValidationError(`Explicit human rationale is required (at least ${MIN_RATIONALE_LEN} characters). Generic placeholder text is never substituted.`);
      return;
    }
    setValidationError(null);
    setFeedback(null);
    submitReview.mutate({ id: selectedClaim.id, decision, rationale: trimmed, expectedRevision: inspectedRevision });
  }

  if (!engagementId) return <NeedEngagement />;
  if (status.isLoading) return <Loading label="Loading review queue" />;
  if (status.isError) return <ErrorView error={status.error} onRetry={() => status.refetch()} />;

  return (
    <div>
      <PageHeader
        title="Independent Review Workbench"
        subtitle="Inspect supporting evidence, verify integrity, review prior revisions, and record an accountable human adjudication."
      />

      {!reviewerAllowed && (
        <Card className="mb-4 border-amber-800/70" role="status">
          <div className="flex items-start gap-2 text-sm text-amber-200">
            <Lock size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Read-only mode for role <span className="font-mono text-xs">{session?.role ?? "unverified"}</span></p>
              <p className="mt-0.5 text-xs text-slate-300">
                Only an <span className="font-mono">independent_reviewer</span> principal may adjudicate claims. Server-side authorization enforces this boundary.
              </p>
            </div>
          </div>
        </Card>
      )}

      {claims.length === 0 ? (
        <Empty
          title="No claims in review queue"
          hint="Provisional claims submitted for this engagement will appear here for independent adjudication."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left pane: selectable review queue */}
          <section aria-label="Review queue" className="space-y-2 lg:col-span-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Review queue ({claims.length})</h2>
              <span className="text-xs text-slate-400">
                {claims.filter((c) => c.status === "unreviewed").length} provisional
              </span>
            </div>
            <div className="space-y-2" role="listbox" aria-label="Claims queue">
              {claims.map((c) => {
                const isSelected = c.id === selectedClaim?.id;
                const isProvisional = c.status === "unreviewed";
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setSelectedId(c.id);
                      setInspectedRevisions((prev) => ({ ...prev, [c.id]: c.revision }));
                      setValidationError(null);
                      setFeedback(null);
                    }}
                    className={`w-full rounded-lg border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-accent-500 ${
                      isSelected
                        ? "border-accent-500 bg-graphite-850"
                        : "border-slate-700/70 bg-graphite-900 hover:bg-graphite-850/70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-100">{c.requirement}</span>
                      <Badge tone={statusTone(c.status)}>{isProvisional ? "Provisional" : c.status}</Badge>
                    </div>
                    <p className="mt-1 font-mono text-xs text-slate-400">{c.id.slice(0, 18)}…</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Rev {c.revision} · {c.observation_ids?.length ?? 0} evidence item{(c.observation_ids?.length ?? 0) === 1 ? "" : "s"}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right pane: selected claim evidence + history + adjudication */}
          <section aria-label="Selected claim detail" className="space-y-4 lg:col-span-8">
            {selectedClaim && (
              <>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-100">{selectedClaim.requirement}</h2>
                      <Badge tone={statusTone(selectedClaim.status)}>
                        {selectedClaim.status === "unreviewed" ? "Provisional (not a finding)" : selectedClaim.status}
                      </Badge>
                    </div>
                    <span className="text-xs text-slate-400">
                      Inspecting revision {inspectedRevision ?? selectedClaim.revision}
                      {revisionChanged ? ` · current revision ${selectedClaim.revision}` : ""}
                    </span>
                  </div>
                  <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                    <div><dt className="text-slate-400">Claim ID</dt><dd><Mono>{selectedClaim.id}</Mono></dd></div>
                    <div><dt className="text-slate-400">Source / Model</dt><dd className="text-slate-200">{selectedClaim.source ?? "—"} {selectedClaim.model_version ? `(${selectedClaim.model_version})` : ""}</dd></div>
                    {selectedClaim.uncertainty && (
                      <div className="sm:col-span-2"><dt className="text-slate-400">Recorded uncertainty</dt><dd className="text-slate-200">{selectedClaim.uncertainty}</dd></div>
                    )}
                    {selectedClaim.alternative_explanation && (
                      <div className="sm:col-span-2"><dt className="text-slate-400">Alternative explanation</dt><dd className="text-slate-200">{selectedClaim.alternative_explanation}</dd></div>
                    )}
                  </dl>
                </Card>

                {/* Supporting evidence */}
                <Card>
                  <h3 className="text-sm font-semibold text-slate-100">Supporting evidence ({evidenceIds.length})</h3>
                  {evidenceIds.length === 0 ? (
                    <p className="mt-2 text-xs text-amber-300">No supporting observation references recorded on this claim.</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {evidenceIds.map((oid, idx) => {
                        const eq = evidenceQueries[idx];
                        return (
                          <div key={oid} className="rounded-md border border-slate-800 bg-graphite-950 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Mono>{oid}</Mono>
                              {eq?.isSuccess ? (
                                <IntegrityBadge status={eq.data.integrity_status} />
                              ) : eq?.isLoading ? (
                                <IntegrityBadge status="verification_pending" />
                              ) : (
                                <IntegrityBadge status="unavailable" />
                              )}
                            </div>
                            {eq?.isSuccess && (
                              <div className="mt-2 space-y-1 text-slate-300">
                                <p>Source: <strong>{eq.data.source_id}</strong> · Sanitization: <Badge tone="amber">{eq.data.sanitization_status}</Badge></p>
                                <p>Summary: {eq.data.summary ?? "None"}</p>
                                <p>Digest: <Mono>{eq.data.digest}</Mono></p>
                                <p>Artifact ref: <Mono>{eq.data.artifact_ref ?? "—"}</Mono></p>
                              </div>
                            )}
                            {eq?.isError && (
                              <p className="mt-1 text-red-300">Could not load observation detail: {eq.error instanceof Error ? eq.error.message : String(eq.error)}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Review history */}
                <Card>
                  <h3 className="text-sm font-semibold text-slate-100">Review history</h3>
                  {reviewsQuery.isLoading && <Loading label="Loading review history" />}
                  {reviewsQuery.isError && <div className="mt-2"><ErrorView error={reviewsQuery.error} onRetry={() => reviewsQuery.refetch()} /></div>}
                  {reviewsQuery.isSuccess && reviewsQuery.data.reviews.length === 0 && (
                    <p className="mt-2 text-xs text-slate-400">No prior adjudications recorded for this claim.</p>
                  )}
                  {reviewsQuery.isSuccess && reviewsQuery.data.reviews.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {reviewsQuery.data.reviews.map((rev) => (
                        <li key={rev.id} className="rounded-md border border-slate-800 bg-graphite-950 p-3 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={statusTone(rev.decision)}>{rev.decision}</Badge>
                            <span className="font-medium text-slate-200">{rev.reviewer_id}</span>
                            <span className="text-slate-400">at claim rev {rev.claim_revision}</span>
                            <span className="ml-auto text-slate-400">{new Date(rev.created_at).toLocaleString()}</span>
                          </div>
                          <p className="mt-1.5 text-slate-200">Rationale: {rev.rationale ?? <span className="text-slate-400">None recorded</span>}</p>
                          {rev.snapshot_hash && <p className="mt-1 text-slate-400">Snapshot: <Mono>{rev.snapshot_hash}</Mono></p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                {/* Adjudication form */}
                <Card>
                  <h3 className="text-sm font-semibold text-slate-100">
                    {selectedClaim.status === "unreviewed" ? "Independent reviewer decision" : "Record superseding review revision"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Explain how the supporting evidence establishes (or fails to establish) the requirement violation. A rationale of at least {MIN_RATIONALE_LEN} characters is required by the server for every client; no default text is ever substituted. This decision applies to inspected revision {inspectedRevision ?? selectedClaim.revision}.
                  </p>
                  {revisionChanged && (
                    <div className="mt-2 rounded-md border border-amber-800/70 bg-amber-950/40 p-2 text-xs text-amber-200" role="status">
                      This claim changed after you opened it (inspected revision {inspectedRevision}, current revision {selectedClaim.revision}). Re-inspect the current revision before recording a decision.
                      <div className="mt-2">
                        <Button
                          variant="outline"
                          onClick={() => {
                            setInspectedRevisions((prev) => ({ ...prev, [selectedClaim.id]: selectedClaim.revision }));
                            setValidationError(null);
                          }}
                        >
                          Re-inspect current revision
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="mt-3">
                    <label htmlFor={`rationale-${selectedClaim.id}`} className="mb-1 block text-xs font-medium text-slate-300">
                      Review rationale for claim <Mono>{selectedClaim.id.slice(0, 12)}…</Mono>
                    </label>
                    <Textarea
                      id={`rationale-${selectedClaim.id}`}
                      aria-label="Review rationale"
                      rows={3}
                      disabled={!reviewerAllowed || submitReview.isPending}
                      placeholder="Explain the adjudication basis referencing the verified evidence above…"
                      value={currentRationale}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRationales((prev) => ({ ...prev, [selectedClaim.id]: val }));
                        if (validationError && val.trim().length >= MIN_RATIONALE_LEN) setValidationError(null);
                      }}
                    />
                  </div>
                  {validationError && (
                    <p role="alert" className="mt-2 text-xs text-red-300">{validationError}</p>
                  )}
                  {feedback && (
                    <p role={feedback.kind === "err" ? "alert" : "status"} className={`mt-2 text-sm ${feedback.kind === "ok" ? "text-teal-300" : "text-red-300"}`}>
                      {feedback.text}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button disabled={!reviewerAllowed || submitReview.isPending || revisionChanged} onClick={() => handleAdjudicate("confirmed")}>
                      <CheckCircle2 size={15} /> Confirm finding
                    </Button>
                    <Button variant="outline" disabled={!reviewerAllowed || submitReview.isPending || revisionChanged} onClick={() => handleAdjudicate("rejected")}>
                      <XCircle size={15} /> Reject
                    </Button>
                    <Button variant="ghost" disabled={!reviewerAllowed || submitReview.isPending || revisionChanged} onClick={() => handleAdjudicate("inconclusive")}>
                      <HelpCircle size={15} /> Mark inconclusive
                    </Button>
                  </div>
                </Card>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
