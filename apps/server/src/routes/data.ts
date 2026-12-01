import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SEVERITIES } from "@reconflow/core";
import { assets, auditLog, findings, scans, scopes, settings } from "@reconflow/db";
import type { AppContext } from "../app.js";
import { audit } from "../audit.js";
import { notFound, uuidParam } from "./index.js";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const Page = { limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).max(100_000).default(0) };

export const SettingsSchema = z.object({
  defaultModules: z
    .object({ passive: z.boolean(), bruteforce: z.boolean(), http: z.boolean(), tls: z.boolean(), ports: z.boolean() })
    .default({ passive: true, bruteforce: true, http: true, tls: true, ports: false }),
  defaultConcurrency: z.number().int().min(1).max(20).default(5),
  defaultTimeoutMs: z.number().int().min(1000).max(60_000).default(10_000),
  reportAuthor: z.string().max(100).default(""),
});

export function registerDataRoutes(api: FastifyInstance, { db }: AppContext): void {
  // ---------- Assets ----------
  api.get("/api/assets", async (req) => {
    const q = z
      .object({
        scopeId: z.string().uuid().optional(),
        kind: z.string().max(20).optional(),
        status: z.enum(["discovered", "resolved", "verified", "inferred"]).optional(),
        q: z.string().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(2000).default(100),
        offset: Page.offset,
      })
      .parse(req.query);
    const where = and(
      eq(assets.ownerId, req.user!.id),
      q.scopeId ? eq(assets.scopeId, q.scopeId) : undefined,
      q.kind ? eq(assets.kind, q.kind) : undefined,
      q.status ? eq(assets.status, q.status) : undefined,
      q.q ? ilike(assets.value, `%${escapeLike(q.q)}%`) : undefined,
    );
    const [rows, [total]] = await Promise.all([
      db
        .select({
          asset: assets,
          openFindings: sql<number>`(select count(*)::int from findings f where f.scope_id = ${assets.scopeId} and f.status = 'open' and (f.asset = ${assets.value} or f.asset like ${assets.value} || ':%'))`,
        })
        .from(assets)
        .where(where)
        .orderBy(asc(assets.value))
        .limit(q.limit)
        .offset(q.offset),
      db.select({ n: count() }).from(assets).where(where),
    ]);
    return { total: total!.n, items: rows.map((r) => ({ ...r.asset, openFindings: r.openFindings })) };
  });

  api.get<{ Params: { id: string } }>("/api/assets/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const [a] = await db.select().from(assets).where(and(eq(assets.id, req.params.id), eq(assets.ownerId, req.user!.id)));
    if (!a) return reply.code(404).send(notFound);
    const related = await db
      .select()
      .from(findings)
      .where(and(eq(findings.scopeId, a.scopeId), or(eq(findings.asset, a.value), sql`${findings.asset} like ${`${escapeLike(a.value)}:%`}`)))
      .orderBy(desc(findings.lastSeen));
    return { ...a, findings: related };
  });

  // ---------- Findings ----------
  api.get("/api/findings", async (req) => {
    const q = z
      .object({
        scopeId: z.string().uuid().optional(),
        severity: z.union([z.enum(SEVERITIES), z.array(z.enum(SEVERITIES))]).optional(),
        status: z.union([z.enum(["open", "accepted_risk", "false_positive", "resolved"]), z.array(z.enum(["open", "accepted_risk", "false_positive", "resolved"]))]).optional(),
        q: z.string().max(200).optional(),
        asset: z.string().max(300).optional(),
        sort: z.enum(["severity", "lastSeen", "firstSeen"]).default("severity"),
        ...Page,
      })
      .parse(req.query);
    const arr = <T>(v: T | T[] | undefined) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);
    const sev = arr(q.severity);
    const st = arr(q.status);
    const where = and(
      eq(findings.ownerId, req.user!.id),
      q.scopeId ? eq(findings.scopeId, q.scopeId) : undefined,
      sev ? inArray(findings.severity, sev) : undefined,
      st ? inArray(findings.status, st) : undefined,
      q.asset ? eq(findings.asset, q.asset) : undefined,
      q.q ? or(ilike(findings.title, `%${escapeLike(q.q)}%`), ilike(findings.asset, `%${escapeLike(q.q)}%`), ilike(findings.checkId, `%${escapeLike(q.q)}%`)) : undefined,
    );
    const order: SQL[] =
      q.sort === "severity"
        ? [sql`array_position(array['critical','high','medium','low','info']::severity[], ${findings.severity})`, desc(findings.lastSeen)]
        : [desc(q.sort === "lastSeen" ? findings.lastSeen : findings.firstSeen)];
    const [items, [total]] = await Promise.all([
      db.select().from(findings).where(where).orderBy(...order).limit(q.limit).offset(q.offset),
      db.select({ n: count() }).from(findings).where(where),
    ]);
    return { total: total!.n, items };
  });

  api.get<{ Params: { id: string } }>("/api/findings/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const [f] = await db.select().from(findings).where(and(eq(findings.id, req.params.id), eq(findings.ownerId, req.user!.id)));
    return f ?? reply.code(404).send(notFound);
  });

  api.patch<{ Params: { id: string } }>("/api/findings/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const body = z.object({ status: z.enum(["open", "accepted_risk", "false_positive", "resolved"]), note: z.string().trim().max(2000).optional() }).parse(req.body);
    if (body.status !== "open" && !body.note) {
      return reply.code(400).send({ error: "note_required", message: "A justification note is required when closing a finding" });
    }
    const [f] = await db
      .update(findings)
      .set({ status: body.status, statusNote: body.note ?? null, resolvedAt: body.status === "resolved" ? new Date() : null })
      .where(and(eq(findings.id, req.params.id), eq(findings.ownerId, req.user!.id)))
      .returning();
    if (!f) return reply.code(404).send(notFound);
    await audit(db, { userId: req.user!.id, action: "finding.status", target: f.id, ip: req.ip, details: { status: body.status, checkId: f.checkId } });
    return f;
  });

  // ---------- Overview ----------
  api.get("/api/overview", async (req) => {
    const uid = req.user!.id;
    const [sevRows, statusRows, assetRows, recent, scopeRows, trendRows] = await Promise.all([
      db.select({ severity: findings.severity, n: count() }).from(findings).where(and(eq(findings.ownerId, uid), eq(findings.status, "open"))).groupBy(findings.severity),
      db.select({ status: findings.status, n: count() }).from(findings).where(eq(findings.ownerId, uid)).groupBy(findings.status),
      db.select({ kind: assets.kind, status: assets.status, n: count() }).from(assets).where(eq(assets.ownerId, uid)).groupBy(assets.kind, assets.status),
      db
        .select({ id: scans.id, status: scans.status, progress: scans.progress, stage: scans.stage, createdAt: scans.createdAt, finishedAt: scans.finishedAt, stats: scans.stats, scopeName: scopes.name })
        .from(scans)
        .innerJoin(scopes, eq(scopes.id, scans.scopeId))
        .where(eq(scans.ownerId, uid))
        .orderBy(desc(scans.createdAt))
        .limit(8),
      db.select({ id: scopes.id, name: scopes.name, rootDomains: scopes.rootDomains }).from(scopes).where(eq(scopes.ownerId, uid)),
      db
        .select({ id: scans.id, finishedAt: scans.finishedAt, stats: scans.stats })
        .from(scans)
        .where(and(eq(scans.ownerId, uid), eq(scans.status, "completed")))
        .orderBy(desc(scans.finishedAt))
        .limit(12),
    ]);
    const topFindings = await db
      .select({ id: findings.id, title: findings.title, severity: findings.severity, asset: findings.asset, lastSeen: findings.lastSeen, confidence: findings.confidence })
      .from(findings)
      .where(and(eq(findings.ownerId, uid), eq(findings.status, "open"), inArray(findings.severity, ["critical", "high", "medium"])))
      .orderBy(sql`array_position(array['critical','high','medium','low','info']::severity[], ${findings.severity})`, desc(findings.lastSeen))
      .limit(8);
    const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, sevRows.find((r) => r.severity === s)?.n ?? 0]));
    return {
      openBySeverity: bySeverity,
      findingsByStatus: Object.fromEntries(statusRows.map((r) => [r.status, r.n])),
      assets: {
        total: assetRows.reduce((s, r) => s + r.n, 0),
        byKind: assetRows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.kind]: (acc[r.kind] ?? 0) + r.n }), {}),
        byStatus: assetRows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + r.n }), {}),
      },
      scopes: scopeRows,
      recentScans: recent,
      topFindings,
      trend: trendRows.reverse().map((r) => ({ scanId: r.id, finishedAt: r.finishedAt, ...(r.stats as { findings?: number; exposureScore?: number; bySeverity?: Record<string, number> }) })),
    };
  });

  // ---------- Findings facets (counts for filter tabs) ----------
  api.get("/api/findings/facets", async (req) => {
    const q = z.object({ scopeId: z.string().uuid().optional() }).parse(req.query);
    const base = and(eq(findings.ownerId, req.user!.id), q.scopeId ? eq(findings.scopeId, q.scopeId) : undefined);
    const [byStatus, bySeverity] = await Promise.all([
      db.select({ status: findings.status, n: count() }).from(findings).where(base).groupBy(findings.status),
      db.select({ severity: findings.severity, n: count() }).from(findings).where(and(base, eq(findings.status, "open"))).groupBy(findings.severity),
    ]);
    return {
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
      openBySeverity: Object.fromEntries(SEVERITIES.map((s) => [s, bySeverity.find((r) => r.severity === s)?.n ?? 0])),
    };
  });

  // ---------- Intelligence aggregates for the overview ----------
  api.get("/api/overview/intel", async (req) => {
    const uid = req.user!.id;
    const sevRank = sql`array_position(array['critical','high','medium','low','info']::severity[], ${findings.severity})`;
    const host = sql<string>`split_part(${findings.asset}, ':', 1)`;
    const [hostRows, checkRows, certRows, activity] = await Promise.all([
      db
        .select({ host, severity: findings.severity, n: count() })
        .from(findings)
        .where(and(eq(findings.ownerId, uid), eq(findings.status, "open")))
        .groupBy(host, findings.severity),
      db
        // Grouped by check AND title: one check id can cover different issues (e.g. FTP vs Redis exposure).
        .select({
          checkId: findings.checkId,
          title: findings.title,
          worst: sql<number>`min(${sevRank})`,
          n: count(),
          hosts: sql<number>`count(distinct split_part(${findings.asset}, ':', 1))::int`,
        })
        .from(findings)
        .where(and(eq(findings.ownerId, uid), eq(findings.status, "open")))
        .groupBy(findings.checkId, findings.title)
        .orderBy(sql`min(${sevRank})`, desc(count()))
        .limit(8),
      db
        .select({
          value: assets.value,
          validTo: sql<string>`${assets.data}->'certificate'->>'validTo'`,
          trusted: sql<boolean>`(${assets.data}->'certificate'->>'trusted')::boolean`,
          issuer: sql<string>`${assets.data}->'certificate'->>'issuer'`,
        })
        .from(assets)
        .where(and(eq(assets.ownerId, uid), sql`${assets.data}->'certificate'->>'validTo' is not null`))
        .orderBy(sql`${assets.data}->'certificate'->>'validTo'`)
        .limit(8),
      db.select().from(auditLog).where(eq(auditLog.userId, uid)).orderBy(desc(auditLog.at)).limit(12),
    ]);
    const hostMap = new Map<string, Record<string, number>>();
    for (const r of hostRows) {
      const m = hostMap.get(r.host) ?? Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
      m[r.severity] = r.n;
      hostMap.set(r.host, m);
    }
    const weight = (m: Record<string, number>) => SEVERITIES.reduce((acc, s, i) => acc + (m[s] ?? 0) * 10 ** (4 - i), 0);
    return {
      hostRisk: [...hostMap.entries()]
        .map(([h, counts]) => ({ host: h, counts }))
        .sort((a, b) => weight(b.counts) - weight(a.counts))
        .slice(0, 10),
      topChecks: checkRows.map((r) => ({ checkId: r.checkId, title: r.title, severity: SEVERITIES[(r.worst ?? 5) - 1] ?? "info", count: r.n, hosts: r.hosts })),
      certificates: certRows,
      activity: activity.map((a) => ({ id: a.id, at: a.at, action: a.action, target: a.target, details: a.details })),
    };
  });

  // ---------- Audit ----------
  api.get("/api/audit", async (req) => {
    const q = z.object(Page).parse(req.query);
    // Single-operator today: show the caller's own events plus anonymous auth failures.
    const where = or(eq(auditLog.userId, req.user!.id), sql`${auditLog.userId} is null`);
    const [items, [total]] = await Promise.all([
      db.select().from(auditLog).where(where).orderBy(desc(auditLog.at)).limit(q.limit).offset(q.offset),
      db.select({ n: count() }).from(auditLog).where(where),
    ]);
    return { total: total!.n, items };
  });

  // ---------- Settings ----------
  api.get("/api/settings", async (req) => {
    const [row] = await db.select().from(settings).where(eq(settings.ownerId, req.user!.id));
    return SettingsSchema.parse(row?.value ?? {});
  });

  api.put("/api/settings", async (req) => {
    const value = SettingsSchema.parse(req.body);
    await db
      .insert(settings)
      .values({ ownerId: req.user!.id, value })
      .onConflictDoUpdate({ target: settings.ownerId, set: { value, updatedAt: new Date() } });
    await audit(db, { userId: req.user!.id, action: "settings.update", ip: req.ip });
    return value;
  });
}
