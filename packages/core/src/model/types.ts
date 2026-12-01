export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CONFIDENCES = ["confirmed", "firm", "tentative"] as const;
/**
 * confirmed: evidence directly proves the issue (e.g. validated file contents).
 * firm:      strong indicator, small chance of benign explanation (e.g. open DB port).
 * tentative: heuristic; needs manual verification.
 */
export type Confidence = (typeof CONFIDENCES)[number];

/**
 * discovered: seen in a source (CT log, wordlist hit) but not resolving now.
 * resolved:   has DNS answers.
 * verified:   a service responded (HTTP/TLS/TCP).
 * inferred:   only explained by a wildcard or derived from another record; not proof of a host.
 */
export type AssetStatus = "discovered" | "resolved" | "verified" | "inferred";

export type AssetKind = "domain" | "subdomain" | "ip" | "service" | "certificate";

export interface Relation {
  type: "cname" | "mx" | "ns" | "resolves_to" | "parent";
  target: string;
}

export interface Evidence {
  /** Short, redacted excerpt or structured data. Never full bodies or secret values. */
  summary: string;
  request?: string;
  response?: string;
  data?: Record<string, unknown>;
}

export interface FindingInput {
  /** Stable check identifier, e.g. "http.missing-hsts". */
  checkId: string;
  title: string;
  severity: Severity;
  confidence: Confidence;
  /** Asset the finding is attached to, e.g. "www.example.com" or "www.example.com:443". */
  asset: string;
  /** Optional sub-location (path, port, header) used for deduplication. */
  location?: string;
  detectionMethod: string;
  description: string;
  remediation: string;
  evidence: Evidence;
  references?: string[];
}
