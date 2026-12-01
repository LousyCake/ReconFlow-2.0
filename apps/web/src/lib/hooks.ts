import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Modules, Scan, Scope, Settings } from "./types";

export const useScopes = () => useQuery({ queryKey: ["scopes"], queryFn: () => api<Scope[]>("/api/scopes") });
export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/api/settings") });

export interface NewScanInput {
  scopeId: string;
  config: { modules: Modules; ports?: number[]; concurrency: number; timeoutMs: number; maxHosts?: number };
}

export function useStartScan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NewScanInput) => api<Scan>("/api/scans", { method: "POST", body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["scans"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export const isActive = (s: { status: string }) => s.status === "queued" || s.status === "running";
