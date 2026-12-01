import { eq } from "drizzle-orm";
import {
  createSystemDnsClient,
  discoverAssets,
  exposureScore,
  inspectTls,
  mapLimit,
  normalizeScope,
  portFindings,
  probeHttp,
  scanPorts,
  systemResolver,
  throwIfCancelled,
  type DnsClient,
  type FindingInput,
  type Resolver,
  type Severity,
  type SourceResult,
} from "@reconflow/core";
import { scans, scopes, type Db } from "@reconflow/db";
import { MODULE_PREFIXES, ScanConfigSchema } from "./config.js";
import { autoResolve, upsertAsset, upsertFinding, type ScanRef } from "./persist.js";

/** Injection points for tests and lab use. */
export interface RunnerDeps {
  dns?: DnsClient;
  resolver?: Resolver;
  passiveSource?: (domain: string, signal?: AbortSignal) => Promise<SourceResult>;
  httpPorts?: { http?: number; https?: number };
  tlsPort?: number;
  /** Resolver IPs for the system DNS client (ignored when `dns` is injected). */
  dnsServers?: string[];
}

export async function runScan(db: Db, scanId: string, signal: AbortSignal, deps: RunnerDeps = {}): Promise<void> {
  const [scan] = await db.select().from(scans).where(eq(scans.id, scanId));
  if (!scan) throw new Error(`Scan ${scanId} not found`);
  const [scopeRow] = await db.select().from(scopes).where(eq(scopes.id, scan.scopeId));
  if (!scopeRow) throw new Error("Scope no longer exists");

  const cfg = ScanConfigSchema.parse(scan.config);
  const tlsPort = deps.tlsPort ?? 443;
  const scope = normalizeScope({
    rootDomains: scopeRow.rootDomains,
    excludedHosts: scopeRow.excludedHosts,
    allowedCidrs: scopeRow.allowedCidrs,
    allowedPorts: [...new Set([...scopeRow.httpPorts, ...(deps.httpPorts ? Object.values(deps.httpPorts) : []), tlsPort])],
  });
  const ref: ScanRef = { id: scan.id, ownerId: scan.ownerId, scopeId: scan.scopeId };
  const resolver = deps.resolver ?? systemResolver;
  const dns = deps.dns ?? createSystemDnsClient(deps.dnsServers?.length ? { servers: deps.dnsServers } : {});

  let lastWrite = 0;
  const progress = async (pct: number, stage: string, force = false) => {
    if (!force && Date.now() - lastWrite < 1000) return;
    lastWrite = Date.now();
    await db.update(scans).set({ progress: Math.min(99, Math.round(pct)), stage }).where(eq(scans.id, scanId));
  };

  await db
    .update(scans)
    .set({ status: "running", startedAt: new Date(), progress: 0, stage: "discovery", error: null })
    .where(eq(scans.id, scanId));

  const all: FindingInput[] = [];
  let newFindings = 0;
  const record = async (fs: FindingInput[]) => {
    for (const f of fs) {
      const r = await upsertFinding(db, ref, f);
      if (r.isNew) newFindings++;
      all.push(f);
    }
  };
  let newAssets = 0;
  const asset = async (a: Parameters<typeof upsertAsset>[2]) => {
    const r = await upsertAsset(db, ref, a);
    if (r.isNew) newAssets++;
  };

  // 1. Discovery
  const discovery = await discoverAssets(scope, {
    dns,
    passiveSources: cfg.modules.passive,
    bruteforce: cfg.modules.bruteforce,
    maxHosts: cfg.maxHosts,
    signal,
    ...(deps.passiveSource ? { passiveSource: deps.passiveSource } : {}),
    onProgress: (done, total) => void progress(5 + (35 * done) / Math.max(1, total), "discovery"),
  });
  for (const h of discovery.hosts) {
    await asset({
      kind: scope.rootDomains.includes(h.hostname) ? "domain" : "subdomain",
      value: h.hostname,
      status: h.status,
      sources: h.sources,
      data: { records: h.records, addresses: h.addresses, blockedAddresses: h.blockedAddresses, relations: h.relations },
    });
  }
  await record(discovery.findings);
  await progress(40, "http", true);

  const covered = new Set<string>(discovery.hosts.map((h) => h.hostname));
  const live = discovery.hosts.filter(
    (h) => h.addresses.length > 0 && h.blockedAddresses.length === 0 && h.status !== "inferred",
  );
  const skipped = discovery.hosts.filter((h) => h.blockedAddresses.length > 0).length;
  const httpsHosts: string[] = [];

  // 2. HTTP
  if (cfg.modules.http) {
    let done = 0;
    await mapLimit(
      live,
      cfg.concurrency,
      async (h) => {
        const p = await probeHttp(h.hostname, {
          scope,
          resolver,
          signal,
          timeoutMs: cfg.timeoutMs,
          ...(deps.httpPorts ? { ports: deps.httpPorts } : {}),
        });
        if (p.https) httpsHosts.push(h.hostname);
        if (p.http || p.https) {
          await asset({
            kind: scope.rootDomains.includes(h.hostname) ? "domain" : "subdomain",
            value: h.hostname,
            status: "verified",
            data: { http: { https: p.https, http: p.http, catchAll: p.catchAll, certificateInvalid: p.httpsCertificateInvalid }, technologies: p.technologies },
          });
        }
        await record(p.findings);
        await progress(40 + (30 * ++done) / Math.max(1, live.length), "http");
      },
      signal,
    );
  }
  await progress(70, "tls", true);

  // 3. TLS
  if (cfg.modules.tls) {
    const targets = cfg.modules.http ? httpsHosts : live.map((h) => h.hostname);
    let done = 0;
    await mapLimit(
      targets,
      cfg.concurrency,
      async (host) => {
        try {
          const t = await inspectTls(host, tlsPort, { scope, resolver, signal, timeoutMs: cfg.timeoutMs });
          await asset({
            kind: "service",
            value: `${host}:${tlsPort}`,
            status: "verified",
            sources: ["tls"],
            data: { service: "https", certificate: t.certificate, legacyProtocols: t.legacyProtocols, address: t.address },
          });
          covered.add(`${host}:${tlsPort}`);
          await record(t.findings);
        } catch (err) {
          if ((err as { code?: string }).code === "CANCELLED") throw err;
        }
        await progress(70 + (15 * ++done) / Math.max(1, targets.length), "tls");
      },
      signal,
    );
  }
  await progress(85, "ports", true);

  // 4. Ports (opt-in)
  let openPorts = 0;
  if (cfg.modules.ports) {
    let done = 0;
    await mapLimit(
      live,
      Math.min(cfg.concurrency, 4),
      async (h) => {
        const { address, results } = await scanPorts(h.hostname, { scope, resolver, signal, ports: cfg.ports });
        for (const r of results.filter((x) => x.state === "open")) {
          openPorts++;
          covered.add(`${h.hostname}:${r.port}`);
          await asset({
            kind: "service",
            value: `${h.hostname}:${r.port}`,
            status: "verified",
            sources: ["portscan"],
            data: { port: r.port, service: r.service, product: r.product, banner: r.banner, address },
          });
        }
        await record(portFindings(h.hostname, address, results));
        await progress(85 + (13 * ++done) / Math.max(1, live.length), "ports");
      },
      signal,
    );
  }

  throwIfCancelled(signal);

  // 5. Finalize
  const prefixes = [
    ...MODULE_PREFIXES.discovery,
    ...(cfg.modules.http ? MODULE_PREFIXES.http : []),
    ...(cfg.modules.tls ? MODULE_PREFIXES.tls : []),
    ...(cfg.modules.ports ? MODULE_PREFIXES.ports : []),
  ];
  const resolved = await autoResolve(db, ref, prefixes, [...covered]);
  const bySeverity = all.reduce<Record<Severity, number>>(
    (acc, f) => ({ ...acc, [f.severity]: acc[f.severity] + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  );
  await db
    .update(scans)
    .set({
      status: "completed",
      progress: 100,
      stage: "completed",
      finishedAt: new Date(),
      stats: {
        hosts: discovery.hosts.length,
        liveHosts: live.length,
        skippedPrivate: skipped,
        httpsHosts: httpsHosts.length,
        openPorts,
        newAssets,
        findings: all.length,
        newFindings,
        resolvedFindings: resolved,
        bySeverity,
        exposureScore: exposureScore(all),
        wildcardZones: discovery.wildcards.filter((w) => w.isWildcard).map((w) => w.zone),
        sourceErrors: discovery.sourceErrors,
        truncated: discovery.truncated,
      },
    })
    .where(eq(scans.id, scanId));
}
