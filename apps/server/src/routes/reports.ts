import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";
import { audit } from "../audit.js";
import { buildReport, findingsCsv } from "../reports/build.js";
import { renderPdf } from "../reports/pdf.js";
import { notFound, uuidParam } from "./index.js";

export function registerReportRoutes(api: FastifyInstance, { db }: AppContext): void {
  api.get<{ Params: { id: string } }>("/api/reports/scans/:id", async (req, reply) => {
    if (!uuidParam(req.params.id)) return reply.code(404).send(notFound);
    const { format } = z.object({ format: z.enum(["json", "csv", "pdf"]).default("json") }).parse(req.query);
    const report = await buildReport(db, req.user!.id, req.params.id);
    if (!report) return reply.code(404).send(notFound);
    await audit(db, { userId: req.user!.id, action: "report.export", target: req.params.id, ip: req.ip, details: { format } });
    const base = `reconflow-${report.scope.name.replace(/[^a-z0-9-]+/gi, "_").slice(0, 40)}-${req.params.id.slice(0, 8)}`;
    reply.header("cache-control", "no-store");
    if (format === "csv") {
      return reply.type("text/csv; charset=utf-8").header("content-disposition", `attachment; filename="${base}.csv"`).send(findingsCsv(report));
    }
    if (format === "pdf") {
      return reply.type("application/pdf").header("content-disposition", `attachment; filename="${base}.pdf"`).send(await renderPdf(report));
    }
    return reply.type("application/json").header("content-disposition", `attachment; filename="${base}.json"`).send(JSON.stringify(report, null, 2));
  });
}
