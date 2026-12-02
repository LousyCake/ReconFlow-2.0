import { isIP } from "node:net";
import { z } from "zod";

const bool = (def: "true" | "false") => z.enum(["true", "false"]).default(def).transform((v) => v === "true");

const EnvSchema = z.object({
  RECONFLOW_HOST: z.string().default("127.0.0.1"),
  RECONFLOW_PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  DATABASE_URL: z.string().url().optional(),
  RECONFLOW_DATA_DIR: z.string().default("./data"),
  RECONFLOW_ALLOW_REMOTE: bool("false"),
  RECONFLOW_SECURE_COOKIES: bool("false"),
  RECONFLOW_SESSION_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  RECONFLOW_WEB_DIR: z.string().optional(),
  RECONFLOW_WORKER: bool("true"),
  RECONFLOW_SCRYPT_LOG2N: z.coerce.number().int().min(10).max(20).default(17),
  /**
   * Extra Host header names accepted besides loopback (comma-separated, e.g. "reconflow.lab.internal"),
   * for use behind a reverse proxy. Protects against DNS-rebinding attacks on the UI/API.
   */
  RECONFLOW_ALLOWED_HOSTS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [])),
  /** Comma-separated resolver IPs (e.g. "1.1.1.1,9.9.9.9"). Default: the operating system's resolvers. */
  RECONFLOW_DNS_SERVERS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []))
    .refine((list) => list.every((s) => isIP(s) !== 0), "must be a comma-separated list of IP addresses"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Config = z.infer<typeof EnvSchema>;

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const cfg = parsed.data;
  if (!LOOPBACK.has(cfg.RECONFLOW_HOST) && !cfg.RECONFLOW_ALLOW_REMOTE) {
    throw new Error(
      `Refusing to bind to ${cfg.RECONFLOW_HOST}. ReconFlow binds to localhost by default; set RECONFLOW_ALLOW_REMOTE=true only behind an authenticated reverse proxy.`,
    );
  }
  if (cfg.RECONFLOW_HOST !== "localhost" && isIP(cfg.RECONFLOW_HOST) === 0) {
    throw new Error("RECONFLOW_HOST must be an IP address or localhost");
  }
  return cfg;
}

export function testConfig(over: Partial<Config> = {}): Config {
  return { ...EnvSchema.parse({ RECONFLOW_SCRYPT_LOG2N: "10", LOG_LEVEL: "silent", RECONFLOW_WORKER: "false" }), ...over };
}
