import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { canViewAudit } from "../lib/permissions";
import { statusTone } from "../lib/status";
import { Badge, Mono } from "../components/ui/primitives";
import { DataTable } from "../components/DataTable";
import { Empty, ErrorView, Loading, RoleRestricted } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";
import { PaginationBar } from "../components/PaginationBar";
import type { AuditEvent } from "../lib/types";

const PAGE_SIZE = 50;
const ac = createColumnHelper<AuditEvent>();

export function AuditPage() {
  const { session } = useAuth();
  const [offset, setOffset] = useState(0);
  const allowed = canViewAudit(session?.role);

  const q = useQuery({
    queryKey: ["audit", PAGE_SIZE, offset],
    queryFn: () => api.audit(PAGE_SIZE, offset),
    enabled: !!session && allowed,
    retry: false,
  });

  return (
    <div>
      <PageHeader
        title="Audit History"
        subtitle="Append-only, transactionally recorded authorization, review, and governance events."
      />
      {session && !allowed ? (
        <RoleRestricted area="Audit History" requiredRoles="security_architect, supervisor" currentRole={session.role} />
      ) : q.isLoading ? (
        <Loading label="Loading audit log" />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data || q.data.total === 0 ? (
        <Empty title="No audit events recorded" hint="Authenticated operations are appended here atomically." />
      ) : (
        <>
          <DataTable
            ariaLabel="Audit events"
            searchPlaceholder="Filter current page by actor, operation, or object"
            filterHint="Search filters the currently loaded page only, not the full audit dataset."
            data={q.data.items}
            columns={[
              ac.accessor("operation", { header: "Operation", cell: (c) => <Badge tone="teal">{c.getValue()}</Badge> }),
              ac.accessor("actor", { header: "Actor", cell: (c) => <span className="font-medium text-slate-100">{c.getValue()}</span> }),
              ac.accessor("role", { header: "Role", cell: (c) => <Mono>{c.getValue() ?? "—"}</Mono> }),
              ac.accessor("object_id", { header: "Object", cell: (c) => <Mono>{c.getValue() ?? "—"}</Mono> }),
              ac.accessor("outcome", { header: "Outcome", cell: (c) => <Badge tone={statusTone(c.getValue())}>{c.getValue()}</Badge> }),
              ac.accessor("created_at", { header: "Timestamp", cell: (c) => <span className="text-xs text-slate-300">{new Date(c.getValue()).toLocaleString()}</span> }),
            ]}
          />
          <PaginationBar
            total={q.data.total}
            count={q.data.items.length}
            limit={q.data.limit}
            offset={q.data.offset}
            hasMore={q.data.has_more}
            truncated={q.data.truncated}
            onOffsetChange={setOffset}
            noun="audit events"
          />
        </>
      )}
    </div>
  );
}
