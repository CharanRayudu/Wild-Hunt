import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getToken, setToken } from "./api";
import type { Session } from "./types";

interface AuthState { session: Session | null; login: (t: string) => void; logout: () => void }
const Ctx = createContext<AuthState>({ session: null, login: () => {}, logout: () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [hasToken, setHasToken] = useState(!!getToken());
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["session"], queryFn: api.session, enabled: hasToken, retry: false });
  return (
    <Ctx.Provider value={{
      session: data ?? null,
      login: (t) => { setToken(t); setHasToken(true); qc.invalidateQueries(); },
      logout: () => { setToken(null); setHasToken(false); qc.clear(); },
    }}>{children}</Ctx.Provider>
  );
}

interface EngState { engagementId: string | null; setEngagementId: (id: string | null) => void }
const EngCtx = createContext<EngState>({ engagementId: null, setEngagementId: () => {} });
export const useEngagement = () => useContext(EngCtx);
export function EngagementProvider({ children }: { children: ReactNode }) {
  const [engagementId, set] = useState<string | null>(localStorage.getItem("horse.engagement"));
  return <EngCtx.Provider value={{ engagementId, setEngagementId: (id) => { id ? localStorage.setItem("horse.engagement", id) : localStorage.removeItem("horse.engagement"); set(id); } }}>{children}</EngCtx.Provider>;
}
