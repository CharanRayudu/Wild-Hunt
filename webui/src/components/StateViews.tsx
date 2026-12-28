import { AlertTriangle, Loader2, WifiOff } from "lucide-react";
import { ApiError } from "../lib/types";
import { Card } from "./ui/primitives";

export function Loading({ label = "Loading" }: { label?: string }) {
  return <div className="flex items-center gap-2 p-6 text-slate-400" role="status"><Loader2 className="animate-spin" size={18} />{label}…</div>;
}
export function Empty({ title, hint }: { title: string; hint?: string }) {
  return <Card className="border-dashed p-8 text-center text-slate-400"><p className="font-medium text-slate-300">{title}</p>{hint && <p className="mt-1 text-sm">{hint}</p>}</Card>;
}
export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const title = !e ? "Something went wrong" : e.kind === "offline" ? "Backend offline" : e.kind === "denied" ? (e.status === 403 ? "Permission denied" : "Authentication required") : "Server error";
  return (
    <Card className="border-red-900/60 p-6" role="alert">
      <div className="flex items-start gap-3">
        {e?.kind === "offline" ? <WifiOff className="text-red-300" /> : <AlertTriangle className="text-red-300" />}
        <div>
          <p className="font-semibold text-red-200">{title}</p>
          <p className="mt-1 text-sm text-slate-400">{error instanceof Error ? error.message : String(error)}</p>
          {onRetry && <button className="mt-3 text-sm text-accent-500 underline" onClick={onRetry}>Retry</button>}
        </div>
      </div>
    </Card>
  );
}
export function NeedEngagement() {
  return <Empty title="No engagement selected" hint="Choose an authorized engagement from the Engagements page to see its records." />;
}
