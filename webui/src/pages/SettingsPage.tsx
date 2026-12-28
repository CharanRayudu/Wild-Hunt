import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Badge, Button, Card } from "../components/ui/primitives";
import { ErrorView, Loading } from "../components/StateViews";

export function SettingsPage() {
  const { session } = useAuth();
  const llm = useQuery({ queryKey: ["llm"], queryFn: api.llmProviders, retry: false });
  const [choice, setChoice] = useState("");
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: () => { const [p, m] = choice.split(":"); return api.llmSelection(p, m); },
    onSuccess: () => setMsg("Experimental selection recorded. Deployed engine unchanged."),
    onError: (e) => setMsg(String(e)),
  });
  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">Settings</h1>
      <Card className="mb-4">
        <h2 className="font-medium">Session</h2>
        <p className="mt-1 text-sm text-slate-400">Authenticated as {session?.actor ?? "validating"} ({session?.role ?? "-"}). Credentials are held only in this browser session and enforced by the server.</p>
      </Card>
      <Card>
        <h2 className="font-medium">Analysis model configuration</h2>
        <div className="mt-3 space-y-2 text-sm">
          <p><span className="text-slate-400">Currently deployed:</span> <Badge tone="green">deterministic offline classifier</Badge></p>
          <p className="text-slate-400">An experimental selection does <strong>not</strong> activate LLM-backed analysis. It only records a configuration for future measured evaluation.</p>
          {llm.isLoading && <Loading label="Detecting providers" />}
          {llm.isError && <ErrorView error={llm.error} onRetry={() => llm.refetch()} />}
          {llm.data && <>
            <p><span className="text-slate-400">Experimentally selected:</span> {llm.data.selected ? `${llm.data.selected.provider} / ${llm.data.selected.model}` : "none"}</p>
            <ul className="space-y-1">
              {llm.data.providers.map((p) => (
                <li key={p.name} className="flex flex-wrap items-center gap-2">
                  <Badge tone={p.discovery === "live" ? "green" : p.discovery === "builtin" ? "teal" : "amber"}>{p.discovery}</Badge>
                  <span>{p.name}</span><span className="text-slate-400">{p.api_key_configured ? "credential configured on server" : "no credential"}</span>
                  <span className="text-slate-400">{p.models.length ? p.models.join(", ") : "no models discovered"}</span>
                </li>))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-2">
              <select aria-label="Experimental provider and model" className="rounded-md border border-slate-600 bg-graphite-850 px-3 py-1.5 text-sm" value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Select provider / model</option>
                {llm.data.providers.flatMap((p) => p.models.map((m) => <option key={`${p.name}:${m}`} value={`${p.name}:${m}`}>{p.name} - {m}</option>))}
              </select>
              <Button disabled={!choice || save.isPending} onClick={() => save.mutate()}>Save experimental selection</Button>
            </div>
            {msg && <p role="status" className="text-teal-300">{msg}</p>}
            <p className="text-xs text-slate-500">{llm.data.note}</p>
          </>}
        </div>
      </Card>
    </div>
  );
}
