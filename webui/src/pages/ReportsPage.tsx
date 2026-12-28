import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download } from "lucide-react";
import { api } from "../lib/api";
import { useAuth, useEngagement } from "../lib/auth";
import { canExportSarif } from "../lib/permissions";
import { statusTone } from "../lib/status";
import { Badge, Button, Card } from "../components/ui/primitives";
import { ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";

export function ReportsPage() {
  const { engagementId } = useEngagement();
  const { session } = useAuth();
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const report = useQuery({
    queryKey: ["report", engagementId],
    queryFn: () => api.report(engagementId!),
    enabled: !!engagementId,
    retry: false,
  });

  const exportAllowed = canExportSarif(session?.role);

  async function downloadSarif() {
    if (!engagementId) return;
    setExporting(true);
    setExportErr(null);
    try {
      const sarif = await api.report(engagementId, "sarif");
      const blob = new Blob([JSON.stringify(sarif, null, 2)], { type: "application/sarif+json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `horse-report-${engagementId.slice(0, 8)}.sarif.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportErr(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  if (!engagementId) return <NeedEngagement />;
  if (report.isLoading) return <Loading label="Loading report" />;
  if (report.isError) return <ErrorView error={report.error} onRetry={() => report.refetch()} />;

  const d = report.data!;

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle="Structured assurance exports. SARIF is an exchange format, not proof of accuracy; withheld findings are excluded from SARIF."
      >
        <Button
          variant="outline"
          disabled={!exportAllowed || exporting}
          title={exportAllowed ? "Download authenticated SARIF 2.1.0 export" : "SARIF export requires architect, supervisor, reviewer, or owner role"}
          onClick={downloadSarif}
        >
          <Download size={15} /> {exporting ? "Exporting…" : "Download SARIF"}
        </Button>
      </PageHeader>

      {!exportAllowed && (
        <p className="mb-3 text-xs text-amber-300">
          SARIF export is restricted for role <span className="font-mono">{session?.role}</span>; server-side authorization enforces this.
        </p>
      )}
      {exportErr && <p role="alert" className="mb-3 text-sm text-red-300">SARIF export failed: {exportErr}</p>}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {d.assessment_status && <Badge tone={statusTone(d.assessment_status)}>Assessment: {d.assessment_status}</Badge>}
          {d.publication && <Badge tone={statusTone(d.publication)}>Publication: {d.publication}</Badge>}
        </div>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-md border border-slate-800 bg-graphite-950 p-3">
            <p className="text-xs text-slate-400">Confirmed findings</p>
            <p className="mt-1 text-lg font-semibold text-slate-100">{d.confirmed_findings.length}</p>
          </div>
          <div className="rounded-md border border-slate-800 bg-graphite-950 p-3">
            <p className="text-xs text-slate-400">Withheld findings</p>
            <p className="mt-1 text-lg font-semibold text-slate-100">{d.withheld_findings?.length ?? 0}</p>
          </div>
          <div className="rounded-md border border-slate-800 bg-graphite-950 p-3">
            <p className="text-xs text-slate-400">Declared coverage items</p>
            <p className="mt-1 text-lg font-semibold text-slate-100">{d.coverage.length}</p>
          </div>
        </div>
        <p className="text-sm text-slate-300">{d.limitations}</p>
        <details className="pt-1 text-xs text-slate-400">
          <summary className="cursor-pointer hover:text-slate-200">Raw report JSON (debug view)</summary>
          <pre className="mt-2 overflow-auto rounded bg-graphite-950 p-3 font-mono text-xs text-slate-300">
            {JSON.stringify(d, null, 2)}
          </pre>
        </details>
      </Card>
    </div>
  );
}
