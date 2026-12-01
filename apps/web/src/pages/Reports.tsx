import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Download, FileJson, FileSpreadsheet, FileText } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Empty, ErrorBanner, Loading, Mono, PageHeader, SEV_HEX, SEV_TEXT, SeverityBar } from "../components/ui";
import { api } from "../lib/api";
import { fmtDate, fmtDuration } from "../lib/format";
import { useScopes, useSettings } from "../lib/hooks";
import { emptySeverityCounts, SEVERITIES, type Scan, type Severity } from "../lib/types";
import { MODULE_SHORT } from "./Scans";

const FORMATS = [
  { f: "pdf", label: "PDF", icon: FileText, note: "Formatted deliverable for stakeholders" },
  { f: "json", label: "JSON", icon: FileJson, note: "Complete machine-readable record" },
  { f: "csv", label: "CSV", icon: FileSpreadsheet, note: "Findings for spreadsheets and ticketing" },
] as const;

const MODULE_NAMES: Record<string, string> = { passive: "Certificate Transparency", bruteforce: "DNS wordlist", http: "HTTP exposure checks", tls: "TLS inspection", ports: "TCP port scan" };

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const scans = useQuery({ queryKey: ["scans", { status: "completed" }], queryFn: () => api<Scan[]>("/api/scans?status=completed&limit=100") });
  const scopes = useScopes();
  const settings = useSettings();
  const selectedId = params.get("scan") ?? scans.data?.[0]?.id;
  const s = scans.data?.find((x) => x.id === selectedId);
  const scope = scopes.data?.find((x) => x.id === s?.scopeId);

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Reports" context="Assessment deliverables generated from completed scans · exports are recorded in the audit log" />
      {scans.isLoading ? (
        <Loading />
      ) : scans.error ? (
        <div className="p-6"><ErrorBanner error={scans.error} /></div>
      ) : !scans.data!.length ? (
        <Empty title="No reports yet" action={<Link to="/scans?new=1" className="text-xs text-signal hover:underline">Start a scan</Link>}>
          A report becomes available when a scan completes. It contains the scope and authorization statement, methodology, findings with redacted evidence, assets and limitations.
        </Empty>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)]">
          <nav aria-label="Completed scans" className="min-h-0 overflow-y-auto border-r border-line bg-nav/40">
            <ul>
              {scans.data!.map((x) => {
                const sev = { ...emptySeverityCounts(), ...(x.stats.bySeverity ?? {}) } as Record<Severity, number>;
                return (
                  <li key={x.id}>
                    <button
                      type="button"
                      aria-current={x.id === selectedId ? "true" : undefined}
                      onClick={() => setParams({ scan: x.id }, { replace: true })}
                      className={clsx("block w-full border-b border-line/70 px-4 py-3 text-left", x.id === selectedId ? "bg-surface-2 shadow-[inset_2px_0_0_var(--color-signal)]" : "hover:bg-surface-2/50")}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{x.scopeName}</span>
                        <span className="shrink-0 text-[11px] text-fg-3">{fmtDate(x.finishedAt)}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <SeverityBar counts={sev} height={4} className="flex-1" />
                        <span className="tnum font-mono text-[11px] text-fg-3">{x.stats.findings ?? 0}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="min-h-0 overflow-y-auto bg-canvas px-6 py-6">
            {s && (
              <div className="mx-auto max-w-[760px]">
                <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Download report">
                  {FORMATS.map(({ f, label, icon: Icon, note }) => (
                    <a key={f} href={`/api/reports/scans/${s.id}?format=${f}`} download title={note} className="group inline-flex items-center gap-2 rounded-sm border border-line-2 bg-surface-2 px-3 py-1.5 text-xs hover:border-signal/60">
                      <Icon className="size-3.5 text-fg-3 group-hover:text-signal" aria-hidden />
                      <span>Download {label}</span>
                      <Download className="size-3 text-fg-3" aria-hidden />
                    </a>
                  ))}
                </div>

                {/* Cover preview */}
                <article className="rounded-sm border border-line-2 bg-surface shadow-[0_16px_48px_rgba(0,0,0,0.35)]" aria-label="Report preview">
                  <div className="h-1 bg-signal" aria-hidden />
                  <div className="px-10 pt-9 pb-8">
                    <div className="font-mono text-[11px] tracking-[0.18em] text-fg-3 uppercase">Attack Surface Assessment</div>
                    <h2 className="mt-2 text-[26px] leading-tight font-semibold tracking-[-0.02em]">{s.scopeName}</h2>
                    <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-2 text-[13px] sm:grid-cols-4">
                      {[
                        ["Assessed", fmtDate(s.startedAt)],
                        ["Duration", fmtDuration(s.startedAt, s.finishedAt)],
                        ["Prepared by", settings.data?.reportAuthor || "Not set (Settings)"],
                        ["Reference", s.id.slice(0, 8)],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-[11px] text-fg-3">{k}</dt>
                          <dd className={clsx(k === "Reference" && "font-mono")}>{v}</dd>
                        </div>
                      ))}
                    </dl>

                    <section className="mt-7">
                      <h3 className="label mb-2">Summary</h3>
                      <p className="text-[13px] leading-relaxed text-fg-2">{summaryText(s)}</p>
                      <div className="mt-4 grid grid-cols-5 border-y border-line">
                        {SEVERITIES.map((v) => (
                          <div key={v} className="border-r border-line px-3 py-2.5 last:border-r-0" style={{ boxShadow: `inset 0 2px 0 ${(s.stats.bySeverity?.[v] ?? 0) ? SEV_HEX[v] : "transparent"}` }}>
                            <div className={clsx("text-[11px] font-semibold uppercase", SEV_TEXT[v])}>{v}</div>
                            <div className="tnum font-mono text-lg">{s.stats.bySeverity?.[v] ?? 0}</div>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="mt-7 grid gap-6 sm:grid-cols-2">
                      <div>
                        <h3 className="label mb-2">Scope & authorization</h3>
                        <ul className="space-y-0.5">
                          {(s.scopeDomains?.length ? s.scopeDomains : (scope?.rootDomains ?? [])).map((d) => (
                            <li key={d}>
                              <Mono>{d}</Mono>
                            </li>
                          ))}
                        </ul>
                        {scope && <p className="mt-2 border-l-2 border-line-2 pl-2 text-xs leading-relaxed text-fg-3">{scope.authorizationNote}</p>}
                      </div>
                      <div>
                        <h3 className="label mb-2">Methodology</h3>
                        <ul className="space-y-0.5 text-[13px]">
                          <li className="text-fg-2">DNS resolution & email posture</li>
                          {MODULE_SHORT.filter(([k]) => s.config.modules[k]).map(([k]) => (
                            <li key={k} className="text-fg-2">
                              {MODULE_NAMES[k]}
                              {k === "ports" && <span className="text-fg-3"> ({s.config.ports.length} ports)</span>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </section>

                    <section className="mt-7">
                      <h3 className="label mb-2">Contents</h3>
                      <ol className="divide-y divide-line/70 border-y border-line/70 text-[13px]">
                        {[
                          ["1", "Scope, authorization and methodology"],
                          ["2", "Summary by severity"],
                          ["3", `Findings with evidence and remediation (${s.stats.findings ?? 0})`],
                          ["4", `Asset inventory (${s.stats.hosts ?? 0} hosts, ${s.stats.openPorts ?? 0} open ports)`],
                          ["5", "Limitations and responsible use"],
                        ].map(([n, t]) => (
                          <li key={n} className="flex gap-4 py-1.5">
                            <Mono className="w-4 text-fg-3">{n}</Mono>
                            <span className="text-fg-2">{t}</span>
                          </li>
                        ))}
                      </ol>
                    </section>
                  </div>
                </article>
                <p className="mt-3 text-xs text-fg-3">Preview of the report cover. Evidence in every format is the redacted evidence stored at scan time.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function summaryText(s: Scan): string {
  const st = s.stats;
  const sev = st.bySeverity ?? emptySeverityCounts();
  const serious = sev.critical + sev.high;
  const parts = [
    `ReconFlow examined ${st.hosts ?? 0} host${st.hosts === 1 ? "" : "s"} in scope, of which ${st.liveHosts ?? 0} responded`,
    st.openPorts ? `, and found ${st.openPorts} open TCP service${st.openPorts === 1 ? "" : "s"}` : "",
    `. ${st.findings ?? 0} finding${st.findings === 1 ? " was" : "s were"} recorded`,
    serious ? `, including ${sev.critical ? `${sev.critical} critical and ` : ""}${sev.high} high-severity issue${sev.high === 1 ? "" : "s"} that should be prioritized` : ", none of them rated critical or high",
    ".",
    st.newFindings !== undefined && st.resolvedFindings !== undefined ? ` Compared with the previous scan, ${st.newFindings} finding(s) are new and ${st.resolvedFindings} are no longer detected.` : "",
  ];
  return parts.join("");
}
