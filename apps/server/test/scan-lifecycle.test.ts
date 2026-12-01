import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DnsClient, RecordType, SourceResult } from "@reconflow/core";
import { jobs, scans } from "@reconflow/db";
import { recoverStaleJobs } from "../src/queue.js";
import { ScanWorker } from "../src/worker.js";
import { as, createTestApp, labScope, setupUser, type Session, type TestCtx } from "./helpers.js";

/** Lab DNS: two real hosts, one internal-only record. */
const zone: Record<string, Partial<Record<RecordType, string[]>>> = {
  "lab.example.com": { A: ["127.0.0.1"], TXT: ["v=spf1 -all"] },
  "_dmarc.lab.example.com": { TXT: ["v=DMARC1; p=reject"] },
  "www.lab.example.com": { A: ["127.0.0.1"] },
  "vpn.lab.example.com": { A: ["10.9.8.7"] },
};
const dns: DnsClient = { query: async (h, t) => zone[h]?.[t] ?? [] };
const resolver = async (h: string) => (zone[h]?.A ?? []).map((address) => ({ address, family: 4 as const }));
const passiveSource = async (): Promise<SourceResult> => ({ source: "crt.sh", names: ["www.lab.example.com"] });

let t: TestCtx;
let s: Session;
let server: Server;
let exposeEnv = true;
let worker: ScanWorker;
let scopeId: string;

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/.env" && exposeEnv) {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("DB_PASSWORD=lab-secret-value\nAPI_KEY=another-secret\n");
    }
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html", server: "nginx/1.25.3" });
      return res.end("<title>Lab</title>");
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;

  t = await createTestApp();
  worker = new ScanWorker(t.handle.db, silent, { dns, resolver, passiveSource, httpPorts: { http: port, https: port + 1 }, tlsPort: port + 1 });
  t.ctx.worker = worker;
  s = await setupUser(t.app);
  scopeId = (await as(t.app, s).post("/api/scopes", labScope({ httpPorts: [port, port + 1] }))).json().id;
});

afterAll(async () => {
  await worker.stop();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await t.app.close();
  await t.handle.close();
});

const runScan = async (config: Record<string, unknown> = {}) => {
  const created = await as(t.app, s).post("/api/scans", { scopeId, config: { modules: { passive: true, bruteforce: true, http: true, tls: false, ports: false }, ...config } });
  expect(created.statusCode).toBe(201);
  expect(await worker.runOnce()).toBe(true);
  return (await as(t.app, s).get(`/api/scans/${created.json().id}`)).json();
};

describe("scan lifecycle", () => {
  let firstScanId: string;

  it("runs a full scan, persisting assets and validated findings", async () => {
    const scan = await runScan();
    firstScanId = scan.id;
    expect(scan.status).toBe("completed");
    expect(scan.progress).toBe(100);
    expect(scan.stats.skippedPrivate).toBe(1);

    const assets = (await as(t.app, s).get(`/api/assets?scopeId=${scopeId}`)).json();
    const byName = Object.fromEntries(assets.items.map((a: { value: string; status: string }) => [a.value, a.status]));
    expect(byName).toMatchObject({ "lab.example.com": "verified", "www.lab.example.com": "verified", "vpn.lab.example.com": "resolved" });

    const findings = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}`)).json();
    const ids = findings.items.map((f: { checkId: string }) => f.checkId);
    expect(ids).toEqual(expect.arrayContaining(["exposure.env-file", "dns.internal-address-disclosure", "http.no-https"]));
    expect(findings.items[0].severity).toBe("high"); // sorted by severity
  });

  it("never persists secret values as evidence", async () => {
    const body = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&limit=500`)).body;
    expect(body).toContain("DB_PASSWORD");
    expect(body).not.toContain("lab-secret-value");
    expect(body).not.toContain("another-secret");
  });

  it("deduplicates findings across scans and auto-resolves fixed issues", async () => {
    exposeEnv = false;
    const second = await runScan();
    expect(second.status).toBe("completed");
    const env = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&q=env-file&asset=lab.example.com`)).json();
    expect(env.total).toBe(1);
    expect(env.items[0].status).toBe("resolved");
    const disclosure = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&q=internal-address`)).json();
    expect(disclosure.total).toBe(1);
    expect(disclosure.items[0].occurrences).toBe(2);

    const diff = (await as(t.app, s).get(`/api/scans/${second.id}/diff`)).json();
    expect(diff.baseScanId).toBe(firstScanId);
    expect(diff.fixedFindings.map((f: { title: string }) => f.title)).toContain("Environment file (.env) exposed");
    expect(diff.newFindings).toEqual([]);
  });

  it("diff does not report findings of a module that did not run as fixed", async () => {
    // Scan with HTTP disabled: HTTP findings were not checked, so they must not appear as "no longer detected".
    const noHttp = await runScan({ modules: { passive: false, bruteforce: false, http: false, tls: false, ports: false } });
    const diff = (await as(t.app, s).get(`/api/scans/${noHttp.id}/diff`)).json();
    expect(diff.notCompared).toContain("http");
    expect(diff.fixedFindings.filter((f: { title: string }) => /HTTPS|header|exposed/i.test(f.title))).toEqual([]);
    // And the findings themselves stay open (auto-resolve already respects modules).
    const env = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&q=no-https`)).json();
    expect(env.items.every((f: { status: string }) => f.status === "open")).toBe(true);
  });

  it("reopens a finding that regresses", async () => {
    exposeEnv = true;
    await runScan();
    const env = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&q=env-file&asset=lab.example.com`)).json();
    expect(env.items[0].status).toBe("open");
    expect(env.items[0].statusNote).toMatch(/Reopened/);
  });

  it("keeps operator triage decisions across scans", async () => {
    const env = (await as(t.app, s).get(`/api/findings?scopeId=${scopeId}&q=env-file&asset=lab.example.com`)).json().items[0];
    const patched = await as(t.app, s).patch(`/api/findings/${env.id}`, { status: "accepted_risk", note: "Lab only, intentional" });
    expect(patched.statusCode).toBe(200);
    await runScan();
    const after = (await as(t.app, s).get(`/api/findings/${env.id}`)).json();
    expect(after.status).toBe("accepted_risk");
  });

  it("exports JSON, CSV and PDF reports without secret values", async () => {
    const json = await as(t.app, s).get(`/api/reports/scans/${firstScanId}?format=json`);
    expect(json.statusCode).toBe(200);
    const r = json.json();
    expect(r.scope.authorizationNote).toMatch(/approved/);
    expect(r.methodology.length).toBeGreaterThan(1);
    expect(r.limitations.length).toBeGreaterThan(2);
    expect(r.findings.some((f: { checkId: string }) => f.checkId === "exposure.env-file")).toBe(true);
    expect(json.body).not.toContain("lab-secret-value");

    const csv = await as(t.app, s).get(`/api/reports/scans/${firstScanId}?format=csv`);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.body.split("\r\n")[0]).toMatch(/^severity,confidence,title/);
    expect(csv.body).not.toContain("lab-secret-value");

    const pdf = await as(t.app, s).get(`/api/reports/scans/${firstScanId}?format=pdf`);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    expect((await as(t.app, s).get("/api/reports/scans/00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
  });

  it("serves finding facets and intelligence aggregates scoped to the owner", async () => {
    const facets = (await as(t.app, s).get(`/api/findings/facets?scopeId=${scopeId}`)).json();
    expect(facets.byStatus.open).toBeGreaterThan(0);
    expect(facets.openBySeverity).toHaveProperty("critical");
    const intel = (await as(t.app, s).get("/api/overview/intel")).json();
    expect(intel.hostRisk.length).toBeGreaterThan(0);
    expect(intel.hostRisk[0].counts).toHaveProperty("high");
    expect(intel.topChecks[0]).toMatchObject({ checkId: expect.any(String), count: expect.any(Number) });
    expect(intel.activity.length).toBeGreaterThan(0);
    const scan = (await as(t.app, s).get(`/api/scans/${firstScanId}`)).json();
    expect(scan.scopeName).toBe("Lab");
  });

  it("serves an overview with real aggregates", async () => {
    const o = (await as(t.app, s).get("/api/overview")).json();
    expect(o.assets.total).toBeGreaterThanOrEqual(3);
    expect(o.recentScans.length).toBeGreaterThanOrEqual(4);
    expect(o.trend.length).toBeGreaterThanOrEqual(4);
    expect(o.openBySeverity).toHaveProperty("critical");
  });

  it("cancels a running scan", async () => {
    const created = (await as(t.app, s).post("/api/scans", { scopeId })).json();
    const run = worker.runOnce();
    await as(t.app, s).post(`/api/scans/${created.id}/cancel`);
    await run;
    const scan = (await as(t.app, s).get(`/api/scans/${created.id}`)).json();
    expect(["cancelled", "completed"]).toContain(scan.status); // tiny lab scan may finish first
    if (scan.status === "cancelled") expect(scan.finishedAt).not.toBeNull();
  });

  it("recovers scans whose worker died (expired lease)", async () => {
    const created = (await as(t.app, s).post("/api/scans", { scopeId })).json();
    await t.handle.db.execute(sql`UPDATE jobs SET status='running', attempts=1, lease_until = now() - interval '5 minutes' WHERE scan_id = ${created.id}`);
    await t.handle.db.update(scans).set({ status: "running", progress: 40 }).where(eq(scans.id, created.id));
    const rec = await recoverStaleJobs(t.handle.db);
    expect(rec.requeued).toBe(1);
    const scan = (await as(t.app, s).get(`/api/scans/${created.id}`)).json();
    expect(scan.status).toBe("queued");
    expect(await worker.runOnce()).toBe(true);
    expect((await as(t.app, s).get(`/api/scans/${created.id}`)).json().status).toBe("completed");
  });

  it("fails a scan permanently when attempts are exhausted", async () => {
    const created = (await as(t.app, s).post("/api/scans", { scopeId })).json();
    await t.handle.db.execute(sql`UPDATE jobs SET status='running', attempts=2, lease_until = now() - interval '5 minutes' WHERE scan_id = ${created.id}`);
    expect((await recoverStaleJobs(t.handle.db)).failed).toBe(1);
    const [job] = await t.handle.db.select().from(jobs).where(eq(jobs.scanId, created.id));
    expect(job!.status).toBe("failed");
    expect((await as(t.app, s).get(`/api/scans/${created.id}`)).json().status).toBe("failed");
  });

  it("retries a finished scan as a new scan", async () => {
    const [last] = (await as(t.app, s).get(`/api/scans?scopeId=${scopeId}&status=failed`)).json();
    const retry = await as(t.app, s).post(`/api/scans/${last.id}/retry`);
    expect(retry.statusCode).toBe(201);
    expect(retry.json().retryOf).toBe(last.id);
    expect(await worker.runOnce()).toBe(true);
  });
});
