import { lookup } from "node:dns/promises";
import { Resolver as NodeResolver } from "node:dns/promises";

export type RecordType = "A" | "AAAA" | "CNAME" | "MX" | "NS" | "TXT";

export interface DnsRecordSet {
  A: string[];
  AAAA: string[];
  CNAME: string[];
  MX: string[];
  NS: string[];
  TXT: string[];
}

export interface DnsHealth {
  /** A/AAAA queries answered by the OS resolver because the configured resolver failed. */
  fallbacks: number;
  /** Queries that failed outright (no answer could be obtained). */
  failures: number;
  lastError?: string;
}

/** Injectable DNS client; values are normalized strings (MX = "priority host"). */
export interface DnsClient {
  query(hostname: string, type: RecordType): Promise<string[]>;
  health?(): DnsHealth;
}

/** Answer codes meaning "no records", which are not errors. */
const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "ENONAME", "NXDOMAIN"]);
/** Resolver unreachable or broken (e.g. a VPN leaving 127.0.0.1 configured as DNS server). */
const CONNECTIVITY_CODES = new Set(["ECONNREFUSED", "ETIMEOUT", "ETIMEDOUT", "ECONNRESET", "ESERVFAIL", "EREFUSED", "EBADRESP", "ECANCELLED"]);

export class DnsQueryError extends Error {
  constructor(
    readonly code: string,
    readonly hostname: string,
    readonly type: RecordType,
  ) {
    super(`DNS ${type} query for ${hostname} failed: ${code}`);
    this.name = "DnsQueryError";
  }
}

const lowerHost = (h: string) => h.toLowerCase().replace(/\.$/, "");

export function createSystemDnsClient(options: { timeoutMs?: number; tries?: number; servers?: readonly string[] } = {}): DnsClient {
  const resolver = new NodeResolver({ timeout: options.timeoutMs ?? 3000, tries: options.tries ?? 2 });
  if (options.servers?.length) resolver.setServers([...options.servers]);
  const health: DnsHealth = { fallbacks: 0, failures: 0 };

  const direct = async (hostname: string, type: RecordType): Promise<string[]> => {
    switch (type) {
      case "A":
        return resolver.resolve4(hostname);
      case "AAAA":
        return resolver.resolve6(hostname);
      case "CNAME":
        return (await resolver.resolveCname(hostname)).map(lowerHost);
      case "MX":
        return (await resolver.resolveMx(hostname)).sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${lowerHost(m.exchange)}`);
      case "NS":
        return (await resolver.resolveNs(hostname)).map(lowerHost);
      case "TXT":
        return (await resolver.resolveTxt(hostname)).map((chunks) => chunks.join(""));
    }
  };

  return {
    health: () => ({ ...health }),
    async query(hostname, type) {
      try {
        return await direct(hostname, type);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? "EUNKNOWN";
        if (EMPTY_CODES.has(code)) return [];
        // Addresses can still be obtained from the operating system resolver.
        if ((type === "A" || type === "AAAA") && CONNECTIVITY_CODES.has(code)) {
          try {
            const res = await lookup(hostname, { all: true, family: type === "A" ? 4 : 6 });
            health.fallbacks++;
            return res.map((r) => r.address);
          } catch (e) {
            const c = (e as NodeJS.ErrnoException).code ?? "";
            if (EMPTY_CODES.has(c)) {
              health.fallbacks++;
              return [];
            }
          }
        }
        health.failures++;
        health.lastError = code;
        throw new DnsQueryError(code, hostname, type);
      }
    },
  };
}

export interface QueryResult {
  records: Partial<DnsRecordSet>;
  /** Record types whose lookup failed (as opposed to returning no records). */
  failed: RecordType[];
}

/** Query several record types; failures are reported per type instead of failing the whole lookup. */
export async function queryAll(client: DnsClient, hostname: string, types: readonly RecordType[]): Promise<QueryResult> {
  const records: Partial<DnsRecordSet> = {};
  const failed: RecordType[] = [];
  await Promise.all(
    types.map(async (t) => {
      try {
        records[t] = await client.query(hostname, t);
      } catch {
        records[t] = [];
        failed.push(t);
      }
    }),
  );
  return { records, failed };
}
