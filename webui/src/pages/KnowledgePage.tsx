import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { Lock } from "lucide-react";
import { api } from "../lib/api";
import { useAuth, useEngagement } from "../lib/auth";
import { canApproveKnowledge, canRevokeKnowledge, canSuperviseKnowledge } from "../lib/permissions";
import { statusTone } from "../lib/status";
import { Badge, Button, Card, Input, Mono } from "../components/ui/primitives";
import { DataTable } from "../components/DataTable";
import { Empty, ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";
import type { KnowledgeItem } from "../lib/types";

const kc = createColumnHelper<KnowledgeItem>();

export function KnowledgePage() {
  const { engagementId } = useEngagement();
  const { session } = useAuth();
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const supervisorView = canSuperviseKnowledge(session?.role);
  const approveAllowed = canApproveKnowledge(session?.role);
  const revokeAllowed = canRevokeKnowledge(session?.role);

  const q = useQuery({
    queryKey: [supervisorView ? "knowledge-all" : "knowledge-approved", engagementId],
    queryFn: () => (supervisorView ? api.knowledgeAll(engagementId!) : api.knowledgeApproved(engagementId!)),
    enabled: !!engagementId && !!session,
    retry: false,
  });

  const versions = useQuery({
    queryKey: ["knowledge-versions", selectedId],
    queryFn: () => api.knowledgeVersions(selectedId!),
    enabled: !!selectedId,
    retry: false,
  });

  const approve = useMutation({
    mutationFn: api.approveKnowledge,
    onSuccess: () => { setMsg({ kind: "ok", text: "Knowledge item approved." }); qc.invalidateQueries(); },
    onError: (e) => setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) }),
  });

  const revoke = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.revokeKnowledge(v.id, v.reason),
    onSuccess: () => { setMsg({ kind: "ok", text: "Knowledge item revoked." }); setRevokeReason(""); qc.invalidateQueries(); },
    onError: (e) => setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) }),
  });

  if (!engagementId) return <NeedEngagement />;
  if (q.isLoading) return <Loading label="Loading governed knowledge" />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;

  const items = q.data ?? [];
  const selected = items.find((i) => i.id === selectedId) ?? null;

  return (
    <div>
      <PageHeader
        title="Knowledge Governance"
        subtitle="Approved persistent knowledge is engagement-isolated, versioned, and revocable. Proposed items are never retrieved until approved."
      />

      {!supervisorView && (
        <Card className="mb-4 border-amber-800/70" role="status">
          <div className="flex items-start gap-2 text-sm text-amber-200">
            <Lock size={16} className="mt-0.5 shrink-0" />
            <p>
              Showing approved knowledge only for role <span className="font-mono text-xs">{session?.role}</span>. Full supervision (proposed/revoked records and governance transitions) requires <span className="font-mono text-xs">independent_reviewer</span>, <span className="font-mono text-xs">supervisor</span>, or <span className="font-mono text-xs">security_architect</span>.
            </p>
          </div>
        </Card>
      )}

      {msg && (
        <p role={msg.kind === "err" ? "alert" : "status"} className={`mb-3 text-sm ${msg.kind === "ok" ? "text-teal-300" : "text-red-300"}`}>
          {msg.text}
        </p>
      )}

      {items.length === 0 ? (
        <Empty
          title="No knowledge items"
          hint={supervisorView ? "Proposed, approved, and revoked knowledge items will appear here with provenance and versions." : "No approved knowledge items are active for this engagement."}
        />
      ) : (
        <DataTable
          ariaLabel="Knowledge items"
          searchPlaceholder="Filter knowledge by title or status"
          data={items}
          selectedKey={(row) => row.id === selectedId}
          onRowClick={(row) => setSelectedId(row.id)}
          columns={[
            kc.accessor("title", { header: "Knowledge", cell: (c) => <span className="font-medium text-slate-100">{c.getValue()}</span> }),
            kc.accessor("approval_status", {
              header: "Status",
              cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge>,
            }),
            kc.accessor("version", { header: "Version", cell: (c) => `v${c.getValue()}` }),
            kc.accessor("approved_by", { header: "Approved by", cell: (c) => c.getValue() ?? "—" }),
          ]}
        />
      )}

      {selected && (
        <Card className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">{selected.title}</h2>
            <Badge tone={statusTone(selected.approval_status)}>{selected.approval_status} · v{selected.version}</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-400">Knowledge ID: <Mono>{selected.id}</Mono></p>

          {(approveAllowed || revokeAllowed) && (
            <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-800 pt-3">
              {approveAllowed && (
                <Button
                  disabled={selected.approval_status !== "proposed" || approve.isPending}
                  onClick={() => approve.mutate(selected.id)}
                >
                  Approve proposal
                </Button>
              )}
              {revokeAllowed && selected.approval_status !== "revoked" && (
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <div className="min-w-52 flex-1">
                    <Input
                      aria-label="Revocation reason"
                      placeholder="Explicit revocation reason (required)"
                      value={revokeReason}
                      onChange={(e) => setRevokeReason(e.target.value)}
                    />
                  </div>
                  <Button
                    variant="danger"
                    disabled={revokeReason.trim().length < 4 || revoke.isPending}
                    onClick={() => revoke.mutate({ id: selected.id, reason: revokeReason.trim() })}
                  >
                    Revoke
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="mt-4 border-t border-slate-800 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Immutable version history</h3>
            {versions.isLoading && <Loading label="Loading versions" />}
            {versions.isError && <div className="mt-2"><ErrorView error={versions.error} onRetry={() => versions.refetch()} /></div>}
            {versions.isSuccess && (
              <ul className="mt-2 space-y-2">
                {versions.data.map((v) => (
                  <li key={v.version} className="rounded-md border border-slate-800 bg-graphite-950 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="teal">v{v.version}</Badge>
                      <span className="text-slate-200">{v.changed_by}</span>
                      <span className="text-slate-400">{v.change_reason ?? "—"}</span>
                      <span className="ml-auto text-slate-400">{new Date(v.created_at).toLocaleString()}</span>
                    </div>
                    <p className="mt-1.5 text-slate-200">{v.body}</p>
                    <p className="mt-1 text-slate-400">
                      Source refs: {v.source_refs.length > 0 ? v.source_refs.map((r) => <Mono key={r} className="mr-2">{r}</Mono>) : "None"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
