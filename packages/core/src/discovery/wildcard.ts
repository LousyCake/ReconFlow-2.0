import { randomBytes } from "node:crypto";
import type { DnsClient } from "./dns.js";

export interface WildcardProfile {
  zone: string;
  isWildcard: boolean;
  /** Addresses returned for random, non-existent labels. */
  addresses: Set<string>;
  cnames: Set<string>;
  probes: number;
}

const randomLabel = () => `rf-${randomBytes(6).toString("hex")}`;

/**
 * Detect wildcard DNS for `zone` by resolving random labels that cannot legitimately exist.
 * Any answer means the zone has a wildcard record.
 */
export async function detectWildcard(client: DnsClient, zone: string, probes = 3): Promise<WildcardProfile> {
  const addresses = new Set<string>();
  const cnames = new Set<string>();
  let hits = 0;
  await Promise.all(
    Array.from({ length: probes }, async () => {
      const name = `${randomLabel()}.${zone}`;
      const [a, aaaa, cname] = await Promise.all([
        client.query(name, "A"),
        client.query(name, "AAAA"),
        client.query(name, "CNAME"),
      ]);
      if (a.length || aaaa.length || cname.length) hits++;
      [...a, ...aaaa].forEach((x) => addresses.add(x));
      cname.forEach((x) => cnames.add(x));
    }),
  );
  return { zone, isWildcard: hits > 0, addresses, cnames, probes };
}

/**
 * True when a name's answer is fully explained by the wildcard (so the name is not evidence
 * of a real host). Names with any address/CNAME outside the wildcard set are treated as real.
 */
export function matchesWildcard(
  profile: WildcardProfile,
  answer: { addresses: readonly string[]; cnames: readonly string[] },
): boolean {
  if (!profile.isWildcard) return false;
  if (answer.addresses.length === 0 && answer.cnames.length === 0) return false;
  const addrOk = answer.addresses.every((a) => profile.addresses.has(a));
  const cnameOk = answer.cnames.every((c) => profile.cnames.has(c));
  return addrOk && cnameOk;
}
