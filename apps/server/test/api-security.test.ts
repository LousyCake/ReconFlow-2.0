import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLog, users } from "@reconflow/db";
import { hashPassword } from "../src/security/password.js";
import { as, createTestApp, labScope, login, setupUser, type Session, type TestCtx } from "./helpers.js";

let t: TestCtx;
let alice: Session;
let bob: Session;

beforeAll(async () => {
  t = await createTestApp();
  alice = await setupUser(t.app, "alice", "orchid-velvet-harbor-91");
  // Second user inserted directly: setup is single-use by design.
  await t.handle.db.insert(users).values({ username: "bob", passwordHash: await hashPassword("granite-meadow-lantern-7", 10) });
  bob = await login(t.app, "bob", "granite-meadow-lantern-7");
});
afterAll(async () => {
  await t.app.close();
  await t.handle.close();
});

describe("authentication", () => {
  it("allows setup only once", async () => {
    const res = await t.app.inject({ method: "POST", url: "/api/auth/setup", payload: { username: "mallory", password: "another-long-password" } });
    expect(res.statusCode).toBe(409);
  });

  it("rejects weak passwords at setup", async () => {
    const fresh = await createTestApp();
    const res = await fresh.app.inject({ method: "POST", url: "/api/auth/setup", payload: { username: "admin", password: "short" } });
    expect(res.statusCode).toBe(400);
    await fresh.app.close();
    await fresh.handle.close();
  });

  it("issues HttpOnly SameSite=Strict session cookies and never returns password hashes", async () => {
    const res = await t.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "alice", password: "orchid-velvet-harbor-91" } }); // gitleaks:allow (test-only password)
    const c = res.cookies.find((x) => x.name === "rf_session")!;
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("Strict");
    expect(res.body).not.toMatch(/scrypt\$|passwordHash/);
  });

  it("rejects wrong passwords and unknown users identically", async () => {
    const a = await t.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "alice", password: "wrong-password-x" } });
    const b = await t.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "nobody", password: "wrong-password-x" } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.body).toBe(b.body);
  });

  it.each([
    ["no cookie", {}],
    ["forged cookie", { cookies: { rf_session: "forged-token-value" } }],
  ])("blocks API access with %s", async (_n, extra) => {
    const res = await t.app.inject({ method: "GET", url: "/api/scopes", ...extra });
    expect(res.statusCode).toBe(401);
  });

  it("requires the CSRF token on state-changing requests", async () => {
    const res = await t.app.inject({ method: "POST", url: "/api/scopes", cookies: { rf_session: alice.cookie }, payload: labScope() });
    expect(res.statusCode).toBe(403);
    const wrong = await t.app.inject({ method: "POST", url: "/api/scopes", cookies: { rf_session: alice.cookie }, headers: { "x-csrf-token": bob.csrf }, payload: labScope() });
    expect(wrong.statusCode).toBe(403);
  });

  it.each(["attacker.example", "attacker.example:8787", "127.0.0.1.nip.io", "127.0.0.1.attacker.example:8787"])("rejects DNS-rebinding Host header %j", async (host) => {
    const res = await t.app.inject({ method: "GET", url: "/api/auth/status", headers: { host } });
    expect(res.statusCode).toBe(421);
    const setup = await t.app.inject({ method: "POST", url: "/api/auth/setup", headers: { host }, payload: { username: "x", password: "y" } });
    expect(setup.statusCode).toBe(421);
  });

  it.each(["127.0.0.1:8787", "localhost:8788", "[::1]:8787", "LOCALHOST"])("accepts loopback Host %j", async (host) => {
    const res = await t.app.inject({ method: "GET", url: "/api/health", headers: { host } });
    expect(res.statusCode).toBe(200);
  });

  it("rejects cross-origin state-changing requests", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/scopes",
      cookies: { rf_session: alice.cookie },
      headers: { "x-csrf-token": alice.csrf, origin: "https://evil.example", host: "127.0.0.1:8787" },
      payload: labScope(),
    });
    expect(res.statusCode).toBe(403);
  });

  it("invalidates the session on logout", async () => {
    const s = await login(t.app, "alice", "orchid-velvet-harbor-91");
    expect((await as(t.app, s).post("/api/auth/logout")).statusCode).toBe(200);
    expect((await as(t.app, s).get("/api/scopes")).statusCode).toBe(401);
  });

  it("rate-limits login attempts", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push((await t.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "x-user", password: "nope-nope-nope" } })).statusCode);
    }
    expect(codes).toContain(429);
  });

  it("does not count static UI requests against the API rate limit", async () => {
    const fresh = await createTestApp();
    for (let i = 0; i < 650; i++) await fresh.app.inject({ method: "GET", url: `/assets/app-${i}.js` });
    expect((await fresh.app.inject({ method: "GET", url: "/api/health" })).statusCode).toBe(200);
    await fresh.app.close();
    await fresh.handle.close();
  });

  it("never writes passwords to the audit log", async () => {
    const rows = await t.handle.db.select().from(auditLog);
    expect(JSON.stringify(rows)).not.toMatch(/passphrase|wrong-password|nope-nope/);
  });

  it("sends security headers", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/health" });
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
  });
});

describe("authorization and validation", () => {
  let scopeId: string;

  it("requires an explicit authorization statement for scopes", async () => {
    const res = await as(t.app, alice).post("/api/scopes", { ...labScope(), authorizationConfirmed: false });
    expect(res.statusCode).toBe(400);
    const res2 = await as(t.app, alice).post("/api/scopes", { ...labScope(), authorizationNote: "" });
    expect(res2.statusCode).toBe(400);
  });

  it.each([
    [{ rootDomains: ["localhost"] }],
    [{ rootDomains: ["http://example.com"] }],
    [{ rootDomains: ["127.0.0.1"] }],
    [{ allowedCidrs: ["10.0.0.0/8"] }],
    [{ allowedCidrs: ["not-a-cidr"] }],
    [{ httpPorts: [0] }],
  ])("rejects invalid scope %j", async (over) => {
    expect((await as(t.app, alice).post("/api/scopes", labScope(over))).statusCode).toBe(400);
  });

  it("normalizes valid scopes", async () => {
    const res = await as(t.app, alice).post("/api/scopes", labScope({ rootDomains: ["LAB.Example.com."] }));
    expect(res.statusCode).toBe(201);
    scopeId = res.json().id;
    expect(res.json().rootDomains).toEqual(["lab.example.com"]);
  });

  it("hides other users' scopes, scans and findings", async () => {
    const scan = await as(t.app, alice).post("/api/scans", { scopeId });
    expect(scan.statusCode).toBe(201);
    const scanId = scan.json().id;
    const asBob = as(t.app, bob);
    expect((await asBob.get(`/api/scopes/${scopeId}`)).statusCode).toBe(404);
    expect((await asBob.get(`/api/scans/${scanId}`)).statusCode).toBe(404);
    expect((await asBob.post(`/api/scans/${scanId}/cancel`)).statusCode).toBe(404);
    expect((await asBob.post("/api/scans", { scopeId })).statusCode).toBe(404);
    expect((await asBob.del(`/api/scopes/${scopeId}`)).statusCode).toBe(404);
    expect((await asBob.get("/api/scopes")).json()).toEqual([]);
    expect((await asBob.get("/api/scans")).json()).toEqual([]);
  });

  it("prevents duplicate active scans for one scope and allows cancelling a queued scan", async () => {
    const dup = await as(t.app, alice).post("/api/scans", { scopeId });
    expect(dup.statusCode).toBe(409);
    const [active] = (await as(t.app, alice).get(`/api/scans?scopeId=${scopeId}&status=queued`)).json();
    expect((await as(t.app, alice).post(`/api/scans/${active.id}/cancel`)).statusCode).toBe(200);
    expect((await as(t.app, alice).get(`/api/scans/${active.id}`)).json().status).toBe("cancelled");
    expect((await as(t.app, alice).post("/api/scans", { scopeId })).statusCode).toBe(201);
  });

  it("rejects malformed ids and oversized scan configs", async () => {
    expect((await as(t.app, alice).get("/api/scans/not-a-uuid")).statusCode).toBe(404);
    const big = await as(t.app, alice).post("/api/scans", { scopeId, config: { ports: Array.from({ length: 101 }, (_, i) => i + 1) } });
    expect(big.statusCode).toBe(400);
  });

  it("requires a justification note when closing findings", async () => {
    const res = await as(t.app, alice).patch("/api/findings/00000000-0000-4000-8000-000000000000", { status: "false_positive" });
    expect(res.statusCode).toBe(400);
  });
});
