import { and, eq, inArray } from "drizzle-orm";
import { SEVERITIES, severityRank, type Severity } from "@reconflow/core";
import { assets, findings, scanAssets, scanFindings, scans, scopes, settings, type Db } from "@reconflow/db";

export const METHODOLOGY: Record<string, string> = {
  passive: "Passive subdomain discovery from Certificate Transparency logs (crt.sh). No traffic is sent to targets.",
  bruteforce: "DNS resolution of a small built-in wordlist of common service names, with wildcard-DNS detection to discard false hosts.",
  discovery: "DNS A/AAAA/CNAME (all hosts) and MX/NS/TXT (root domains) lookups; SPF and DMARC policy review; private-address disclosure check.",
  http: "HTTP and HTTPS requests to each resolved host (root path, a random non-existent path, and a short list of well-known sensitive paths). Exposure findings require the response content to match a file signature; catch-all servers are detected and excluded.",
  tls: "TLS handshake on port 443: certificate validity, chain trust, hostname match, key strength, and acceptance of TLS 1.0/1.1.",
  ports: "TCP connect scan of an operator-selected port list on each resolved, policy-permitted address. Banners the service sends unprompted are recorded; no authentication or exploitation is attempted.",
};

export const LIMITATIONS = [
  "Findings reflect the state observed at scan time from the scanner's network position.",
  "Hosts resolving to private or reserved addresses are inventoried but not actively probed unless explicitly allowlisted.",
  "Discovery is bounded (wordlist size, maximum host count); assets not in DNS or CT logs may be missed.",
  "Open ports prove reachability, not exploitability; service-level vulnerabilities are not assessed.",
  "No authenticated testing, fuzzing or exploitation is performed. Absence of a finding is not proof of absence of a vulnerability.",
];

export interface ReportData {
  meta: { generatedAt: string; tool: string; author: string };
  scope: { name: string; rootDomains: string[]; excludedHosts: string[]; allowedCidrs: string[]; authorizationNote: string; authorizedAt: string };
  scan: { id: string; status: string; createdAt: string; startedAt: string | null; finishedAt: string | null; config: unknown; stats: Record<string, unknown> };
  methodology: string[];
  summary: { bySeverity: Record<Severity, number>; totalFindings: number; totalAssets: number };
  findings: {
    severity: Severity;
    confidence: string;
    title: string;
    asset: string;
    location: string | null;
    checkId: string;
    status: string;
    statusNote: string | null;
    detectionMethod: string;
    description: string;
    remediation: string;
    evidence: unknown;
    references: unknown;
    firstSeen: string;
    lastSeen: string;
    newInThisScan: boolean;
  }[];
  assets: { kind: string; value: string; status: string; firstSeen: string; lastSeen: string; newInThisScan: boolean }[];
  limitations: string[];
}

export async function buildReport(db: Db, ownerId: string, scanId: string): Promise<ReportData | null> {
  const [row] = await db
    .select({ scan: scans, scope: scopes })
    .from(scans)
    .innerJoin(scopes, eq(scopes.id, scans.scopeId))
    .where(and(eq(scans.id, scanId), eq(scans.ownerId, ownerId)));
  if (!row) return null;
  const { scan, scope } = row;
  const [s] = await db.select().from(settings).where(eq(settings.ownerId, ownerId));

  const sf = await db.select().from(scanFindings).where(eq(scanFindings.scanId, scan.id));
  const fRows = sf.length ? await db.select().from(findings).where(inArray(findings.id, sf.map((x) => x.findingId))) : [];
  const newF = new Set(sf.filter((x) => x.isNew).map((x) => x.findingId));
  const sa = await db.select().from(scanAssets).where(eq(scanAssets.scanId, scan.id));
  const aRows = sa.length ? await db.select().from(assets).where(inArray(assets.id, sa.map((x) => x.assetId))) : [];
  const newA = new Set(sa.filter((x) => x.isNew).map((x) => x.assetId));

  const cfg = scan.config as { modules?: Record<string, boolean> };
  const modules = cfg.modules ?? {};
  const methodology = [METHODOLOGY.discovery!, ...Object.entries(modules).filter(([, on]) => on).map(([m]) => METHODOLOGY[m]).filter((x): x is string => !!x)];

  const sorted = [...fRows].sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || a.asset.localeCompare(b.asset));
  const bySeverity = Object.fromEntries(SEVERITIES.map((sv) => [sv, fRows.filter((f) => f.severity === sv).length])) as Record<Severity, number>;
  const iso = (d: Date | null) => (d ? d.toISOString() : null);

  return {
    meta: { generatedAt: new Date().toISOString(), tool: "ReconFlow 0.1", author: (s?.value as { reportAuthor?: string })?.reportAuthor ?? "" },
    scope: {
      name: scope.name,
      rootDomains: scope.rootDomains,
      excludedHosts: scope.excludedHosts,
      allowedCidrs: scope.allowedCidrs,
      authorizationNote: scope.authorizationNote,
      authorizedAt: scope.authorizedAt.toISOString(),
    },
    scan: {
      id: scan.id,
      status: scan.status,
      createdAt: scan.createdAt.toISOString(),
      startedAt: iso(scan.startedAt),
      finishedAt: iso(scan.finishedAt),
      config: (({ scopeSnapshot: _x, ...rest }: Record<string, unknown>) => rest)(scan.config as Record<string, unknown>),
      stats: scan.stats as Record<string, unknown>,
    },
    methodology,
    summary: { bySeverity, totalFindings: fRows.length, totalAssets: aRows.length },
    findings: sorted.map((f) => ({
      severity: f.severity,
      confidence: f.confidence,
      title: f.title,
      asset: f.asset,
      location: f.location,
      checkId: f.checkId,
      status: f.status,
      statusNote: f.statusNote,
      detectionMethod: f.detectionMethod,
      description: f.description,
      remediation: f.remediation,
      evidence: f.evidence,
      references: f.references,
      firstSeen: f.firstSeen.toISOString(),
      lastSeen: f.lastSeen.toISOString(),
      newInThisScan: newF.has(f.id),
    })),
    assets: aRows
      .sort((a, b) => a.value.localeCompare(b.value))
      .map((a) => ({ kind: a.kind, value: a.value, status: a.status, firstSeen: a.firstSeen.toISOString(), lastSeen: a.lastSeen.toISOString(), newInThisScan: newA.has(a.id) })),
    limitations: LIMITATIONS,
  };
}

/** RFC 4180 CSV with formula-injection neutralization (OWASP CSV Injection). */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function findingsCsv(r: ReportData): string {
  const header = ["severity", "confidence", "title", "asset", "location", "check_id", "status", "new_in_scan", "first_seen", "last_seen", "evidence", "remediation"];
  const lines = r.findings.map((f) =>
    [f.severity, f.confidence, f.title, f.asset, f.location, f.checkId, f.status, f.newInThisScan, f.firstSeen, f.lastSeen, (f.evidence as { summary?: string })?.summary ?? "", f.remediation]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}
