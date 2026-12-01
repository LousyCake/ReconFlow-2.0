import { normalizeScope } from "../net/scope.js";
import { safeFetch, type SafeFetchOptions } from "../net/safe-fetch.js";

/** Default subdomain wordlist: short on purpose; discovery must stay polite. */
export const DEFAULT_WORDLIST = [
  "www", "mail", "webmail", "smtp", "imap", "pop", "mx", "ns1", "ns2", "vpn", "remote", "gateway",
  "api", "api-dev", "dev", "test", "staging", "stage", "uat", "qa", "beta", "demo", "sandbox",
  "admin", "portal", "dashboard", "app", "apps", "cdn", "static", "assets", "img", "media",
  "files", "upload", "download", "docs", "wiki", "help", "support", "status", "blog", "shop",
  "store", "auth", "login", "sso", "id", "accounts", "git", "gitlab", "jenkins", "ci", "jira",
  "confluence", "grafana", "kibana", "prometheus", "monitor", "db", "mysql", "redis", "backup",
  "intranet", "internal", "old", "legacy", "m", "mobile", "crm", "erp", "hr", "owa", "autodiscover",
];

export interface SourceResult {
  source: string;
  names: string[];
  error?: string;
}

/**
 * Certificate Transparency via crt.sh (free, no API key). This is a passive source:
 * the request goes to crt.sh, never to the target.
 */
export async function fetchCrtSh(
  domain: string,
  options: { fetchOptions?: Partial<SafeFetchOptions>; signal?: AbortSignal } = {},
): Promise<SourceResult> {
  const scope = normalizeScope({ rootDomains: ["crt.sh"], allowedPorts: [443] });
  try {
    const res = await safeFetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json`, {
      scope,
      timeoutMs: 45_000,
      maxBodyBytes: 16 * 1024 * 1024,
      ...(options.signal ? { signal: options.signal } : {}),
      ...options.fetchOptions,
    });
    if (res.status !== 200) return { source: "crt.sh", names: [], error: `HTTP ${res.status}` };
    if (res.bodyTruncated) return { source: "crt.sh", names: [], error: "response too large" };
    return { source: "crt.sh", names: parseCrtShJson(res.body.toString("utf8")) };
  } catch (err) {
    if ((err as { code?: string }).code === "CANCELLED") throw err;
    return { source: "crt.sh", names: [], error: (err as Error).message };
  }
}

export function parseCrtShJson(json: string): string[] {
  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const names = new Set<string>();
  for (const row of rows) {
    const value = (row as { name_value?: unknown })?.name_value;
    if (typeof value !== "string") continue;
    for (const line of value.split("\n")) {
      const n = line.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
      if (n && !n.includes("*") && !n.includes("@") && !n.includes(" ")) names.add(n);
    }
  }
  return [...names];
}
