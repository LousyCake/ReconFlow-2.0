import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { assets, findings, jobs, scanAssets, scanFindings, scans, scopes } from "@reconflow/db";
import type { AppContext } from "../app.js";
import { audit } from "../audit.js";
import { cancelQueuedJob, enqueueScan } from "../queue.js";
import { MODULE_PREFIXES, ScanConfigSchema } from "../scan/config.js";
import { notFound, uuidParam } from "./index.js";

const CreateScan = z.object({ scopeId: z.string().uuid(), config: ScanConfigSchema.default(ScanConfigSchema.parse({})) });

export function registerScanRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;
  const own = async (id: string, userId: string) => {
    if (!uuidParam(id)) return null;
    const [row] = await db.select().from(scans).where(and(eq(scans.id, id), eq(scans.ownerId, userId)));
    return row ?? null;
  };

  const create = async (userId: string, scopeId: string, config: unknown, ip: string, retryOf?: string) => {
    const [scope] = await db.select().from(scopes).where(and(eq(scopes.id, scopeId), eq(scopes.ownerId, userId)));
    if (!scope) return null;
    const cfg = ScanConfigSchema.parse(config);
    const scan = await db.transaction(async (tx) => {
      const [s] = await tx
        .insert(scans)
        .values({ ownerId: userId, scopeId, config: { ...cfg, scopeSnapshot: { rootDomains: scope.rootDomains, allowedCidrs: scope.allowedCidrs } }, ...(retryOf ? { retryOf } : {}) })
        .returning();
      await enqueueScan(tx as unknown as typeof db, s!.id, scopeId);
      return s!;
    });
    await audit(db, { userId, action: retryOf ? "scan.retry" : "scan.create", target: scan.id, ip, details: { scopeId, modules: cfg.modules } });
    return scan;
  };

  api.get<{ Querystring: { scopeId?: string; status?: string; limit?: string } }>("/api/scans", async (req) => {
    const q = z
      .object({ scopeId: z.string().uuid().optional(), status: z.enum(["queued", "running", "completed", "failed", "cancelled"]).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) })
      .parse(req.query);
    return db
      .select({ scan: scans, scopeName: scopes.name })
      .from(scans)
      .innerJoin(scopes, eq(scopes.id, scans.scopeId))
      .where(and(eq(scans.ownerId, req.user!.id), q.scopeId ? eq(scans.scopeId, q.scopeId) : undefined, q.status ? eq(scans.status, q.status) : undefined))
      .orderBy(desc(scans.createdAt))
      .limit(q.limit)
      .then((rows) => rows.map((r) => ({ ...r.scan, scopeName: r.scopeName })));
  });

  api.post("/api/scans", async (req, reply) => {
    const body = CreateScan.parse(req.body);
    const scan = await create(req.user!.id, body.scopeId, body.config, req.ip);
    return scan ? reply.code(201).send(scan) : reply.code(404).send(notFound);
  });

  api.get<{ Params: { id: string } }>("/api/scans/:id", async (req, reply) => {
    const scan = await own(req.params.id, req.user!.id);
    if (!scan) return reply.code(404).send(notFound);
    const [scope] = await db.select({ name: scopes.name, rootDomains: scopes.rootDomains }).from(scopes).where(eq(scopes.id, scan.scopeId));
    const [job] = await db
      .select({ attempts: jobs.attempts, status: jobs.status, lastError: jobs.lastError })
      .from(jobs)
      .where(eq(jobs.scanId, scan.id))
      .orderBy(desc(jobs.createdAt))
      .limit(1);
    return { ...scan, scopeName: scope?.name ?? null, scopeDomains: scope?.rootDomains ?? [], job: job ?? null };
  });

  api.post<{ Params: { id: string } }>("/api/scans/:id/cancel", async (req, reply) => {
    const scan = await own(req.params.id, req.user!.id);
    if (!scan) return reply.code(404).send(notFound);
    if (!["queued", "running"].includes(scan.status)) return reply.code(409).send({ error: "not_active", message: `Scan is ${scan.status}` });
    await db.update(scans).set({ cancelRequested: true }).where(eq(scans.id, scan.id));
    if (await cancelQueuedJob(db, scan.id)) {
      await db.update(scans).set({ status: "cancelled", stage: "cancelled", finishedAt: new Date() }).where(eq(scans.id, scan.id));
    } else {
      ctx.worker?.cancel(scan.id);
    }
    await audit(db, { userId: req.user!.id, action: "scan.cancel", target: scan.id, ip: req.ip });
    return { ok: true };
  });

  api.post<{ Params: { id: string } }>("/api/scans/:id/retry", async (req, reply) => {
    const scan = await own(req.params.id, req.user!.id);
    if (!scan) return reply.code(404).send(notFound);
    if (!["failed", "cancelled", "completed"].includes(scan.status)) return reply.code(409).send({ error: "not_finished", message: "Scan is still active" });
    const { scopeSnapshot: _s, ...config } = scan.config as Record<string, unknown>;
    const next = await create(req.user!.id, scan.scopeId, config, req.ip, scan.id);
    return next ? reply.code(201).send(next) : reply.code(404).send(notFound);
  });

  api.delete<{ Params: { id: string } }>("/api/scans/:id", async (req, reply) => {
    const scan = await own(req.params.id, req.user!.id);
    if (!scan) return reply.code(404).send(notFound);
    if (["queued", "running"].includes(scan.status)) return reply.code(409).send({ error: "active", message: "Cancel the scan first" });
    await db.delete(scans).where(eq(scans.id, scan.id));
    await audit(db, { userId: req.user!.id, action: "scan.delete", target: scan.id, ip: req.ip });
    return { ok: true };
  });

  /** Compare a scan with an earlier one (default: the previous completed scan of the same scope). */
  api.get<{ Params: { id: string }; Querystring: { against?: string } }>("/api/scans/:id/diff", async (req, reply) => {
    const scan = await own(req.params.id, req.user!.id);
    if (!scan) return reply.code(404).send(notFound);
    let base = req.query.against ? await own(req.query.against, req.user!.id) : null;
    if (!base) {
      const [prev] = await db
        .select()
        .from(scans)
        .where(and(eq(scans.scopeId, scan.scopeId), eq(scans.status, "completed"), sql`${scans.createdAt} < ${scan.createdAt}`))
        .orderBy(desc(scans.createdAt))
        .limit(1);
      base = prev ?? null;
    }
    if (base && base.scopeId !== scan.scopeId) return reply.code(400).send({ error: "scope_mismatch", message: "Scans belong to different scopes" });
    const assetIds = async (id: string) => new Set((await db.select({ a: scanAssets.assetId }).from(scanAssets).where(eq(scanAssets.scanId, id))).map((r) => r.a));
    const findingIds = async (id: string) => new Set((await db.select({ f: scanFindings.findingId }).from(scanFindings).where(eq(scanFindings.scanId, id))).map((r) => r.f));
    const [curA, curF] = [await assetIds(scan.id), await findingIds(scan.id)];
    const [oldA, oldF] = base ? [await assetIds(base.id), await findingIds(base.id)] : [new Set<string>(), new Set<string>()];
    const minus = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x));

    // Only compare what BOTH scans actually checked: a module that ran in one scan but not the
    // other would otherwise make its results look "new" or "no longer detected".
    type ModuleKey = "http" | "tls" | "ports";
    const mods = (s: typeof scan) => ScanConfigSchema.parse(s.config).modules;
    const cur = mods(scan);
    const old = base ? mods(base) : cur;
    const optional: ModuleKey[] = ["http", "tls", "ports"];
    const compared = new Set<ModuleKey>(optional.filter((m) => cur[m] && old[m]));
    const notCompared = optional.filter((m) => (cur[m] || old[m]) && !compared.has(m));
    const findingComparable = (checkId: string) =>
      MODULE_PREFIXES.discovery.some((p) => checkId.startsWith(p)) || optional.some((m) => compared.has(m) && MODULE_PREFIXES[m].some((p) => checkId.startsWith(p)));
    const assetComparable = (kind: string, sources: string[]) =>
      kind !== "service" || (sources.includes("portscan") ? compared.has("ports") : true) && (sources.includes("tls") ? compared.has("tls") : true);

    const loadAssets = async (ids: string[]) =>
      ids.length
        ? (await db.select({ id: assets.id, kind: assets.kind, value: assets.value, status: assets.status, sources: assets.sources }).from(assets).where(inArray(assets.id, ids)))
            .filter((a) => assetComparable(a.kind, a.sources))
            .map(({ sources: _s, ...a }) => a)
        : [];
    const loadFindings = async (ids: string[]) =>
      ids.length
        ? (await db.select({ id: findings.id, title: findings.title, severity: findings.severity, asset: findings.asset, status: findings.status, checkId: findings.checkId }).from(findings).where(inArray(findings.id, ids)))
            .filter((f) => findingComparable(f.checkId))
            .map(({ checkId: _c, ...f }) => f)
        : [];
    return {
      scanId: scan.id,
      baseScanId: base?.id ?? null,
      notCompared,
      newAssets: await loadAssets(minus(curA, oldA)),
      disappearedAssets: await loadAssets(minus(oldA, curA)),
      newFindings: await loadFindings(minus(curF, oldF)),
      fixedFindings: await loadFindings(minus(oldF, curF)),
    };
  });
}
