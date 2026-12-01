import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { openDatabase, type DbHandle } from "@reconflow/db";
import { buildApp, type AppContext } from "../src/app.js";
import { testConfig } from "../src/config.js";

export interface TestCtx {
  app: FastifyInstance;
  handle: DbHandle;
  ctx: AppContext;
}

export async function createTestApp(): Promise<TestCtx> {
  const handle = await openDatabase({ dataDir: "memory" });
  const ctx: AppContext = { db: handle.db, cfg: testConfig() };
  const app = await buildApp(ctx);
  return { app, handle, ctx };
}

export interface Session {
  cookie: string;
  csrf: string;
  userId: string;
}

const cookieOf = (res: LightMyRequestResponse) => {
  const c = res.cookies.find((x) => x.name === "rf_session");
  if (!c) throw new Error(`no session cookie (status ${res.statusCode}: ${res.body})`);
  return c.value;
};

export async function setupUser(app: FastifyInstance, username = "operator", password = "correct-horse-battery"): Promise<Session> {
  const res = await app.inject({ method: "POST", url: "/api/auth/setup", payload: { username, password } });
  const body = res.json();
  return { cookie: cookieOf(res), csrf: body.csrfToken, userId: body.user.id };
}

export async function login(app: FastifyInstance, username: string, password: string): Promise<Session> {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password } });
  const body = res.json();
  return { cookie: cookieOf(res), csrf: body.csrfToken, userId: body.user.id };
}

/** Authenticated request helper (sends cookie + CSRF header). */
export function as(app: FastifyInstance, s: Session) {
  const req = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, cookies: { rf_session: s.cookie }, headers: { "x-csrf-token": s.csrf }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  return {
    get: (url: string) => req("GET", url),
    post: (url: string, payload?: unknown) => req("POST", url, payload ?? {}),
    put: (url: string, payload: unknown) => req("PUT", url, payload),
    patch: (url: string, payload: unknown) => req("PATCH", url, payload),
    del: (url: string) => req("DELETE", url),
  };
}

export const labScope = (over: Record<string, unknown> = {}) => ({
  name: "Lab",
  rootDomains: ["lab.example.com"],
  allowedCidrs: ["127.0.0.1/32"],
  httpPorts: [80, 443],
  authorizationNote: "Own lab network, approved by me for testing",
  authorizationConfirmed: true,
  ...over,
});
