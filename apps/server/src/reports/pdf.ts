import PDFDocument from "pdfkit";
import type { ReportData } from "./build.js";

const SEV_COLOR: Record<string, string> = { critical: "#b91c1c", high: "#dc2626", medium: "#d97706", low: "#2563eb", info: "#6b7280" };

/** Render a self-contained PDF (standard fonts only; no network or external assets). */
export function renderPdf(r: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `ReconFlow report: ${r.scope.name}`, Author: r.meta.author || "ReconFlow", Creator: r.meta.tool } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const h1 = (t: string) => doc.moveDown(0.5).font("Helvetica-Bold").fontSize(16).fillColor("#111827").text(t).moveDown(0.3);
    const h2 = (t: string) => doc.moveDown(0.4).font("Helvetica-Bold").fontSize(12).fillColor("#111827").text(t).moveDown(0.2);
    const p = (t: string, opts: { color?: string; size?: number } = {}) => doc.font("Helvetica").fontSize(opts.size ?? 10).fillColor(opts.color ?? "#374151").text(t, { align: "left" });
    const kv = (k: string, v: string) => doc.font("Helvetica-Bold").fontSize(10).fillColor("#111827").text(`${k}: `, { continued: true }).font("Helvetica").fillColor("#374151").text(v);

    // Cover
    doc.font("Helvetica-Bold").fontSize(24).fillColor("#0f172a").text("Attack Surface Assessment");
    doc.moveDown(0.3).font("Helvetica").fontSize(14).fillColor("#334155").text(r.scope.name);
    doc.moveDown(1);
    kv("Scope", r.scope.rootDomains.join(", "));
    if (r.scope.excludedHosts.length) kv("Excluded", r.scope.excludedHosts.join(", "));
    kv("Scan", `${r.scan.id} (${r.scan.status})`);
    kv("Started", r.scan.startedAt ?? "n/a");
    kv("Finished", r.scan.finishedAt ?? "n/a");
    kv("Generated", r.meta.generatedAt);
    if (r.meta.author) kv("Prepared by", r.meta.author);
    doc.moveDown(0.5);
    kv("Authorization", r.scope.authorizationNote);

    h1("Summary");
    const sevs = Object.entries(r.summary.bySeverity);
    sevs.forEach(([sev, n]) => {
      doc.font("Helvetica-Bold").fontSize(11).fillColor(SEV_COLOR[sev] ?? "#000").text(`${sev.toUpperCase()}: `, { continued: true }).font("Helvetica").fillColor("#111827").text(String(n));
    });
    p(`${r.summary.totalFindings} findings across ${r.summary.totalAssets} assets observed in this scan.`);

    h1("Methodology");
    r.methodology.forEach((m) => p(`- ${m}`));

    h1("Findings");
    if (!r.findings.length) p("No findings were recorded in this scan.");
    for (const f of r.findings) {
      if (doc.y > 680) doc.addPage();
      doc.moveDown(0.4).font("Helvetica-Bold").fontSize(11).fillColor(SEV_COLOR[f.severity] ?? "#000").text(`[${f.severity.toUpperCase()}] `, { continued: true }).fillColor("#111827").text(f.title);
      p(`Asset: ${f.asset}${f.location ? ` (${f.location})` : ""}  |  Confidence: ${f.confidence}  |  Status: ${f.status}${f.newInThisScan ? "  |  NEW" : ""}`, { size: 9, color: "#6b7280" });
      p(f.description);
      const ev = (f.evidence as { summary?: string })?.summary;
      if (ev) p(`Evidence: ${ev}`, { size: 9, color: "#1f2937" });
      p(`Detection: ${f.detectionMethod}`, { size: 9, color: "#6b7280" });
      p(`Remediation: ${f.remediation}`, { size: 9, color: "#065f46" });
    }

    h1("Assets");
    for (const a of r.assets) {
      if (doc.y > 760) doc.addPage();
      p(`${a.value}  (${a.kind}, ${a.status})${a.newInThisScan ? "  NEW" : ""}`, { size: 9 });
    }

    h1("Limitations");
    r.limitations.forEach((l) => p(`- ${l}`));
    h2("Responsible use");
    p("This assessment was limited to the declared, authorized scope. ReconFlow enforces that scope technically, but the operator is responsible for its legitimacy.");
    doc.end();
  });
}
