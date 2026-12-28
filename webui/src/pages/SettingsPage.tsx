import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Lock } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { canSelectLlm } from "../lib/permissions";
import { Badge, Button, Card, Mono } from "../components/ui/primitives";
import { ErrorView, Loading } from "../components/StateViews";
import { PageHeader } from "../components/PageHeader";
import type { LlmSelection } from "../lib/types";

export function SettingsPage() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const llm = useQuery({ queryKey: ["llm"], queryFn: api.llmProviders, retry: false });

  // Structured selection (Finding 05): never concatenate/split on ":" so model
  // identifiers containing colons (e.g. llama3.1:8b-instruct:q4_K_M) stay intact.
  const [selectedOption, setSelectedOption] = useState<LlmSelection | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canModify = canSelectLlm(session?.role);

  const save = useMutation({
    mutationFn: (sel: LlmSelection) => api.llmSelection(sel),
    onSuccess: () => {
      setMsg({ kind: "ok", text: "Experimental selection recorded. Deployed deterministic engine is unchanged." });
      qc.invalidateQueries({ queryKey: ["llm"] });
    },
    onError: (e) => setMsg({ kind: "err", text: e instanceof Error ? e.message : String(e) }),
  });

  const flatOptions: { provider: string; model: string; discovery: string; apiKeyConfigured: boolean }[] =
    llm.data?.providers.flatMap((p) =>
      p.models.map((m) => ({ provider: p.name, model: m, discovery: p.discovery, apiKeyConfigured: p.api_key_configured }))
    ) ?? [];

  const selectedIndex = selectedOption
    ? flatOptions.findIndex((o) => o.provider === selectedOption.provider && o.model === selectedOption.model)
    : -1;

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Authenticated session state and experimental model provider selection. Provider credentials live exclusively on the server."
      />

      <Card className="mb-4">
        <h2 className="text-base font-semibold text-slate-100">Session</h2>
        <p className="mt-1 text-sm text-slate-300">
          Authenticated as <strong>{session?.actor ?? "validating"}</strong> (<Mono>{session?.role ?? "—"}</Mono>). Credentials are stored only in <Mono>sessionStorage</Mono> for this browser tab and enforced by the server on every request.
        </p>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100">Analysis model configuration</h2>
          <Badge tone="green">Deployed default: deterministic offline classifier</Badge>
        </div>

        <div className="mt-3 space-y-3 text-sm">
          <p className="text-slate-300">
            Selecting an experimental provider/model does <strong>not</strong> activate LLM-backed analysis in the controlled pilot. It only records a configuration for reproducible offline evaluation.
          </p>

          {llm.isLoading && <Loading label="Detecting configured server providers" />}
          {llm.isError && <ErrorView error={llm.error} onRetry={() => llm.refetch()} />}

          {llm.data && (
            <>
              <div className="rounded-md border border-slate-800 bg-graphite-950 p-3 text-xs">
                <p className="text-slate-400">Currently recorded experimental selection</p>
                {llm.data.selected ? (
                  <p className="mt-1 text-slate-100">
                    Provider: <Mono>{llm.data.selected.provider}</Mono> · Model: <Mono>{llm.data.selected.model}</Mono>
                  </p>
                ) : (
                  <p className="mt-1 text-slate-300">None recorded (using deployed deterministic default only)</p>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Server-detected providers</h3>
                <ul className="space-y-1.5">
                  {llm.data.providers.map((p) => (
                    <li key={p.name} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800/80 bg-graphite-950/60 px-3 py-2 text-xs">
                      <Badge tone={p.discovery === "live" ? "green" : p.discovery === "builtin" ? "teal" : "amber"}>{p.discovery}</Badge>
                      <span className="font-medium text-slate-100">{p.name}</span>
                      <span className="text-slate-300">{p.api_key_configured ? "credential configured on server" : "no credential"}</span>
                      <span className="text-slate-400">
                        {p.models.length > 0 ? p.models.join(", ") : "no models discovered"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {!canModify && (
                <div className="flex items-center gap-2 rounded-md border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200" role="status">
                  <Lock size={14} className="shrink-0" />
                  <span>Changing the experimental model selection requires <Mono>supervisor</Mono> or <Mono>security_architect</Mono> role.</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  aria-label="Experimental provider and model"
                  disabled={!canModify || flatOptions.length === 0}
                  className="rounded-md border border-slate-600 bg-graphite-850 px-3 py-1.5 text-sm text-slate-100"
                  value={selectedIndex >= 0 ? String(selectedIndex) : ""}
                  onChange={(e) => {
                    const idx = e.target.value === "" ? -1 : Number(e.target.value);
                    const opt = idx >= 0 ? flatOptions[idx] : undefined;
                    setSelectedOption(opt ? { provider: opt.provider, model: opt.model } : null);
                  }}
                >
                  <option value="">Select provider and model…</option>
                  {flatOptions.map((opt, idx) => (
                    <option key={`${idx}-${opt.provider}-${opt.model}`} value={String(idx)}>
                      {opt.provider} ({opt.discovery}) — {opt.model}
                    </option>
                  ))}
                </select>
                <Button
                  disabled={!canModify || !selectedOption || save.isPending}
                  onClick={() => selectedOption && save.mutate(selectedOption)}
                >
                  Save experimental selection
                </Button>
              </div>

              {selectedOption && (
                <p className="text-xs text-slate-300">
                  Pending selection — Provider: <Mono>{selectedOption.provider}</Mono> · Model: <Mono>{selectedOption.model}</Mono>
                </p>
              )}

              {msg && (
                <p role={msg.kind === "err" ? "alert" : "status"} className={`text-sm ${msg.kind === "ok" ? "text-teal-300" : "text-red-300"}`}>
                  {msg.text}
                </p>
              )}
              <p className="text-xs text-slate-400">{llm.data.note}</p>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
