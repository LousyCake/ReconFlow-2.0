import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { sessions, users, type Db } from "@reconflow/db";
import { audit } from "../audit.js";
import type { Config } from "../config.js";
import { hashPassword, passwordProblems, verifyPassword } from "./password.js";

export const SESSION_COOKIE = "rf_session";
export const CSRF_HEADER = "x-csrf-token";

declare module "fastify" {
  interface FastifyRequest {
    user: { id: string; username: string } | null;
    sessionInfo: { id: string; csrfToken: string } | null;
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const Credentials = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9_.-]+$/, "letters, digits, _ . - only"),
  password: z.string().min(1).max(256),
});

/** Constant work for unknown users so response time does not reveal valid usernames. */
let dummyHash: Promise<string> | null = null;

export function registerAuth(app: FastifyInstance, db: Db, cfg: Config): { requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<void> } {
  dummyHash ??= hashPassword("not-a-real-password-placeholder", cfg.RECONFLOW_SCRYPT_LOG2N);
  app.decorateRequest("user", null);
  app.decorateRequest("sessionInfo", null);

  app.addHook("onRequest", async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token || token.length > 128) return;
    const [row] = await db
      .select({ id: sessions.id, csrf: sessions.csrfToken, userId: users.id, username: users.username })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())));
    if (row) {
      req.user = { id: row.userId, username: row.username };
      req.sessionInfo = { id: row.id, csrfToken: row.csrf };
    }
  });

  const createSession = async (req: FastifyRequest, reply: FastifyReply, userId: string) => {
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    const token = randomBytes(32).toString("base64url");
    const csrfToken = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + cfg.RECONFLOW_SESSION_HOURS * 3600_000);
    await db.insert(sessions).values({
      id: sha256(token),
      userId,
      csrfToken,
      expiresAt,
      ip: req.ip,
      userAgent: (req.headers["user-agent"] ?? "").slice(0, 200),
    });
    reply.setCookie(SESSION_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: cfg.RECONFLOW_SECURE_COOKIES,
      expires: expiresAt,
    });
    return csrfToken;
  };

  const requireAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user || !req.sessionInfo) return reply.code(401).send({ error: "unauthenticated", message: "Sign in required" });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const sent = req.headers[CSRF_HEADER];
      if (typeof sent !== "string" || !safeEqual(sent, req.sessionInfo.csrfToken)) {
        return reply.code(403).send({ error: "csrf", message: "Missing or invalid CSRF token" });
      }
    }
  };

  const userCount = async () => (await db.select({ n: count() }).from(users))[0]!.n;

  app.get("/api/auth/status", async (req) => ({
    setupRequired: (await userCount()) === 0,
    authenticated: !!req.user,
    user: req.user,
    csrfToken: req.sessionInfo?.csrfToken ?? null,
  }));

  app.post("/api/auth/setup", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = Credentials.parse(req.body);
    const problem = passwordProblems(body.password, body.username);
    if (problem) return reply.code(400).send({ error: "weak_password", message: problem });
    // Hash before the transaction; insert only if still no users (first-run race safe).
    const hash = await hashPassword(body.password, cfg.RECONFLOW_SCRYPT_LOG2N);
    const created = await db.transaction(async (tx) => {
      const [{ n }] = (await tx.select({ n: count() }).from(users)) as [{ n: number }];
      if (n > 0) return null;
      const [u] = await tx.insert(users).values({ username: body.username, passwordHash: hash }).returning({ id: users.id });
      return u!;
    });
    if (!created) return reply.code(409).send({ error: "setup_complete", message: "Setup has already been completed" });
    const csrfToken = await createSession(req, reply, created.id);
    await audit(db, { userId: created.id, action: "auth.setup", target: body.username, ip: req.ip });
    return { user: { id: created.id, username: body.username }, csrfToken };
  });

  app.post("/api/auth/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = Credentials.parse(req.body);
    const [u] = await db.select().from(users).where(eq(users.username, body.username));
    const ok = u ? await verifyPassword(body.password, u.passwordHash) : (await verifyPassword(body.password, await dummyHash!), false);
    if (!u || !ok) {
      await audit(db, { action: "auth.login_failed", target: body.username, ip: req.ip });
      return reply.code(401).send({ error: "invalid_credentials", message: "Invalid username or password" });
    }
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
    const csrfToken = await createSession(req, reply, u.id);
    await audit(db, { userId: u.id, action: "auth.login", ip: req.ip });
    return { user: { id: u.id, username: u.username }, csrfToken };
  });

  app.post("/api/auth/logout", { preHandler: requireAuth }, async (req, reply) => {
    await db.delete(sessions).where(eq(sessions.id, req.sessionInfo!.id));
    await audit(db, { userId: req.user!.id, action: "auth.logout", ip: req.ip });
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.post("/api/auth/password", { preHandler: requireAuth, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({ currentPassword: z.string().max(256), newPassword: z.string().max(256) }).parse(req.body);
    const [u] = await db.select().from(users).where(eq(users.id, req.user!.id));
    if (!u || !(await verifyPassword(body.currentPassword, u.passwordHash))) {
      return reply.code(400).send({ error: "invalid_credentials", message: "Current password is incorrect" });
    }
    const problem = passwordProblems(body.newPassword, u.username);
    if (problem) return reply.code(400).send({ error: "weak_password", message: problem });
    await db.update(users).set({ passwordHash: await hashPassword(body.newPassword, cfg.RECONFLOW_SCRYPT_LOG2N) }).where(eq(users.id, u.id));
    // Invalidate every other session after a password change.
    await db.delete(sessions).where(and(eq(sessions.userId, u.id)));
    const csrfToken = await createSession(req, reply, u.id);
    await audit(db, { userId: u.id, action: "auth.password_changed", ip: req.ip });
    return { ok: true, csrfToken };
  });

  return { requireAuth };
}
