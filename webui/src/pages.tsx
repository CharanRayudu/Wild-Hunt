import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, XCircle, HelpCircle } from "lucide-react";
import { api } from "./lib/api";
import { useEngagement } from "./lib/auth";
import { Badge, Button, Card, Input, Mono } from "./components/ui/primitives";
import { DataTable } from "./components/DataTable";
import { Empty, ErrorView, Loading, NeedEngagement } from "./components/StateViews";
import type { CoverageItem, Engagement, KnowledgeItem, Observation, ScopeItem } from "./lib/types";

function PageTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center gap-3"><h1 className="text-xl font-semibold">{title}</h1><div className="ml-auto flex gap-2">{children}</div></div>;
}
function statusTone(s: string) { return s === "confirmed" || s === "approved" || s === "completed" ? "green" : s === "rejected" || s === "revoked" || s === "failed" ? "red" : s === "excluded" ? "slate" : "amber"; }

export function OverviewPage() {
  const { engagementId } = useEngagement();
  const engs = useQuery({ queryKey: ["engagements"], queryFn: api.engagements });
  const status = useQuery({ queryKey: ["status", engagementId], queryFn: () => api.status(engagementId!), enabled: !!engagementId });
  const report = useQuery({ queryKey: ["report", engagementId], queryFn: () => api.report(engagementId!), enabled: !!engagementId });
  if (engs.isLoading) return <Loading label="Loading authorized engagements" />;
  if (engs.isError) return <ErrorView error={engs.error} onRetry={() => engs.refetch()} />;
  const confirmed = report.data?.confirmed_findings.length ?? 0;
  const withheld = report.data?.withheld_findings?.length ?? 0;
  const pending = status.data?.claims.filter((c) => c.status === "unreviewed").length ?? 0;
  return (<div>
    <PageTitle title="Overview" />
    {(engs.data?.length ?? 0) === 0 && <Empty title="No authorized engagements" hint="Engagements you are a member of (or oversee) will appear here. Nothing is fabricated - this list is empty." />}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Card><p className="text-sm text-slate-400">Authorized engagements</p><p className="mt-1 text-2xl font-semibold">{engs.data?.length ?? 0}</p></Card>
      <Card><p className="text-sm text-slate-400">Confirmed findings (selected)</p><p className="mt-1 text-2xl font-semibold">{confirmed}</p></Card>
      <Card><p className="text-sm text-slate-400">Awaiting review</p><p className="mt-1 text-2xl font-semibold">{pending}</p></Card>
      <Card><p className="text-sm text-slate-400">Withheld from publication</p><p className="mt-1 text-2xl font-semibold">{withheld}</p></Card>
    </div>
    {engagementId && status.data && <Card className="mt-4"><h2 className="mb-2 font-medium">Selected engagement</h2>
      <p className="text-sm text-slate-400">Observations: {status.data.observations} - Claims: {status.data.claims.length}</p>
      <p className="mt-1 text-sm text-slate-400">Assessment: {report.data?.assessment_status ?? "unknown"} - Publication: {report.data?.publication ?? "unknown"}</p></Card>}
    {!engagementId && (engs.data?.length ?? 0) > 0 && <p className="mt-4 text-sm text-slate-400">Select an engagement from the Engagements page to see its summary here.</p>}
  </div>);
}

const engCol = createColumnHelper<Engagement>();
export function EngagementsPage() {
  const q = useQuery({ queryKey: ["engagements"], queryFn: api.engagements });
  const { setEngagementId, engagementId } = useEngagement();
  const nav = useNavigate();
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;
  return (<div><PageTitle title="Engagements" />
    {(q.data?.length ?? 0) === 0 ? <Empty title="No engagements visible" hint="Your principal is not a member of any engagement yet." /> :
    <DataTable ariaLabel="Authorized engagements" data={q.data ?? []} onRowClick={(e) => { setEngagementId(e.id); nav("/"); }}
      columns={[engCol.accessor("fixture_id", { header: "Fixture" }), engCol.accessor("status", { header: "Status", cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge> }),
        engCol.accessor("policy_revision", { header: "Policy rev" }), engCol.accessor("owner", { header: "Owner" }),
        engCol.accessor("id", { header: "Engagement", cell: (c) => <span className={c.row.original.id === engagementId ? "text-accent-500" : ""}><Mono>{c.getValue()}</Mono></span> })]} />}
  </div>);
}

export function ScopePage() {
  const { engagementId } = useEngagement();
  const scope = useQuery({ queryKey: ["scope", engagementId], queryFn: () => api.scope(engagementId!), enabled: !!engagementId });
  const cov = useQuery({ queryKey: ["coverage", engagementId], queryFn: () => api.coverage(engagementId!), enabled: !!engagementId });
  if (!engagementId) return <NeedEngagement />;
  if (scope.isLoading || cov.isLoading) return <Loading />;
  if (scope.isError) return <ErrorView error={scope.error} onRetry={() => scope.refetch()} />;
  if (cov.isError) return <ErrorView error={cov.error} onRetry={() => cov.refetch()} />;
  const sc = createColumnHelper<ScopeItem>(); const cc = createColumnHelper<CoverageItem>();
  return (<div><PageTitle title="Scope Ledger" />
    <h2 className="mb-2 font-medium">Declared scope</h2>
    {(scope.data?.items.length ?? 0) === 0 ? <Empty title="No scope items declared" /> :
    <DataTable ariaLabel="Scope items" data={scope.data?.items ?? []} columns={[sc.accessor("name", { header: "Scope item" }), sc.accessor("disposition", { header: "Disposition", cell: (c) => <Badge tone={c.getValue() === "included" ? "green" : c.getValue() === "excluded" ? "red" : "amber"}>{c.getValue()}</Badge> }), sc.accessor("reason", { header: "Reason" })]} />}
    <h2 className="mb-2 mt-6 font-medium">Coverage by requirement</h2>
    {(cov.data?.length ?? 0) === 0 ? <Empty title="No coverage records" hint="Unassessed and excluded items stay visible here by design." /> :
    <DataTable ariaLabel="Coverage" data={cov.data ?? []} columns={[cc.accessor("req_code", { header: "Requirement" }), cc.accessor("status", { header: "Coverage", cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge> }), cc.accessor("reason", { header: "Reason" })]} />}
  </div>);
}

export function FindingsPage() {
  const { engagementId } = useEngagement();
  const report = useQuery({ queryKey: ["report", engagementId], queryFn: () => api.report(engagementId!), enabled: !!engagementId });
  if (!engagementId) return <NeedEngagement />;
  if (report.isLoading) return <Loading />;
  if (report.isError) return <ErrorView error={report.error} onRetry={() => report.refetch()} />;
  const d = report.data!;
  return (<div><PageTitle title="Findings" />
    <div className="mb-4 flex gap-2"><Badge tone={d.publication === "publishable" ? "green" : "red"}>Publication: {d.publication}</Badge><Badge tone="slate">Assessment: {d.assessment_status}</Badge></div>
    <h2 className="mb-2 font-medium">Confirmed (reviewer-adjudicated, integrity-verified)</h2>
    {d.confirmed_findings.length === 0 ? <Empty title="No confirmed findings" hint="Provisional claims are not findings. They appear in the Review Workbench." /> :
      d.confirmed_findings.map((f) => <Card key={f.claim_id} className="mb-3"><div className="flex flex-wrap gap-2"><Badge>{f.requirement_id}</Badge><Badge tone={f.traceable ? "green" : "red"}>{f.traceable ? "Traceable" : "Not traceable"}</Badge></div>
        <p className="mt-2 text-sm">Claim <Mono>{f.claim_id}</Mono> - Reviewer {f.reviewer}</p><p className="text-sm text-slate-400">Evidence: {f.evidence.map((e) => <Mono key={e}>{e} </Mono>)}</p></Card>)}
    {(d.withheld_findings?.length ?? 0) > 0 && <><h2 className="mb-2 mt-6 font-medium text-amber-300">Withheld from publication</h2>
      {d.withheld_findings!.map((f) => <Card key={f.claim_id} className="mb-2 border-amber-900/60"><p className="text-sm"><Mono>{f.claim_id}</Mono> - {f.reason}</p></Card>)}</>}
  </div>);
}

export function EvidencePage() {
  const { engagementId } = useEngagement();
  const q = useQuery({ queryKey: ["observations", engagementId], queryFn: () => api.observations(engagementId!), enabled: !!engagementId });
  const [selected, setSelected] = useState<Observation | null>(null);
  const redacted = useQuery({ queryKey: ["redacted", selected?.id], queryFn: () => api.redacted(selected!.id, engagementId!), enabled: !!selected });
  if (!engagementId) return <NeedEngagement />;
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;
  const oc = createColumnHelper<Observation>();
  return (<div><PageTitle title="Evidence" />
    {(q.data?.length ?? 0) === 0 ? <Empty title="No evidence collected" hint="Observations from approved suites will be listed with their digests." /> :
    <DataTable ariaLabel="Evidence observations" data={q.data ?? []} onRowClick={setSelected}
      columns={[oc.accessor("source_id", { header: "Source" }), oc.accessor("sanitization_status", { header: "Status", cell: (c) => <Badge tone="amber">{c.getValue()}</Badge> }), oc.accessor("summary", { header: "Summary" }), oc.accessor("digest", { header: "Digest", cell: (c) => <Mono>{c.getValue().slice(0, 16)}...</Mono> })]} />}
    {selected && <Card className="mt-4"><h2 className="font-medium">Evidence detail</h2>
      <p className="mt-1 text-sm">Artifact <Mono>{selected.id}</Mono> - Digest <Mono>{selected.digest}</Mono></p>
      <p className="text-sm text-slate-400">Integrity: verified on retrieval by the vault (digest check). Publication eligibility follows the Findings publication gate.</p>
      <p className="text-sm text-slate-400">Redacted view: {redacted.isLoading ? "loading..." : JSON.stringify(redacted.data ?? {})}</p>
      <details className="mt-2 text-sm text-slate-400"><summary>Raw technical data (debug)</summary><pre className="overflow-auto">{JSON.stringify(selected, null, 2)}</pre></details></Card>}
  </div>);
}

export function ReviewPage() {
  const { engagementId } = useEngagement();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["status", engagementId], queryFn: () => api.status(engagementId!), enabled: !!engagementId });
  const [rationale, setRationale] = useState("");
  const [msg, setMsg] = useState("");
  const review = useMutation({ mutationFn: (v: { id: string; decision: string }) => api.review(v.id, v.decision, rationale || "reviewed in workbench"),
    onSuccess: () => { setMsg("Decision recorded."); qc.invalidateQueries(); }, onError: (e) => setMsg(String(e)) });
  if (!engagementId) return <NeedEngagement />;
  if (status.isLoading) return <Loading />;
  if (status.isError) return <ErrorView error={status.error} onRetry={() => status.refetch()} />;
  const claims = status.data?.claims ?? [];
  return (<div><PageTitle title="Independent Review Workbench" />
    <p className="mb-3 text-sm text-slate-400">Only an independent reviewer disposition confirms a finding. Provisional and adjudicated records are shown distinctly.</p>
    <div className="mb-3 max-w-lg"><Input aria-label="Review rationale" placeholder="Rationale (required for an accountable decision)" value={rationale} onChange={(e) => setRationale(e.target.value)} /></div>
    {msg && <p role="status" className="mb-3 text-sm text-teal-300">{msg}</p>}
    {claims.length === 0 ? <Empty title="No claims to review" /> : claims.map((c) => (
      <Card key={c.id} className="mb-3"><div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(c.status)}>{c.status}</Badge><span className="font-medium">{c.requirement}</span><Mono>{c.id}</Mono><span className="text-xs text-slate-400">revision {c.revision}</span>
        <span className="ml-auto flex gap-2">
          <Button disabled={c.status !== "unreviewed" || review.isPending} onClick={() => review.mutate({ id: c.id, decision: "confirmed" })}><CheckCircle2 size={15} /> Confirm</Button>
          <Button variant="outline" disabled={c.status !== "unreviewed" || review.isPending} onClick={() => review.mutate({ id: c.id, decision: "rejected" })}><XCircle size={15} /> Reject</Button>
          <Button variant="ghost" disabled={c.status !== "unreviewed" || review.isPending} onClick={() => review.mutate({ id: c.id, decision: "inconclusive" })}><HelpCircle size={15} /> Inconclusive</Button>
        </span></div></Card>))}
  </div>);
}

export function KnowledgePage() {
  const { engagementId } = useEngagement();
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const all = useQuery({ queryKey: ["knowledge-all", engagementId], queryFn: () => api.knowledgeAll(engagementId!), enabled: !!engagementId, retry: false });
  const approve = useMutation({ mutationFn: api.approveKnowledge, onSuccess: () => { setMsg("Approved."); qc.invalidateQueries(); }, onError: (e) => setMsg(String(e)) });
  const revoke = useMutation({ mutationFn: (id: string) => api.revokeKnowledge(id, "revoked from knowledge governance"), onSuccess: () => { setMsg("Revoked."); qc.invalidateQueries(); }, onError: (e) => setMsg(String(e)) });
  if (!engagementId) return <NeedEngagement />;
  if (all.isLoading) return <Loading />;
  if (all.isError) return <ErrorView error={all.error} onRetry={() => all.refetch()} />;
  const kc = createColumnHelper<KnowledgeItem>();
  return (<div><PageTitle title="Knowledge Governance" />
    {msg && <p role="status" className="mb-3 text-sm text-teal-300">{msg}</p>}
    {(all.data?.length ?? 0) === 0 ? <Empty title="No knowledge items" hint="Proposed, approved and revoked knowledge will appear here with provenance and versions." /> :
    <DataTable ariaLabel="Knowledge items" data={all.data ?? []} columns={[kc.accessor("title", { header: "Knowledge" }), kc.accessor("approval_status", { header: "Status", cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge> }), kc.accessor("version", { header: "Version" }),
      kc.accessor("id", { header: "Actions", cell: (c) => <span className="flex gap-2"><Button disabled={c.row.original.approval_status !== "proposed"} onClick={() => approve.mutate(c.getValue())}>Approve</Button><Button variant="danger" disabled={c.row.original.approval_status === "revoked"} onClick={() => revoke.mutate(c.getValue())}>Revoke</Button></span> })]} />}
  </div>);
}

export function ReportsPage() {
  const { engagementId } = useEngagement();
  const report = useQuery({ queryKey: ["report", engagementId], queryFn: () => api.report(engagementId!), enabled: !!engagementId });
  if (!engagementId) return <NeedEngagement />;
  if (report.isLoading) return <Loading />;
  if (report.isError) return <ErrorView error={report.error} onRetry={() => report.refetch()} />;
  const d = report.data!;
  return (<div><PageTitle title="Reports"><a href={`/api/reports/${engagementId}?format=sarif`}><Button variant="outline">Download SARIF</Button></a></PageTitle>
    <Card><p className="text-sm">Assessment status: <strong>{d.assessment_status}</strong> - Publication: <strong>{d.publication}</strong></p>
    <p className="mt-1 text-sm text-slate-400">Confirmed findings: {d.confirmed_findings.length} - Withheld: {d.withheld_findings?.length ?? 0} - Coverage records: {d.coverage.length}</p>
    <p className="mt-2 text-sm text-slate-400">{d.limitations}</p>
    <details className="mt-3 text-sm text-slate-400"><summary>Raw report (debug view)</summary><pre className="overflow-auto">{JSON.stringify(d, null, 2)}</pre></details></Card>
  </div>);
}

export function AuditPage() {
  const q = useQuery({ queryKey: ["audit"], queryFn: api.audit, retry: false });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;
  return (<div><PageTitle title="Audit History" />
    {(q.data?.length ?? 0) === 0 ? <Empty title="No audit events visible" hint="Audit is oversight-only; your role may not include it." /> :
    <Card><ul className="space-y-2">{q.data!.map((r, i) => <li key={i} className="flex flex-wrap gap-2 text-sm"><Badge>{r[1]}</Badge><span>{r[0]}</span><Mono>{r[2] ?? ""}</Mono><span className="text-slate-400">{r[3]}</span></li>)}</ul></Card>}
  </div>);
}
