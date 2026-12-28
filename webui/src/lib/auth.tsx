import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getToken, onSessionInvalidated, setToken } from "./api";
import { ApiError, type Session } from "./types";

const ENG_KEY = "horse.engagement";
const ACTOR_KEY = "horse.actor";

interface AuthState {
  session: Session | null;
  hasToken: boolean;
  sessionLoading: boolean;
  sessionError: ApiError | null;
  authNotice: string | null;
  clearNotice: () => void;
  retrySession: () => void;
  login: (token: string, validatedSession?: Session) => void;
  logout: (notice?: string) => void;
}

const AuthCtx = createContext<AuthState>({
  session: null,
  hasToken: false,
  sessionLoading: false,
  sessionError: null,
  authNotice: null,
  clearNotice: () => {},
  retrySession: () => {},
  login: () => {},
  logout: () => {},
});
export const useAuth = () => useContext(AuthCtx);

interface EngState {
  engagementId: string | null;
  setEngagementId: (id: string | null) => void;
}
const EngCtx = createContext<EngState>({ engagementId: null, setEngagementId: () => {} });
export const useEngagement = () => useContext(EngCtx);

export function SessionAndEngagementProvider({ children }: { children: ReactNode }) {
  const [hasToken, setHasToken] = useState(!!getToken());
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [engagementId, setEngState] = useState<string | null>(() => sessionStorage.getItem(ENG_KEY) ?? localStorage.getItem(ENG_KEY));
  const qc = useQueryClient();

  const setEngagementId = useCallback((id: string | null) => {
    // Keep engagement selection scoped to the browser session, not persisted across identities.
    localStorage.removeItem(ENG_KEY);
    if (id) sessionStorage.setItem(ENG_KEY, id);
    else sessionStorage.removeItem(ENG_KEY);
    setEngState(id);
  }, []);

  const logout = useCallback((notice?: string) => {
    setToken(null);
    sessionStorage.removeItem(ACTOR_KEY);
    setEngagementId(null);
    setHasToken(false);
    setAuthNotice(notice ?? null);
    qc.clear();
  }, [qc, setEngagementId]);

  const login = useCallback((token: string, validatedSession?: Session) => {
    const prevActor = sessionStorage.getItem(ACTOR_KEY);
    setToken(token);
    setHasToken(true);
    setAuthNotice(null);
    // Always clear stale engagement context and cached queries on identity change or fresh sign-in.
    if (!validatedSession || prevActor !== validatedSession.actor) {
      setEngagementId(null);
    }
    qc.clear();
    if (validatedSession) {
      sessionStorage.setItem(ACTOR_KEY, validatedSession.actor);
      qc.setQueryData(["session"], validatedSession);
    }
  }, [qc, setEngagementId]);

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => api.session(false),
    enabled: hasToken,
    retry: false,
  });

  // Clear stale engagement context if resolved principal identity differs from prior actor.
  useEffect(() => {
    const actor = sessionQuery.data?.actor;
    if (!actor) return;
    const prev = sessionStorage.getItem(ACTOR_KEY);
    if (prev && prev !== actor) {
      setEngagementId(null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" && q.queryKey[0] !== "health" });
    }
    sessionStorage.setItem(ACTOR_KEY, actor);
  }, [sessionQuery.data?.actor, qc, setEngagementId]);

  // Centralized handling of invalidated credentials from /session.
  useEffect(() => {
    if (!hasToken || !sessionQuery.isError) return;
    const err = sessionQuery.error;
    // On /session, any 401 or 403 means the credential itself is invalid or revoked.
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      logout("Your session credential is invalid or has been revoked. Sign in again.");
    }
  }, [hasToken, sessionQuery.isError, sessionQuery.error, logout]);

  // Centralized listener for unauthenticated responses on any other API call.
  useEffect(() => {
    return onSessionInvalidated(() => {
      logout("Your session credential was rejected by the server. Sign in again.");
    });
  }, [logout]);

  const sessionError = sessionQuery.isError && sessionQuery.error instanceof ApiError
    ? sessionQuery.error
    : null;

  return (
    <AuthCtx.Provider
      value={{
        session: hasToken ? (sessionQuery.data ?? null) : null,
        hasToken,
        sessionLoading: hasToken && sessionQuery.isLoading,
        sessionError,
        authNotice,
        clearNotice: () => setAuthNotice(null),
        retrySession: () => { sessionQuery.refetch(); },
        login,
        logout,
      }}
    >
      <EngCtx.Provider value={{ engagementId, setEngagementId }}>
        {children}
      </EngCtx.Provider>
    </AuthCtx.Provider>
  );
}
