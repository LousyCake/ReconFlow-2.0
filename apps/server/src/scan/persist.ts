import { and, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { findingKey, type AssetStatus, type FindingInput } from "@reconflow/core";
import { assets, findings, scanAssets, scanFindings, type Db } from "@reconflow/db";

export interface ScanRef {
  id: string;
  ownerId: string;
  scopeId: string;
}

const STATUS_RANK: Record<AssetStatus, number> = { discovered: 0, inferred: 1, resolved: 2, verified: 3 };

export async function upsertAsset(
  db: Db,
  scan: ScanRef,
  a: { kind: string; value: string; status: AssetStatus; sources?: string[]; data?: Record<string, unknown> },
): Promise<{ id: string; isNew: boolean }> {
  const [existing] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.scopeId, scan.scopeId), eq(assets.kind, a.kind), eq(assets.value, a.value)));
  let id: string;
  let isNew = false;
  if (existing) {
    id = existing.id;
    // Within one scan, status only moves up (discovery -> verified by HTTP); a new scan resets it.
    const sameScan = existing.lastScanId === scan.id;
    const status = sameScan && STATUS_RANK[existing.status] > STATUS_RANK[a.status] ? existing.status : a.status;
    await db
      .update(assets)
      .set({
        status,
        sources: [...new Set([...(sameScan ? existing.sources : []), ...(a.sources ?? [])])],
        data: { ...(sameScan ? (existing.data as object) : {}), ...(a.data ?? {}) },
        lastSeen: new Date(),
        lastScanId: scan.id,
      })
      .where(eq(assets.id, id));
  } else {
    const [row] = await db
      .insert(assets)
      .values({
        ownerId: scan.ownerId,
        scopeId: scan.scopeId,
        kind: a.kind,
        value: a.value,
        status: a.status,
        sources: a.sources ?? [],
        data: a.data ?? {},
        lastScanId: scan.id,
      })
      .returning({ id: assets.id });
    id = row!.id;
    isNew = true;
  }
  await db.insert(scanAssets).values({ scanId: scan.id, assetId: id, isNew }).onConflictDoNothing();
  return { id, isNew };
}

/** Insert or refresh a finding; regressions (previously resolved) are reopened. */
export async function upsertFinding(db: Db, scan: ScanRef, f: FindingInput): Promise<{ id: string; isNew: boolean }> {
  const key = findingKey(f);
  const [existing] = await db
    .select({ id: findings.id, status: findings.status, lastScanId: findings.lastScanId })
    .from(findings)
    .where(and(eq(findings.scopeId, scan.scopeId), eq(findings.key, key)));
  const fields = {
    checkId: f.checkId,
    title: f.title,
    severity: f.severity,
    confidence: f.confidence,
    asset: f.asset,
    location: f.location ?? null,
    detectionMethod: f.detectionMethod,
    description: f.description,
    remediation: f.remediation,
    evidence: f.evidence,
    references: f.references ?? [],
    lastSeen: new Date(),
    lastScanId: scan.id,
  };
  let id: string;
  let isNew = false;
  if (existing) {
    id = existing.id;
    if (existing.lastScanId === scan.id) return { id, isNew: false };
    await db
      .update(findings)
      .set({
        ...fields,
        occurrences: sql`${findings.occurrences} + 1`,
        ...(existing.status === "resolved" ? { status: "open" as const, resolvedAt: null, statusNote: "Reopened: detected again" } : {}),
      })
      .where(eq(findings.id, id));
  } else {
    const [row] = await db
      .insert(findings)
      .values({ ...fields, ownerId: scan.ownerId, scopeId: scan.scopeId, key })
      .returning({ id: findings.id });
    id = row!.id;
    isNew = true;
  }
  await db.insert(scanFindings).values({ scanId: scan.id, findingId: id, isNew }).onConflictDoNothing();
  return { id, isNew };
}

/**
 * Open findings owned by modules that ran in this scan, on assets this scan covered,
 * that were not re-detected are marked resolved.
 */
export async function autoResolve(db: Db, scan: ScanRef, prefixes: string[], coveredAssets: string[]): Promise<number> {
  if (!prefixes.length || !coveredAssets.length) return 0;
  const res = await db
    .update(findings)
    .set({ status: "resolved", resolvedAt: new Date(), statusNote: `Not detected in scan ${scan.id}` })
    .where(
      and(
        eq(findings.scopeId, scan.scopeId),
        eq(findings.status, "open"),
        or(ne(findings.lastScanId, scan.id), sql`${findings.lastScanId} is null`),
        or(...prefixes.map((p) => like(findings.checkId, `${p}%`))),
        inArray(findings.asset, coveredAssets),
      ),
    )
    .returning({ id: findings.id });
  return res.length;
}
