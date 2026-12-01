import { DEFAULT_PORTS } from "@reconflow/core";
import { z } from "zod";

export const ScanConfigSchema = z.object({
  modules: z
    .object({
      passive: z.boolean().default(true),
      bruteforce: z.boolean().default(true),
      http: z.boolean().default(true),
      tls: z.boolean().default(true),
      ports: z.boolean().default(false),
    })
    .default({ passive: true, bruteforce: true, http: true, tls: true, ports: false }),
  ports: z.array(z.number().int().min(1).max(65535)).min(1).max(100).default(DEFAULT_PORTS),
  concurrency: z.number().int().min(1).max(20).default(5),
  timeoutMs: z.number().int().min(1000).max(60_000).default(10_000),
  maxHosts: z.number().int().min(1).max(5000).default(500),
});

export type ScanConfig = z.infer<typeof ScanConfigSchema>;

/** Which check-id prefixes each module owns (used for auto-resolving findings). */
export const MODULE_PREFIXES: Record<"discovery" | "http" | "tls" | "ports", string[]> = {
  discovery: ["dns.", "email."],
  http: ["http.", "exposure."],
  tls: ["tls."],
  ports: ["port."],
};
