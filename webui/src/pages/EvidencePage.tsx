import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useEngagement } from "../lib/auth";
import { statusTone } from "../lib/status";
import { Badge, Card, Mono } from "../components/ui/primitives";
import { DataTable } from "../components/DataTable";
import { Empty, ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { IntegrityBadge } from "../components/IntegrityBadge";
import { PageHeader } from "../components/PageHeader";
import { PaginationBar } from "../components/PaginationBar";
import type { Observation } from "../lib/types";

const PAGE_SIZE = 50;
const oc = createColumnHelper<Observation>();

export function EvidencePage() {
  const { engagementId } = useEngagement();
  const [offset, setOffset] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["observations", engagementId, PAGE_SIZE, offset],
    queryFn: () => api.observations(engagementId!, PAGE_SIZE, offset),
    enabled: !!engagementId,
    retry: false,
  });

  const report = useQuery({
    queryKey: ["report", engagementId],
    queryFn: () => api.report(engagementId!),
    enabled: !!engagementId,
    retry: false,
  });

  const detail = useQuery({
    queryKey: ["redacted", selectedId, engagementId],
    queryFn: () => api.redacted(selectedId!, engagementId!),
    enabled: !!selectedId && !!engagementId,
    retry: false,
  });

  if (!engagementId) return <NeedEngagement />;
  if (q.isLoading) return <Loading label="Loading evidence observations" />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;

  const page = q.data!;
  const selectedObs = page.items.find((o) => o.id === selectedId) ?? null;

  return (
    <div>
      <PageHeader
        title="Evidence"
        subtitle="Immutable, digest-linked observations captured from approved assessment suites. Select a record to inspect vault integrity and linked claims."
      />
      {page.total === 0 ? (
        <Empty
          title="No evidence collected"
          hint="Observations from approved suites will appear here with SHA-256 digests and provenance metadata."
        />
      ) : (
        <>
          <DataTable
            ariaLabel="Evidence observations"
            searchPlaceholder="Filter current page by source, summary, or digest"
            filterHint="Search filters the currently loaded page only, not the full authorized observation dataset."
            data={page.items}
            selectedKey={(row) => row.id === selectedId}
            onRowClick={(row) => setSelectedId(row.id)}
            columns={[
              oc.accessor("source_id", { header: "Source", cell: (c) => <span className="font-medium text-slate-100">{c.getValue()}</span> }),
              oc.accessor("sanitization_status", {
                header: "Sanitization",
                cell: (c) => <Badge tone="amber">{c.getValue()}</Badge>,
              }),
              oc.accessor("summary", { header: "Summary", cell: (c) => c.getValue() ?? <span className="text-slate-400">No summary</span> }),
              oc.accessor("digest", {
                header: "SHA-256 Digest",
                cell: (c) => <Mono>{c.getValue().slice(0, 16)}…</Mono>,
              }),
            ]}
          />
          <PaginationBar
            total={page.total}
            count={page.items.length}
            limit={page.limit}
            offset={page.offset}
            hasMore={page.has_more}
            truncated={page.truncated}
            onOffsetChange={setOffset}
            noun="observations"
          />
        </>
      )}

      {selectedObs && (
        <Card className="mt-5" aria-label="Evidence detail">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Evidence detail</h2>
            {detail.isSuccess ? (
              <IntegrityBadge status={detail.data.integrity_status} />
            ) : detail.isLoading ? (
              <IntegrityBadge status="verification_pending" />
            ) : selectedObs ? (
              <IntegrityBadge status="unavailable" />
            ) : null}
          </div>

          {detail.isLoading && <Loading label="Verifying vault integrity and loading detail" />}
          {detail.isError && <div className="mt-3"><ErrorView error={detail.error} onRetry={() => detail.refetch()} /></div>}

          {detail.isSuccess && (
            <div className="mt-3 space-y-3 text-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <div><dt className="text-xs text-slate-400">Observation ID</dt><dd><Mono>{detail.data.id}</Mono></dd></div>
                <div><dt className="text-xs text-slate-400">Artifact reference</dt><dd><Mono>{detail.data.artifact_ref ?? "—"}</Mono></dd></div>
                <div className="sm:col-span-2"><dt className="text-xs text-slate-400">SHA-256 digest</dt><dd><Mono>{detail.data.digest}</Mono></dd></div>
                <div><dt className="text-xs text-slate-400">Evidence disposition</dt><dd><Badge tone={statusTone(detail.data.evidence_disposition)}>{detail.data.evidence_disposition}</Badge></dd></div>
                <div>
                  <dt className="text-xs text-slate-400">Publication eligibility</dt>
                  <dd>
                    {detail.data.integrity_status === "verified"
                      ? <span className="text-emerald-300">Eligible when linked to reviewer-confirmed claim</span>
                      : <span className="text-red-300">Ineligible — findings referencing this evidence are withheld ({detail.data.integrity_status.replaceAll("_", " ")})</span>}
                  </dd>
                </div>
              </dl>

              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400">Associated claims</h3>
                {detail.data.associated_claims.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-400">No claims currently reference this observation.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {detail.data.associated_claims.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                        <span className="text-slate-200">{c.requirement}</span>
                        <Mono>{c.id}</Mono>
                        <Link to="/review" className="text-accent-500 underline hover:text-teal-300">Review</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-400">Redacted representation &amp; recorded limitations</h3>
                <p className="mt-1 text-xs text-slate-300">Summary: {detail.data.summary ?? "None"} · Body: <Mono>{detail.data.content}</Mono></p>
                {report.isSuccess && <p className="mt-1 text-xs text-slate-400">{report.data.limitations}</p>}
              </div>

              <details className="pt-1 text-xs text-slate-400">
                <summary className="cursor-pointer hover:text-slate-200">Raw technical data (debug)</summary>
                <pre className="mt-2 overflow-auto rounded bg-graphite-950 p-3 font-mono text-xs text-slate-300">
                  {JSON.stringify(detail.data, null, 2)}
                </pre>
              </details>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
