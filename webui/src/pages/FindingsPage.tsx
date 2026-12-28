import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useEngagement } from "../lib/auth";
import { statusTone } from "../lib/status";
import { Badge, Card, Mono } from "../components/ui/primitives";
import { Empty, ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";

export function FindingsPage() {
  const { engagementId } = useEngagement();
  const report = useQuery({ queryKey: ["report", engagementId], queryFn: () => api.report(engagementId!), enabled: !!engagementId, retry: false });

  if (!engagementId) return <NeedEngagement />;
  if (report.isLoading) return <Loading label="Loading findings" />;
  if (report.isError) return <ErrorView error={report.error} onRetry={() => report.refetch()} />;

  const d = report.data!;

  return (
    <div>
      <PageHeader
        title="Findings"
        subtitle="Only independently adjudicated findings with verified evidence integrity are eligible for publication."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {d.publication && <Badge tone={statusTone(d.publication)}>Publication: {d.publication}</Badge>}
        {d.assessment_status && <Badge tone={statusTone(d.assessment_status)}>Assessment: {d.assessment_status}</Badge>}
      </div>

      <h2 className="mb-3 text-base font-medium text-slate-100">Confirmed (reviewer-adjudicated, integrity-verified)</h2>
      {d.confirmed_findings.length === 0 ? (
        <Empty
          title="No confirmed findings"
          hint="Provisional claims are not findings until independently adjudicated in the Review Workbench."
        />
      ) : (
        <div className="space-y-3">
          {d.confirmed_findings.map((f) => (
            <Card key={f.claim_id}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="teal">{f.req_code ?? f.requirement_id}</Badge>
                <Badge tone={f.traceable ? "green" : "red"}>{f.traceable ? "Traceable" : "Not traceable"}</Badge>
                <span className="ml-auto text-xs text-slate-300">Reviewer: <strong className="text-slate-100">{f.reviewer}</strong></span>
              </div>
              <p className="mt-2 text-sm text-slate-200">
                Claim <Mono>{f.claim_id}</Mono>
              </p>
              <p className="mt-1 text-sm text-slate-300">
                Evidence:{" "}
                {f.evidence.length > 0 ? (
                  f.evidence.map((e) => <Mono key={e} className="mr-2">{e}</Mono>)
                ) : (
                  <span className="text-slate-400">[redacted for audience role]</span>
                )}
              </p>
              {f.snapshot_hash && (
                <p className="mt-1 text-xs text-slate-400">
                  Snapshot hash: <Mono>{f.snapshot_hash}</Mono>
                </p>
              )}
            </Card>
          ))}
        </div>
      )}

      {(d.withheld_findings?.length ?? 0) > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-base font-medium text-amber-200">Withheld from publication (audit-visible)</h2>
          <div className="space-y-2">
            {d.withheld_findings!.map((f) => (
              <Card key={f.claim_id} className="border-amber-800/70">
                <p className="text-sm text-amber-100">
                  Claim <Mono>{f.claim_id}</Mono> — {f.reason}
                </p>
              </Card>
            ))}
          </div>
        </div>
      )}

      <p className="mt-5 text-xs text-slate-400">
        To adjudicate provisional claims, open the{" "}
        <Link to="/review" className="text-accent-500 underline hover:text-teal-300">Review Workbench</Link>.
      </p>
    </div>
  );
}
