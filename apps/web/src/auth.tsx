import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, type ReactNode } from "react";
import { api, setCsrfToken } from "./lib/api";

interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  user: { id: string; username: string } | null;
  csrfToken: string | null;
}

interface AuthCtx {
  status: AuthStatus | undefined;
  loading: boolean;
  refresh: () => Promise<unknown>;
  signIn: (username: string, password: string) => Promise<void>;
  setup: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["auth"], queryFn: () => api<AuthStatus>("/api/auth/status"), staleTime: 60_000 });

  useEffect(() => setCsrfToken(q.data?.csrfToken ?? null), [q.data?.csrfToken]);
  useEffect(() => {
    const onUnauth = () => void qc.invalidateQueries({ queryKey: ["auth"] });
    window.addEventListener("reconflow:unauthenticated", onUnauth);
    return () => window.removeEventListener("reconflow:unauthenticated", onUnauth);
  }, [qc]);

  const after = useCallback(
    async (r: { csrfToken: string }) => {
      setCsrfToken(r.csrfToken);
      qc.clear();
      await q.refetch();
    },
    [qc, q],
  );

  const value: AuthCtx = {
    status: q.data,
    loading: q.isLoading,
    refresh: q.refetch,
    signIn: async (username, password) => after(await api<{ csrfToken: string }>("/api/auth/login", { method: "POST", body: { username, password } })),
    setup: async (username, password) => after(await api<{ csrfToken: string }>("/api/auth/setup", { method: "POST", body: { username, password } })),
    signOut: async () => {
      await api("/api/auth/logout", { method: "POST" });
      setCsrfToken(null);
      qc.clear();
      await q.refetch();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
