import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useEngagement } from "../lib/auth";
import { Badge, Card, Mono } from "../components/ui/primitives";
import { Empty, ErrorView } from "../components/StateViews";
import { MetricCard, stateFromQuery } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { statusTone } from "../lib/status";

export function OverviewPage() {
  const { engagementId } = useEngagement();
  const engs = useQuery({ queryKey: ["engagements", 50, 0], queryFn: () => api.engagements(50, 0), retry: false });
  const status = useQuery({ queryKey: ["status", engagementId], queryFn: () => api.status(engagementId!), enabled: !!engagementId, retry: false });
  const report = useQuery({ queryKey: ["report", engagementId], queryFn: () => api.report(engagementId!), enabled: !!engagementId, retry: false });

  const engMetric = stateFromQuery(
    true,
    engs,
    () => {
      const d = engs.data!;
      return {
        value: d.total,
        caption: d.total === 0 ? "No authorized engagements" : d.truncated ? `First ${d.items.length} loaded of ${d.total}` : "All authorized engagements visible",
      };
    },
    { loading: "Loading engagements…" }
  );

  const confirmedMetric = stateFromQuery(
    !!engagementId,
    report,
    () => {
      const n = report.data!.confirmed_findings.length;
      return { value: n, caption: n === 0 ? "Verified zero confirmed findings" : "Reviewer-adjudicated findings" };
    },
    { loading: "Awaiting report", noEngagement: "Select an engagement" }
  );

  const pendingMetric = stateFromQuery(
    !!engagementId,
    status,
    () => {
      const n = status.data!.claims.filter((c) => c.status === "unreviewed").length;
      return { value: n, caption: n === 0 ? "No pending provisional claims" : "Provisional claims awaiting review" };
    },
    { loading: "Awaiting status", noEngagement: "Select an engagement" }
  );

  const withheldMetric = stateFromQuery(
    !!engagementId,
    report,
    () => {
      const n = report.data!.withheld_findings?.length ?? 0;
      return { value: n, caption: n === 0 ? "No withheld findings" : "Blocked by evidence integrity gate" };
    },
    { loading: "Awaiting report", noEngagement: "Select an engagement" }
  );

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Counts reflect verified backend responses only. Unavailable, loading, denied, or unselected metrics render as — rather than zero."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Authorized engagements" state={engMetric} />
        <MetricCard label="Confirmed findings (selected)" state={confirmedMetric} />
        <MetricCard label="Awaiting review (selected)" state={pendingMetric} />
        <MetricCard label="Withheld from publication" state={withheldMetric} />
      </div>

      {engs.isError && (
        <div className="mt-4">
          <ErrorView error={engs.error} onRetry={() => engs.refetch()} />
        </div>
      )}

      {engs.isSuccess && engs.data.total === 0 && (
        <div className="mt-4">
          <Empty
            title="No authorized engagements"
            hint="Engagements you are a member of (or oversee) will appear here. Nothing is fabricated when records are empty."
          />
        </div>
      )}

      {!engagementId && engs.isSuccess && engs.data.total > 0 && (
        <Card className="mt-4">
          <p className="text-sm text-slate-300">
            Select an engagement from{" "}
            <Link to="/engagements" className="font-medium text-accent-500 underline hover:text-teal-300">
              Engagements
            </Link>{" "}
            to inspect its findings, evidence, coverage, and review queue.
          </p>
        </Card>
      )}

      {engagementId && status.isError && (
        <div className="mt-4">
          <ErrorView error={status.error} onRetry={() => status.refetch()} />
        </div>
      )}

      {engagementId && report.isError && (
        <div className="mt-4">
          <ErrorView error={report.error} onRetry={() => report.refetch()} />
        </div>
      )}

      {engagementId && status.isSuccess && (
        <Card className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium text-slate-100">Selected engagement summary</h2>
            <Mono>{engagementId}</Mono>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-sm text-slate-300">
            <span>Observations: <strong>{status.data.observations}</strong></span>
            <span>Total claims: <strong>{status.data.claims.length}</strong></span>
            <span>
              Assessment:{" "}
              {report.isSuccess && report.data.assessment_status ? (
                <Badge tone={statusTone(report.data.assessment_status)}>{report.data.assessment_status}</Badge>
              ) : report.isLoading ? (
                <span className="text-slate-400">Awaiting report…</span>
              ) : (
                <span className="text-amber-300">Unavailable</span>
              )}
            </span>
            <span>
              Publication:{" "}
              {report.isSuccess && report.data.publication ? (
                <Badge tone={statusTone(report.data.publication)}>{report.data.publication}</Badge>
              ) : report.isLoading ? (
                <span className="text-slate-400">Awaiting report…</span>
              ) : (
                <span className="text-amber-300">Unavailable</span>
              )}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-xs">
            <Link to="/review" className="text-accent-500 underline hover:text-teal-300">Open Review Workbench</Link>
            <Link to="/evidence" className="text-accent-500 underline hover:text-teal-300">Inspect Evidence</Link>
            <Link to="/findings" className="text-accent-500 underline hover:text-teal-300">View Findings</Link>
          </div>
        </Card>
      )}
    </div>
  );
}
