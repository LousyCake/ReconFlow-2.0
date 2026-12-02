import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { GuardError } from "@reconflow/core";
import type { Db } from "@reconflow/db";
import type { Config } from "./config.js";
import { DuplicateJobError } from "./queue.js";
import { registerAuth } from "./security/auth.js";
import { registerRoutes } from "./routes/index.js";
import type { ScanWorker } from "./worker.js";

export interface AppContext {
  db: Db;
  cfg: Config;
  worker?: ScanWorker;
}

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      ctx.cfg.LOG_LEVEL === "silent"
        ? false
        : {
            level: ctx.cfg.LOG_LEVEL,
            redact: { paths: ["req.headers.cookie", "req.headers.authorization", 'req.headers["x-csrf-token"]', "res.headers['set-cookie']"], censor: "[REDACTED]" },
          },
    bodyLimit: 256 * 1024,
    trustProxy: false,
  });

  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: ctx.cfg.RECONFLOW_SECURE_COOKIES,
  });
  // API-only budget: static UI files (HTML, JS, fonts) are public and must not consume it, otherwise a few
  // open tabs (all behind one NAT address under Docker) can lock the UI out. Auth routes set stricter limits.
  await app.register(rateLimit, { max: 600, timeWindow: "1 minute", allowList: (req) => !req.url.startsWith("/api/") });

  // DNS-rebinding defence: a hostile page can rebind its own domain to 127.0.0.1 and then talk to
  // this server "same-origin". Only loopback names (any port) and explicitly configured hosts are served.
  const allowedHosts = new Set(["127.0.0.1", "localhost", "[::1]", ...ctx.cfg.RECONFLOW_ALLOWED_HOSTS]);
  app.addHook("onRequest", async (req, reply) => {
    const raw = (req.headers.host ?? "").toLowerCase();
    const name = raw.startsWith("[") ? raw.slice(0, raw.indexOf("]") + 1) : raw.split(":")[0];
    if (!name || !allowedHosts.has(name)) {
      return reply.code(421).send({ error: "host_not_allowed", message: "Unrecognized Host header. Add it to RECONFLOW_ALLOWED_HOSTS if this is intentional." });
    }
  });

  // Reject cross-origin state-changing requests (defence in depth alongside SameSite + CSRF token).
  app.addHook("onRequest", async (req, reply) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try {
        ok = new URL(origin).host === req.headers.host;
      } catch {
        ok = false;
      }
      if (!ok) return reply.code(403).send({ error: "origin", message: "Cross-origin request rejected" });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "validation", message: "Invalid request", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    }
    if (err instanceof GuardError) return reply.code(400).send({ error: err.code.toLowerCase(), message: err.message });
    if (err instanceof DuplicateJobError) return reply.code(409).send({ error: "duplicate", message: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ error: "request", message: (err as Error).message });
    req.log.error({ err }, "unhandled error");
    return reply.code(500).send({ error: "internal", message: "Internal server error" });
  });

  const { requireAuth } = registerAuth(app, ctx.db, ctx.cfg);
  app.get("/api/health", async () => ({ ok: true }));
  await app.register(async (api) => {
    api.addHook("preHandler", requireAuth);
    registerRoutes(api, ctx);
  });

  // Default: the built UI next to this package (apps/web/dist) in both source and bundled layouts.
  const webDir = ctx.cfg.RECONFLOW_WEB_DIR ? resolve(ctx.cfg.RECONFLOW_WEB_DIR) : resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (webDir && existsSync(webDir)) {
    // wildcard routing resolves files per request, so a rebuilt UI (new hashed assets) is served without a restart.
    await app.register(fastifyStatic, { root: webDir, wildcard: true, index: false });
    app.get("/", (_req, reply) => reply.sendFile("index.html"));
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split("?")[0] ?? "";
      // API and missing static files (anything with an extension) get a real 404; app routes get the SPA shell.
      if (path.startsWith("/api/") || /\.[a-z0-9]{1,8}$/i.test(path)) return reply.code(404).send({ error: "not_found", message: "Not found" });
      return reply.sendFile("index.html");
    });
  }
  return app;
}
