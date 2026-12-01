export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type Confidence = "confirmed" | "firm" | "tentative";
export type ScanStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type FindingStatus = "open" | "accepted_risk" | "false_positive" | "resolved";
export type AssetStatus = "discovered" | "resolved" | "verified" | "inferred";

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];
export const emptySeverityCounts = (): Record<Severity, number> => ({ critical: 0, high: 0, medium: 0, low: 0, info: 0 });

export interface Modules {
  passive: boolean;
  bruteforce: boolean;
  http: boolean;
  tls: boolean;
  ports: boolean;
}

export interface Scope {
  id: string;
  name: string;
  rootDomains: string[];
  excludedHosts: string[];
  allowedCidrs: string[];
  httpPorts: number[];
  authorizationNote: string;
  authorizedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScanStats {
  hosts?: number;
  liveHosts?: number;
  skippedPrivate?: number;
  httpsHosts?: number;
  openPorts?: number;
  newAssets?: number;
  findings?: number;
  newFindings?: number;
  resolvedFindings?: number;
  bySeverity?: Record<Severity, number>;
  exposureScore?: number;
  wildcardZones?: string[];
  sourceErrors?: { source: string; error: string }[];
  truncated?: boolean;
}

export interface Scan {
  id: string;
  scopeId: string;
  scopeName?: string | null;
  scopeDomains?: string[];
  status: ScanStatus;
  config: { modules: Modules; ports: number[]; concurrency: number; timeoutMs: number; maxHosts: number };
  progress: number;
  stage: string;
  stats: ScanStats;
  error: string | null;
  cancelRequested: boolean;
  retryOf: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  job?: { attempts: number; status: string; lastError: string | null } | null;
}

export interface Evidence {
  summary: string;
  request?: string;
  response?: string;
  data?: Record<string, unknown>;
}

export interface Finding {
  id: string;
  scopeId: string;
  checkId: string;
  title: string;
  severity: Severity;
  confidence: Confidence;
  asset: string;
  location: string | null;
  detectionMethod: string;
  description: string;
  remediation: string;
  evidence: Evidence;
  references: string[];
  status: FindingStatus;
  statusNote: string | null;
  firstSeen: string;
  lastSeen: string;
  resolvedAt: string | null;
  occurrences: number;
}

export interface Technology {
  name: string;
  category: string;
  version?: string;
  confidence: Confidence;
  evidence: string;
}

export interface Certificate {
  subject: string;
  issuer: string;
  sans: string[];
  validFrom: string;
  validTo: string;
  trusted: boolean;
  trustError?: string;
  hostnameMatches: boolean;
  protocol: string | null;
  keyType?: string;
  keyBits?: number;
  fingerprint256: string;
}

export interface HttpEndpoint {
  url: string;
  finalUrl: string;
  status: number;
  title?: string;
  server?: string;
}

export interface Asset {
  id: string;
  scopeId: string;
  kind: string;
  value: string;
  status: AssetStatus;
  sources: string[];
  data: {
    records?: Record<string, string[]>;
    addresses?: string[];
    blockedAddresses?: string[];
    relations?: { type: string; target: string }[];
    http?: { https: HttpEndpoint | null; http: HttpEndpoint | null; catchAll?: boolean; certificateInvalid?: boolean };
    technologies?: Technology[];
    certificate?: Certificate;
    legacyProtocols?: string[];
    port?: number;
    service?: string;
    product?: string;
    banner?: string;
    address?: string;
  };
  firstSeen: string;
  lastSeen: string;
  openFindings?: number;
  findings?: Finding[];
}

export interface Overview {
  openBySeverity: Record<Severity, number>;
  findingsByStatus: Partial<Record<FindingStatus, number>>;
  assets: { total: number; byKind: Record<string, number>; byStatus: Record<string, number> };
  scopes: { id: string; name: string; rootDomains: string[] }[];
  recentScans: { id: string; status: ScanStatus; progress: number; stage: string; createdAt: string; finishedAt: string | null; stats: ScanStats; scopeName: string }[];
  topFindings: { id: string; title: string; severity: Severity; asset: string; lastSeen: string; confidence: Confidence }[];
  trend: ({ scanId: string; finishedAt: string } & ScanStats)[];
}

export interface Intel {
  hostRisk: { host: string; counts: Record<Severity, number> }[];
  topChecks: { checkId: string; title: string; severity: Severity; count: number; hosts: number }[];
  certificates: { value: string; validTo: string; trusted: boolean | null; issuer: string | null }[];
  activity: { id: string; at: string; action: string; target: string | null; details: Record<string, unknown> }[];
}

export interface Facets {
  byStatus: Partial<Record<FindingStatus, number>>;
  openBySeverity: Record<Severity, number>;
}

export interface Settings {
  defaultModules: Modules;
  defaultConcurrency: number;
  defaultTimeoutMs: number;
  reportAuthor: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string | null;
  action: string;
  target: string | null;
  ip: string | null;
  details: Record<string, unknown>;
}

export interface ScanDiff {
  scanId: string;
  baseScanId: string | null;
  /** Optional modules that ran in only one of the two scans; their results are excluded from the diff. */
  notCompared?: ("http" | "tls" | "ports")[];
  newAssets: { id: string; kind: string; value: string; status: string }[];
  disappearedAssets: { id: string; kind: string; value: string; status: string }[];
  newFindings: { id: string; title: string; severity: Severity; asset: string; status: string }[];
  fixedFindings: { id: string; title: string; severity: Severity; asset: string; status: string }[];
}
