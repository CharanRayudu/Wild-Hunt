import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { api } from "../lib/api";
import { useEngagement } from "../lib/auth";
import { statusTone } from "../lib/status";
import { Badge } from "../components/ui/primitives";
import { DataTable } from "../components/DataTable";
import { Empty, ErrorView, Loading, NeedEngagement } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";
import type { CoverageItem, ScopeItem } from "../lib/types";

const sc = createColumnHelper<ScopeItem>();
const cc = createColumnHelper<CoverageItem>();

export function ScopePage() {
  const { engagementId } = useEngagement();
  const scope = useQuery({ queryKey: ["scope", engagementId], queryFn: () => api.scope(engagementId!), enabled: !!engagementId, retry: false });
  const cov = useQuery({ queryKey: ["coverage", engagementId], queryFn: () => api.coverage(engagementId!), enabled: !!engagementId, retry: false });

  if (!engagementId) return <NeedEngagement />;
  if (scope.isLoading || cov.isLoading) return <Loading label="Loading scope and coverage ledger" />;
  if (scope.isError) return <ErrorView error={scope.error} onRetry={() => scope.refetch()} />;
  if (cov.isError) return <ErrorView error={cov.error} onRetry={() => cov.refetch()} />;

  return (
    <div>
      <PageHeader
        title="Scope Ledger"
        subtitle="Explicit inclusions, exclusions, policy revisions, and requirement coverage. Unassessed and excluded items remain visible by design."
      />
      <h2 className="mb-2 text-base font-medium text-slate-100">Declared scope</h2>
      {(scope.data?.items.length ?? 0) === 0 ? (
        <Empty title="No scope items declared" hint="Policy authority owners declare approved inclusions and exclusions." />
      ) : (
        <DataTable
          ariaLabel="Scope items"
          searchPlaceholder="Filter scope items"
          data={scope.data?.items ?? []}
          columns={[
            sc.accessor("name", { header: "Scope item", cell: (c) => <span className="font-medium text-slate-100">{c.getValue()}</span> }),
            sc.accessor("disposition", {
              header: "Disposition",
              cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge>,
            }),
            sc.accessor("policy_revision", { header: "Policy rev", cell: (c) => c.getValue() ?? "—" }),
            sc.accessor("expires_at", {
              header: "Expires",
              cell: (c) => (c.getValue() ? new Date(c.getValue()!).toLocaleString() : "No expiration"),
            }),
            sc.accessor("reason", { header: "Reason", cell: (c) => c.getValue() ?? "—" }),
          ]}
        />
      )}

      <h2 className="mb-2 mt-6 text-base font-medium text-slate-100">Coverage by requirement</h2>
      <p className="mb-3 text-xs text-slate-400">
        Coverage records examination status separately from findings: an assessed requirement with no issue observed is a valid outcome.
      </p>
      {(cov.data?.length ?? 0) === 0 ? (
        <Empty title="No coverage records" hint="Declared security requirements will appear here as not_assessed until examined." />
      ) : (
        <DataTable
          ariaLabel="Coverage"
          searchPlaceholder="Filter requirements"
          data={cov.data ?? []}
          columns={[
            cc.accessor("req_code", { header: "Requirement", cell: (c) => <span className="font-medium text-slate-100">{c.getValue()}</span> }),
            cc.accessor("status", {
              header: "Coverage",
              cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge>,
            }),
            cc.accessor("reason", { header: "Reason", cell: (c) => c.getValue() ?? "—" }),
          ]}
        />
      )}
    </div>
  );
}
