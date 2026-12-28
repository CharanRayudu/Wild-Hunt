import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Button, Card, Input } from "../components/ui/primitives";
import { api, setToken } from "../lib/api";

export function LoginPage() {
  const [token, setTok] = useState("");
  const [error, setError] = useState("");
  const { login } = useAuth();
  const nav = useNavigate();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setToken(token.trim());
    try {
      await api.session();
      login(token.trim());
      nav("/");
    } catch {
      setToken(null);
      setError("That credential was not accepted by the server. Check the token issued for your principal.");
    }
  }
  return (
    <main className="mx-auto mt-24 max-w-md p-4">
      <Card>
        <div className="mb-3 flex items-center gap-2"><ShieldCheck className="text-accent-500" /><h1 className="text-lg font-semibold">HORSE Assurance Workspace</h1></div>
        <p className="mb-4 text-sm text-slate-400">Enter the access token issued for your principal. It stays in this browser session and is enforced by the server on every request.</p>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm">Access token<Input type="password" autoComplete="off" value={token} onChange={(e) => setTok(e.target.value)} required /></label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <Button type="submit" className="w-full justify-center">Sign in</Button>
        </form>
      </Card>
    </main>
  );
}
