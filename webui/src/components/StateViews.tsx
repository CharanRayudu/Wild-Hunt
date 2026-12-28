import { AlertTriangle, Loader2, ShieldAlert, WifiOff } from "lucide-react";
import { ApiError } from "../lib/types";
import { Card } from "./ui/primitives";

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-slate-300" role="status">
      <Loader2 className="animate-spin text-accent-500" size={18} />
      <span>{label}…</span>
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <Card className="border-dashed border-slate-700 p-8 text-center text-slate-300">
      <p className="font-medium text-slate-200">{title}</p>
      {hint && <p className="mt-1.5 text-sm text-slate-400">{hint}</p>}
    </Card>
  );
}

export function RoleRestricted({ requiredRoles, currentRole, area }: { requiredRoles: string; currentRole?: string | null; area: string }) {
  return (
    <Card className="border-amber-800/60 p-6" role="status">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 shrink-0 text-amber-300" size={18} />
        <div>
          <p className="font-semibold text-amber-200">{area} is restricted by role</p>
          <p className="mt-1 text-sm text-slate-300">
            Required role: <span className="font-mono text-xs text-slate-200">{requiredRoles}</span>.
            {currentRole && <> Your authenticated role is <span className="font-mono text-xs text-slate-200">{currentRole}</span>.</>}
          </p>
          <p className="mt-1 text-xs text-slate-400">Server-side authorization enforces this boundary on all API endpoints.</p>
        </div>
      </div>
    </Card>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const title = !e
    ? "Request failed"
    : e.kind === "offline"
      ? "Backend offline"
      : e.kind === "unauthenticated"
        ? "Authentication required"
        : e.kind === "denied"
          ? "Permission denied"
          : e.kind === "not_found"
            ? "Record not found"
            : "Server error";
  return (
    <Card className="border-red-900/70 p-6" role="alert">
      <div className="flex items-start gap-3">
        {e?.kind === "offline" ? <WifiOff className="mt-0.5 shrink-0 text-red-300" size={18} /> : <AlertTriangle className="mt-0.5 shrink-0 text-red-300" size={18} />}
        <div className="min-w-0">
          <p className="font-semibold text-red-200">{title}</p>
          <p className="mt-1 text-sm text-slate-300">{error instanceof Error ? error.message : String(error)}</p>
          {onRetry && <button className="mt-3 text-sm font-medium text-accent-500 underline hover:text-teal-300" onClick={onRetry}>Retry</button>}
        </div>
      </div>
    </Card>
  );
}

export function NeedEngagement() {
  return (
    <Empty
      title="No engagement selected"
      hint="Select an authorized engagement from the Engagements page to inspect its records."
    />
  );
}
