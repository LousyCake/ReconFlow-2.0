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

/** Injectable DNS client; values are normalized strings (MX = "priority host"). */
export interface DnsClient {
  query(hostname: string, type: RecordType): Promise<string[]>;
}

const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "ENONAME", "NXDOMAIN", "ESERVFAIL", "EREFUSED"]);

const lowerHost = (h: string) => h.toLowerCase().replace(/\.$/, "");

export function createSystemDnsClient(options: { timeoutMs?: number; tries?: number; servers?: string[] } = {}): DnsClient {
  const resolver = new NodeResolver({ timeout: options.timeoutMs ?? 3000, tries: options.tries ?? 2 });
  if (options.servers?.length) resolver.setServers(options.servers);
  return {
    async query(hostname, type) {
      try {
        switch (type) {
          case "A":
            return await resolver.resolve4(hostname);
          case "AAAA":
            return await resolver.resolve6(hostname);
          case "CNAME":
            return (await resolver.resolveCname(hostname)).map(lowerHost);
          case "MX":
            return (await resolver.resolveMx(hostname))
              .sort((a, b) => a.priority - b.priority)
              .map((m) => `${m.priority} ${lowerHost(m.exchange)}`);
          case "NS":
            return (await resolver.resolveNs(hostname)).map(lowerHost);
          case "TXT":
            return (await resolver.resolveTxt(hostname)).map((chunks) => chunks.join(""));
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? "";
        if (EMPTY_CODES.has(code)) return [];
        throw err;
      }
    },
  };
}

export async function queryAll(
  client: DnsClient,
  hostname: string,
  types: readonly RecordType[],
): Promise<Partial<DnsRecordSet>> {
  const out: Partial<DnsRecordSet> = {};
  await Promise.all(
    types.map(async (t) => {
      out[t] = await client.query(hostname, t);
    }),
  );
  return out;
}
