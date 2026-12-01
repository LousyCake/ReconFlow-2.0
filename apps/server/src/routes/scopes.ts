import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { normalizeScope, parseCidrs } from "@reconflow/core";
import { scopes } from "@reconflow/db";
import type { AppContext } from "../app.js";
import { audit } from "../audit.js";
import { notFound, uuidParam } from "./index.js";

const ScopeBody = z.object({
  name: z.string().trim().min(1).max(100),
  rootDomains: z.array(z.string().max(255)).min(1).max(50),
  excludedHosts: z.array(z.string().max(255)).max(500).default([]),
  allowedCidrs: z.array(z.string().max(64)).max(50).default([]),
  httpPorts: z.array(z.number().int().min(1).max(65535)).min(1).max(20).default([80, 443]),
  authorizationNote: z.string().trim().min(10, "Describe who authorized this assessment (min 10 characters)").max(2000),
  authorizationConfirmed: z.literal(true, { message: "You must confirm you are authorized to assess these targets" }),
});

/** Validates via the same core functions the scanner uses, and returns the normalized form. */
function normalize(body: z.infer<typeof ScopeBody>) {
  const n = normalizeScope({
    rootDomains: body.rootDomains,
    excludedHosts: body.excludedHosts,
    allowedCidrs: body.allowedCidrs,
    allowedPorts: body.httpPorts,
  });
  // Very broad allowlists are almost always a mistake.
  for (const [addr, bits] of parseCidrs(body.allowedCidrs)) {
    if (bits < (addr.kind() === "ipv4" ? 16 : 48)) throw Object.assign(new Error(`CIDR too broad: ${addr.toString()}/${bits} (minimum /16 IPv4, /48 IPv6)`), { statusCode: 400 });
  }
  return {
    name: body.name,
    rootDomains: n.rootDomains,
    excludedHosts: [...n.excludedHosts],
    allowedCidrs: n.allowedCidrs,
    httpPorts: [...n.allowedPorts],
    authorizationNote: body.authorizationNote,
  };
}

export function registerScopeRoutes(api: FastifyInstance, { db }: AppContext): void {
  api.get("/api/scopes", async (req) =>
    db.select().from(scopes).where(eq(scopes.ownerId, req.user!.id)).orderBy(desc(scopes.createdAt)),
  );

  api.get<{ Params: { id: string } }>("/api/scopes/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const [row] = await db.select().from(scopes).where(and(eq(scopes.id, req.params.id), eq(scopes.ownerId, req.user!.id)));
    return row ?? reply.code(404).send(notFound);
  });

  api.post("/api/scopes", async (req, reply) => {
    const values = normalize(ScopeBody.parse(req.body));
    const [row] = await db.insert(scopes).values({ ...values, ownerId: req.user!.id, authorizedAt: new Date() }).returning();
    await audit(db, { userId: req.user!.id, action: "scope.create", target: row!.id, ip: req.ip, details: { rootDomains: values.rootDomains, allowedCidrs: values.allowedCidrs } });
    return reply.code(201).send(row);
  });

  api.put<{ Params: { id: string } }>("/api/scopes/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const values = normalize(ScopeBody.parse(req.body));
    const [row] = await db
      .update(scopes)
      .set({ ...values, authorizedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(scopes.id, req.params.id), eq(scopes.ownerId, req.user!.id)))
      .returning();
    if (!row) return reply.code(404).send(notFound);
    await audit(db, { userId: req.user!.id, action: "scope.update", target: row.id, ip: req.ip, details: { rootDomains: values.rootDomains, allowedCidrs: values.allowedCidrs } });
    return row;
  });

  api.delete<{ Params: { id: string } }>("/api/scopes/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const [row] = await db
      .delete(scopes)
      .where(and(eq(scopes.id, req.params.id), eq(scopes.ownerId, req.user!.id)))
      .returning({ id: scopes.id, name: scopes.name });
    if (!row) return reply.code(404).send(notFound);
    await audit(db, { userId: req.user!.id, action: "scope.delete", target: row.id, ip: req.ip, details: { name: row.name } });
    return { ok: true };
  });
}
