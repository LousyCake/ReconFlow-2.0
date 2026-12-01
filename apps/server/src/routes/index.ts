import type { FastifyInstance } from "fastify";
import type { AppContext } from "../app.js";
import { registerScopeRoutes } from "./scopes.js";
import { registerScanRoutes } from "./scans.js";
import { registerDataRoutes } from "./data.js";
import { registerReportRoutes } from "./reports.js";

export function registerRoutes(api: FastifyInstance, ctx: AppContext): void {
  registerScopeRoutes(api, ctx);
  registerScanRoutes(api, ctx);
  registerDataRoutes(api, ctx);
  registerReportRoutes(api, ctx);
}

export const notFound = { error: "not_found", message: "Not found" };
export const uuidParam = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
