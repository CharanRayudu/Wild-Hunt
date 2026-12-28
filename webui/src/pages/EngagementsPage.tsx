import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useEngagement } from "../lib/auth";
import { statusTone } from "../lib/status";
import { Badge, Mono } from "../components/ui/primitives";
import { DataTable } from "../components/DataTable";
import { Empty, ErrorView, Loading } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";
import { PaginationBar } from "../components/PaginationBar";
import type { Engagement } from "../lib/types";

const PAGE_SIZE = 25;
const engCol = createColumnHelper<Engagement>();

export function EngagementsPage() {
  const [offset, setOffset] = useState(0);
  const q = useQuery({
    queryKey: ["engagements", PAGE_SIZE, offset],
    queryFn: () => api.engagements(PAGE_SIZE, offset),
    retry: false,
  });
  const { setEngagementId, engagementId } = useEngagement();
  const nav = useNavigate();

  if (q.isLoading) return <Loading label="Loading authorized engagements" />;
  if (q.isError) return <ErrorView error={q.error} onRetry={() => q.refetch()} />;

  const page = q.data!;

  return (
    <div>
      <PageHeader
        title="Engagements"
        subtitle="Select an authorized engagement record to inspect its scope, evidence, claims, and reports."
      />
      {page.total === 0 ? (
        <Empty
          title="No engagements visible"
          hint="Your principal is not a member of any authorized engagement yet."
        />
      ) : (
        <>
          <DataTable
            ariaLabel="Authorized engagements"
            searchPlaceholder="Filter current page by fixture, owner, or ID"
            filterHint="Search filters the currently loaded page only, not the full authorized engagement dataset."
            data={page.items}
            selectedKey={(row) => row.id === engagementId}
            onRowClick={(e) => {
              setEngagementId(e.id);
              nav("/");
            }}
            columns={[
              engCol.accessor("fixture_id", {
                header: "Fixture",
                cell: (c) => (
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-100">{c.getValue()}</span>
                    {c.row.original.id === engagementId && <Badge tone="teal">Selected</Badge>}
                  </div>
                ),
              }),
              engCol.accessor("status", {
                header: "Status",
                cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge>,
              }),
              engCol.accessor("policy_revision", { header: "Policy rev" }),
              engCol.accessor("owner", { header: "Owner" }),
              engCol.accessor("id", {
                header: "Engagement ID",
                cell: (c) => <Mono>{c.getValue()}</Mono>,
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
            noun="engagements"
          />
        </>
      )}
    </div>
  );
}
