import { Card } from "./ui/primitives";
import { ApiError } from "../lib/types";

export type MetricState =
  | { status: "ready"; value: number; caption: string }
  | { status: "no_engagement"; caption?: string }
  | { status: "loading"; caption?: string }
  | { status: "denied"; caption?: string }
  | { status: "offline"; caption?: string }
  | { status: "error"; caption?: string };

export function stateFromQuery(
  enabled: boolean,
  q: { isLoading: boolean; isError: boolean; error: unknown; isSuccess: boolean },
  extract: () => { value: number; caption: string },
  labels: { loading: string; noEngagement?: string }
): MetricState {
  if (!enabled) return { status: "no_engagement", caption: labels.noEngagement ?? "No engagement selected" };
  if (q.isLoading) return { status: "loading", caption: labels.loading };
  if (q.isError) {
    const e = q.error instanceof ApiError ? q.error : null;
    if (e?.kind === "offline") return { status: "offline", caption: "Backend unreachable" };
    if (e?.kind === "denied" || e?.kind === "unauthenticated") return { status: "denied", caption: "Access denied" };
    return { status: "error", caption: "Failed to load" };
  }
  if (!q.isSuccess) return { status: "loading", caption: labels.loading };
  const { value, caption } = extract();
  return { status: "ready", value, caption };
}

export function MetricCard({ label, state }: { label: string; state: MetricState }) {
  const isReady = state.status === "ready";
  const valueText = isReady ? String(state.value) : "—";
  const caption = isReady
    ? state.caption
    : state.caption ??
      (state.status === "loading"
        ? "Loading…"
        : state.status === "no_engagement"
          ? "No engagement selected"
          : state.status === "denied"
            ? "Access denied"
            : state.status === "offline"
              ? "Backend offline"
              : "Unavailable");
  const toneClass =
    state.status === "denied" || state.status === "error" || state.status === "offline"
      ? "text-amber-300"
      : "text-slate-400";

  return (
    <Card aria-label={`${label}: ${valueText} (${caption})`}>
      <p className="text-sm text-slate-300">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-100" data-metric-status={state.status}>
        {valueText}
      </p>
      <p className={`mt-1 text-xs ${toneClass}`}>{caption}</p>
    </Card>
  );
}
