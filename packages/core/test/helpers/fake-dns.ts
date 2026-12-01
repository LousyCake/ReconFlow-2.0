import type { DnsClient, RecordType } from "../../src/index.js";

type Zone = Record<string, Partial<Record<RecordType, string[]>>>;

/**
 * In-memory DNS. Keys may be exact names or "*.zone" wildcards (exact names win,
 * matching real DNS semantics closely enough for tests).
 */
export function fakeDns(zone: Zone): DnsClient & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async query(hostname, type) {
      queries.push(`${type} ${hostname}`);
      const exact = zone[hostname];
      if (exact) return exact[type] ?? [];
      const labels = hostname.split(".");
      for (let i = 1; i < labels.length - 1; i++) {
        const wc = zone[`*.${labels.slice(i).join(".")}`];
        if (wc) return wc[type] ?? [];
      }
      return [];
    },
  };
}
