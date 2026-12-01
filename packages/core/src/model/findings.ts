import { createHash } from "node:crypto";
import { SEVERITIES, type Confidence, type FindingInput, type Severity } from "./types.js";

/** Stable identity used for deduplication across scans. */
export function findingKey(f: Pick<FindingInput, "checkId" | "asset" | "location">): string {
  return createHash("sha256")
    .update(`${f.checkId}\u0000${f.asset}\u0000${f.location ?? ""}`)
    .digest("hex")
    .slice(0, 32);
}

export const severityRank = (s: Severity) => SEVERITIES.length - SEVERITIES.indexOf(s); // critical=5 .. info=1

const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 40, high: 20, medium: 8, low: 2, info: 0 };
const CONFIDENCE_FACTOR: Record<Confidence, number> = { confirmed: 1, firm: 0.8, tentative: 0.4 };

/**
 * Transparent 0-100 exposure score: sum of severity weights scaled by confidence,
 * capped at 100. Documented in docs/risk-model.md so results are explainable.
 */
export function exposureScore(findings: Pick<FindingInput, "severity" | "confidence">[]): number {
  const raw = findings.reduce((sum, f) => sum + SEVERITY_WEIGHT[f.severity] * CONFIDENCE_FACTOR[f.confidence], 0);
  return Math.min(100, Math.round(raw));
}

export function highestSeverity(findings: Pick<FindingInput, "severity">[]): Severity | null {
  let best: Severity | null = null;
  for (const f of findings) if (!best || severityRank(f.severity) > severityRank(best)) best = f.severity;
  return best;
}

/** Deduplicate findings within one scan run, keeping the first occurrence. */
export function dedupeFindings<T extends FindingInput>(findings: T[]): T[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const k = findingKey(f);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
