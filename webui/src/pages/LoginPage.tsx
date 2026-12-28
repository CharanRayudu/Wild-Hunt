import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ShieldCheck, WifiOff } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Button, Card, Input } from "../components/ui/primitives";
import { api, setToken } from "../lib/api";
import { ApiError } from "../lib/types";

export function LoginPage() {
  const [token, setTok] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ kind: "offline" | "denied" | "server"; text: string } | null>(null);
  const { login, authNotice, clearNotice } = useAuth();
  const nav = useNavigate();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    clearNotice();
    setToken(trimmed);
    try {
      const validated = await api.session(false);
      login(trimmed, validated);
      nav("/");
    } catch (err) {
      setToken(null);
      if (err instanceof ApiError && err.kind === "offline") {
        setError({
          kind: "offline",
          text: "Backend service is unreachable. Verify horse-server is running and the /api proxy is connected.",
        });
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setError({
          kind: "denied",
          text: "Credential rejected by the server. Check the bearer token issued for your principal.",
        });
      } else {
        setError({
          kind: "server",
          text: `Server error while validating session: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto mt-20 max-w-md p-4">
      <Card>
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="text-accent-500" />
          <h1 className="text-lg font-semibold text-slate-100">HORSE Assurance Workspace</h1>
        </div>
        <p className="mb-4 text-sm text-slate-300">
          Enter the bearer token issued for your principal. It is held only in this browser session (<code className="font-mono text-xs">sessionStorage</code>) and validated by the server on every request.
        </p>
        {authNotice && (
          <div role="status" className="mb-4 rounded-md border border-amber-800/70 bg-amber-950/40 p-3 text-sm text-amber-200">
            {authNotice}
          </div>
        )}
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm text-slate-200">
            Access token
            <Input
              type="password"
              autoComplete="off"
              className="mt-1"
              value={token}
              onChange={(e) => setTok(e.target.value)}
              required
            />
          </label>
          {error && (
            <div
              role="alert"
              data-error-kind={error.kind}
              className="flex items-start gap-2 rounded-md border border-red-900/70 bg-red-950/40 p-3 text-sm text-red-200"
            >
              {error.kind === "offline" ? <WifiOff size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
              <span>{error.text}</span>
            </div>
          )}
          <Button type="submit" disabled={submitting} className="w-full justify-center">
            {submitting ? "Verifying session…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-4 text-xs text-slate-400">
          Pilot session boundary: enterprise deployments require an IdP-backed HttpOnly session layer rather than browser-held bearer tokens.
        </p>
      </Card>
    </main>
  );
}
