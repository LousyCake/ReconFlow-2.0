import { checkAddress } from "../net/ip-policy.js";
import { isHostInScope, type NormalizedScope } from "../net/scope.js";
import { mapLimit, throwIfCancelled } from "../util/concurrency.js";
import type { AssetStatus, FindingInput, Relation } from "../model/types.js";
import { queryAll, type DnsClient, type DnsRecordSet, type RecordType } from "./dns.js";
export type { RecordType };
import { DEFAULT_WORDLIST, fetchCrtSh, type SourceResult } from "./sources.js";
import { detectWildcard, matchesWildcard, type WildcardProfile } from "./wildcard.js";

export interface DiscoveryOptions {
  dns: DnsClient;
  passiveSources?: boolean;
  bruteforce?: boolean;
  wordlist?: readonly string[];
  concurrency?: number;
  maxHosts?: number;
  signal?: AbortSignal;
  /** Override for tests. */
  passiveSource?: (domain: string, signal?: AbortSignal) => Promise<SourceResult>;
  onProgress?: (done: number, total: number) => void;
}

export interface DiscoveredHost {
  hostname: string;
  status: AssetStatus;
  sources: string[];
  records: Partial<DnsRecordSet>;
  addresses: string[];
  /** Addresses that fail the network policy; the host will not be actively probed. */
  blockedAddresses: string[];
  wildcard: boolean;
  relations: Relation[];
  /** Record types whose lookup failed; absence of those records is unknown, not confirmed. */
  dnsFailures: RecordType[];
}

export interface DiscoveryResult {
  hosts: DiscoveredHost[];
  wildcards: WildcardProfile[];
  sourceErrors: { source: string; error: string }[];
  findings: FindingInput[];
  truncated: boolean;
}

const HOST_TYPES: RecordType[] = ["A", "AAAA", "CNAME"];
const ROOT_TYPES: RecordType[] = ["A", "AAAA", "CNAME", "MX", "NS", "TXT"];

function parentOf(host: string, roots: string[]): string | undefined {
  return roots.find((r) => host !== r && host.endsWith(`.${r}`));
}

export async function discoverAssets(scope: NormalizedScope, opts: DiscoveryOptions): Promise<DiscoveryResult> {
  const {
    dns,
    passiveSources = true,
    bruteforce = true,
    wordlist = DEFAULT_WORDLIST,
    concurrency = 10,
    maxHosts = 1000,
    signal,
  } = opts;
  const passive = opts.passiveSource ?? ((d: string, s?: AbortSignal) => fetchCrtSh(d, s ? { signal: s } : {}));

  const roots = scope.rootDomains;
  const candidates = new Map<string, Set<string>>();
  const add = (name: string, source: string) => {
    const host = name.toLowerCase().replace(/\.$/, "");
    if (!isHostInScope(host, scope)) return;
    if (!candidates.has(host)) candidates.set(host, new Set());
    candidates.get(host)!.add(source);
  };

  roots.forEach((r) => add(r, "seed"));
  const sourceErrors: DiscoveryResult["sourceErrors"] = [];

  if (passiveSources) {
    for (const root of roots) {
      throwIfCancelled(signal);
      const res = await passive(root, signal);
      if (res.error) sourceErrors.push({ source: res.source, error: res.error });
      res.names.forEach((n) => add(n, res.source));
    }
  }
  if (bruteforce) {
    for (const root of roots) for (const word of wordlist) add(`${word}.${root}`, "wordlist");
  }

  throwIfCancelled(signal);
  let dnsFailures = 0;
  let lastDnsError = "";
  const noteFailure = (err: unknown) => {
    dnsFailures++;
    lastDnsError = (err as { code?: string }).code ?? (err as Error).message;
  };
  // Wildcard probes must not abort discovery if the resolver misbehaves.
  const tolerantDns: DnsClient = {
    query: (h, t) =>
      dns.query(h, t).catch((err: unknown) => {
        noteFailure(err);
        return [];
      }),
  };
  const wildcards = await Promise.all(roots.map((r) => detectWildcard(tolerantDns, r)));
  const wildcardFor = (host: string) => {
    const root = parentOf(host, roots);
    return root ? wildcards.find((w) => w.zone === root) : undefined;
  };

  const resolveHost = async (host: string): Promise<DiscoveredHost> => {
    const { records, failed } = await queryAll(dns, host, roots.includes(host) ? ROOT_TYPES : HOST_TYPES);
    failed.forEach(() => noteFailure({ code: dns.health?.().lastError ?? "query failed" }));
    const addresses = [...(records.A ?? []), ...(records.AAAA ?? [])];
    const cnames = records.CNAME ?? [];
    const sources = [...(candidates.get(host) ?? [])];
    const relations: Relation[] = [
      ...cnames.map((t) => ({ type: "cname" as const, target: t })),
      ...(records.MX ?? []).map((m) => ({ type: "mx" as const, target: m.split(" ")[1] ?? m })),
      ...(records.NS ?? []).map((t) => ({ type: "ns" as const, target: t })),
      ...addresses.map((a) => ({ type: "resolves_to" as const, target: a })),
    ];
    const parent = parentOf(host, roots);
    if (parent) relations.push({ type: "parent", target: parent });

    const wc = wildcardFor(host);
    // Names only seen via wordlist that are fully explained by a wildcard are not real hosts.
    const onlyGuessed = sources.every((s) => s === "wordlist");
    const isWildcard = !!wc && matchesWildcard(wc, { addresses, cnames });
    let status: AssetStatus = addresses.length || cnames.length ? "resolved" : "discovered";
    if (isWildcard) status = "inferred";

    const blockedAddresses = addresses.filter(
      (a) => !checkAddress(a, { allowedCidrs: scope.allowedCidrs }).allowed,
    );
    return {
      hostname: host,
      status,
      sources,
      records,
      addresses,
      blockedAddresses,
      wildcard: isWildcard && onlyGuessed,
      relations,
      dnsFailures: failed,
    };
  };

  let queue = [...candidates.keys()];
  const truncated = queue.length > maxHosts;
  queue = queue.slice(0, maxHosts);
  const results = new Map<string, DiscoveredHost>();
  let done = 0;

  while (queue.length) {
    const batch = queue;
    queue = [];
    const resolved = await mapLimit(
      batch,
      concurrency,
      async (h) => {
        const r = await resolveHost(h);
        opts.onProgress?.(++done, candidates.size);
        return r;
      },
      signal,
    );
    for (const r of resolved) {
      results.set(r.hostname, r);
      // Follow in-scope CNAME targets once (bounded by maxHosts).
      for (const rel of r.relations) {
        if (rel.type === "cname" && !results.has(rel.target) && !candidates.has(rel.target) && results.size + queue.length < maxHosts && isHostInScope(rel.target, scope)) {
          add(rel.target, `cname:${r.hostname}`);
          queue.push(rel.target);
        }
      }
    }
  }

  // Drop guessed names that only exist because of a wildcard; keep CT-sourced ones as inferred.
  const hosts = [...results.values()]
    .filter((h) => !h.wildcard && !(h.status === "discovered" && h.sources.every((s) => s === "wordlist")))
    .sort((a, b) => a.hostname.localeCompare(b.hostname));

  const findings = dnsFindings(hosts, wildcards);
  for (const root of roots) {
    throwIfCancelled(signal);
    const rootHost = results.get(root);
    let dmarc: string[] | null;
    try {
      dmarc = await dns.query(`_dmarc.${root}`, "TXT");
    } catch (err) {
      noteFailure(err);
      dmarc = null;
    }
    // Unknown (failed lookup) is not the same as "no record": never report missing SPF/DMARC on a failed query.
    const txt = rootHost && !rootHost.dnsFailures.includes("TXT") ? (rootHost.records.TXT ?? []) : null;
    findings.push(...emailSecurityFindings(root, txt, rootHost?.records.MX ?? [], dmarc));
  }
  if (dnsFailures > 0) {
    sourceErrors.push({
      source: "dns",
      error: `${dnsFailures} DNS lookup(s) failed (${lastDnsError}). Results may be incomplete; set RECONFLOW_DNS_SERVERS if your system resolver is unreachable.`,
    });
  }
  return { hosts, wildcards, sourceErrors, findings, truncated };
}

/**
 * SPF / DMARC posture of a root domain from its TXT records.
 * Pass `null` for a lookup that failed: the corresponding checks are skipped.
 */
export function emailSecurityFindings(root: string, txtOrNull: string[] | null, mx: string[], dmarcTxt: string[] | null): FindingInput[] {
  const out: FindingInput[] = [];
  const txt = txtOrNull ?? [];
  const spf = txt.filter((t) => /^v=spf1\b/i.test(t.trim()));
  const dmarc = (dmarcTxt ?? []).find((t) => /^v=DMARC1\b/i.test(t.trim()));
  const base = { asset: root, confidence: "confirmed" as const, detectionMethod: "DNS TXT lookup" };
  const sendsMail = mx.length > 0;

  if (txtOrNull === null) {
    // TXT lookup failed: SPF posture unknown.
  } else if (spf.length === 0) {
    out.push({
      ...base,
      checkId: "email.spf-missing",
      title: "No SPF record",
      severity: sendsMail ? "medium" : "low",
      description: "Without SPF, receiving mail servers cannot verify which hosts may send mail for this domain, making spoofing easier.",
      remediation: sendsMail
        ? "Publish an SPF record listing your mail senders, ending in -all or ~all."
        : "For domains that send no mail, publish \"v=spf1 -all\".",
      evidence: { summary: `No v=spf1 TXT record on ${root}`, data: { mx } },
      references: ["https://www.rfc-editor.org/rfc/rfc7208"],
    });
  } else if (spf.length > 1) {
    out.push({
      ...base,
      checkId: "email.spf-multiple",
      title: "Multiple SPF records",
      severity: "low",
      description: "RFC 7208 requires a single SPF record; multiple records cause a permerror and SPF evaluation fails.",
      remediation: "Merge the SPF records into one.",
      evidence: { summary: `${spf.length} SPF records found`, data: { spf } },
    });
  } else if (/\+all\b/i.test(spf[0]!)) {
    out.push({
      ...base,
      checkId: "email.spf-permissive",
      title: "SPF record allows any sender (+all)",
      severity: "medium",
      description: "\"+all\" authorizes every host on the internet to send mail as this domain.",
      remediation: "Replace +all with -all (or ~all while testing).",
      evidence: { summary: spf[0]! },
    });
  }

  if (dmarcTxt === null) {
    // _dmarc lookup failed: DMARC posture unknown.
  } else if (!dmarc) {
    out.push({
      ...base,
      checkId: "email.dmarc-missing",
      title: "No DMARC policy",
      severity: sendsMail ? "medium" : "low",
      description: "Without DMARC, receivers have no policy for mail that fails SPF/DKIM alignment, and the owner receives no reports.",
      remediation: "Publish _dmarc TXT \"v=DMARC1; p=quarantine; rua=mailto:...\" and move to p=reject once reports are clean.",
      evidence: { summary: `No v=DMARC1 TXT record at _dmarc.${root}` },
      references: ["https://www.rfc-editor.org/rfc/rfc7489"],
    });
  } else if (/;\s*p\s*=\s*none\b/i.test(dmarc)) {
    out.push({
      ...base,
      checkId: "email.dmarc-monitor-only",
      title: "DMARC policy is monitor-only (p=none)",
      severity: "info",
      description: "p=none reports but does not block spoofed mail.",
      remediation: "After reviewing aggregate reports, move to p=quarantine and then p=reject.",
      evidence: { summary: dmarc },
    });
  }
  return out;
}

function dnsFindings(hosts: DiscoveredHost[], wildcards: WildcardProfile[]): FindingInput[] {
  const findings: FindingInput[] = [];
  for (const h of hosts) {
    const internal = h.blockedAddresses.filter((a) => /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|f[cd])/i.test(a));
    if (internal.length) {
      findings.push({
        checkId: "dns.internal-address-disclosure",
        title: "Public DNS record points to a private IP address",
        severity: "low",
        confidence: "confirmed",
        asset: h.hostname,
        detectionMethod: "DNS A/AAAA resolution",
        description:
          "A publicly resolvable hostname returns RFC 1918 / unique-local addresses. This discloses internal addressing and may indicate split-horizon DNS leakage or a stale record.",
        remediation: "Move internal records to an internal-only DNS zone or remove stale entries.",
        evidence: { summary: `${h.hostname} resolves to ${internal.join(", ")}`, data: { addresses: internal } },
      });
    }
  }
  for (const w of wildcards.filter((x) => x.isWildcard)) {
    findings.push({
      checkId: "dns.wildcard-record",
      title: "Wildcard DNS record configured",
      severity: "info",
      confidence: "confirmed",
      asset: w.zone,
      detectionMethod: `Resolved ${w.probes} random non-existent labels`,
      description:
        "Any subdomain of this zone resolves. Wildcards hide which hosts really exist and can enable subdomain-based phishing or cookie-scoping issues if they point at shared infrastructure.",
      remediation: "Confirm the wildcard is intentional; prefer explicit records for each service.",
      evidence: {
        summary: `*.${w.zone} -> ${[...w.addresses, ...w.cnames].join(", ") || "(answers)"}`,
        data: { addresses: [...w.addresses], cnames: [...w.cnames] },
      },
    });
  }
  return findings;
}
