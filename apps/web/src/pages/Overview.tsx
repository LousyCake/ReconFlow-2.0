import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowUpRight, Check } from "lucide-react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Empty, ErrorBanner, Loading, Mono, PageBody, PageHeader, Panel, ProgressBar, ScanStatusMark, SEV_HEX, SEV_TEXT, SeverityBar, SeverityMeter, Time } from "../components/ui";
import { api } from "../lib/api";
import { daysUntil, describeAction, fmtStamp, notComparedNote } from "../lib/format";
import { isActive } from "../lib/hooks";
import { emptySeverityCounts, SEVERITIES, type Intel, type Overview, type ScanDiff, type Severity } from "../lib/types";

const tooltipStyle = { background: "#161a20", border: "1px solid #2d3440", borderRadius: 3, fontSize: 12, color: "#e7e9ec", padding: "6px 8px" };

export function OverviewPage() {
  const ov = useQuery({
    queryKey: ["overview"],
    queryFn: () => api<Overview>("/api/overview"),
    refetchInterval: (q) => (q.state.data?.recentScans.some(isActive) ? 2500 : false),
  });
  const intel = useQuery({ queryKey: ["intel"], queryFn: () => api<Intel>("/api/overview/intel"), enabled: !!ov.data?.scopes.length });
  const latest = ov.data?.trend[ov.data.trend.length - 1];
  const diff = useQuery({ queryKey: ["scan-diff", latest?.scanId], queryFn: () => api<ScanDiff>(`/api/scans/${latest!.scanId}/diff`), enabled: !!latest });

  if (ov.isLoading) return <Loading />;
  if (ov.error) return <PageBody><ErrorBanner error={ov.error} /></PageBody>;
  const o = ov.data!;
  if (o.scopes.length === 0 || o.trend.length === 0) return <Onboarding hasScope={o.scopes.length > 0} running={o.recentScans.find(isActive)} />;

  const open = SEVERITIES.reduce((s, k) => s + o.openBySeverity[k], 0);
  const services = o.assets.byKind.service ?? 0;
  const hosts = o.assets.total - services;
  const certSoon = intel.data?.certificates.filter((c) => daysUntil(c.validTo) <= 30).length;
  const running = o.recentScans.find(isActive);
  const lastDone = o.recentScans.find((s) => s.status === "completed");

  return (
    <>
      <PageHeader
        title="Overview"
        context={
          <span className="flex flex-wrap items-center gap-x-3">
            {o.scopes.map((s) => (
              <span key={s.id}>
                {s.name} <span className="text-fg-3">· {s.rootDomains.length} root domain{s.rootDomains.length === 1 ? "" : "s"}</span>
              </span>
            ))}
            {lastDone && (
              <span>
                · last completed scan <Time iso={lastDone.finishedAt} />
              </span>
            )}
          </span>
        }
        actions={
          <Link to="/scans?new=1">
            <Button variant="primary">New scan</Button>
          </Link>
        }
      />
      <PageBody className="space-y-4">
        {running && (
          <Link to={`/scans/${running.id}`} className="flex items-center gap-4 rounded-md border border-signal/35 bg-signal/[0.04] px-4 py-2.5 hover:border-signal/60">
            <ScanStatusMark status={running.status} />
            <span className="text-[13px]">{running.scopeName}</span>
            <span className="text-xs text-fg-3">{running.stage}</span>
            <div className="ml-auto w-56">
              <ProgressBar value={running.progress} active label="Scan progress" />
            </div>
            <Mono className="tnum w-10 text-right text-fg-2">{running.progress}%</Mono>
          </Link>
        )}

        {/* Posture strip */}
        <section aria-label="Exposure posture" className="rounded-md border border-line bg-surface">
          <div className="grid grid-cols-2 divide-line sm:grid-cols-4 xl:grid-cols-7 xl:divide-x [&>*]:border-line max-xl:[&>*]:border-b">
            <Metric label="Open findings" value={open} to="/findings" />
            <Metric label="Critical" value={o.openBySeverity.critical} tone={o.openBySeverity.critical ? "critical" : undefined} to="/findings?severity=critical" />
            <Metric label="High" value={o.openBySeverity.high} tone={o.openBySeverity.high ? "high" : undefined} to="/findings?severity=high" />
            <Metric label="Hosts" value={hosts} sub="domains and subdomains" to="/assets" />
            <Metric label="Services" value={services} sub="TLS endpoints + open ports" to="/assets?kind=service" />
            <Metric label="Certs ≤ 30 days" value={certSoon ?? "–"} tone={certSoon ? "medium" : undefined} />
            <Metric
              label="vs. previous scan"
              value={
                diff.data?.baseScanId ? (
                  <span className="flex items-baseline gap-2">
                    <span className={diff.data.newFindings.length ? "text-sev-high" : undefined}>+{diff.data.newFindings.length}</span>
                    <span className="text-[15px] text-ok">−{diff.data.fixedFindings.length}</span>
                  </span>
                ) : (
                  "–"
                )
              }
              sub={diff.data?.baseScanId ? "new / no longer detected" : "needs two scans"}
            />
          </div>
          <div className="flex items-center gap-4 border-t border-line px-4 py-3">
            <SeverityBar counts={o.openBySeverity} height={6} className="flex-1" />
            <ul className="flex shrink-0 gap-3 text-xs" aria-label="Open findings by severity">
              {SEVERITIES.map((s) => (
                <li key={s} className="flex items-center gap-1.5 text-fg-3">
                  <span className="size-2 rounded-[1px]" style={{ background: SEV_HEX[s] }} aria-hidden />
                  {s} <span className="tnum font-mono text-fg-2">{o.openBySeverity[s]}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <div className="grid gap-4 xl:grid-cols-12">
          <Panel title="Hosts by exposure" meta="open findings" className="xl:col-span-7" flush actions={<Link to="/assets" className="text-xs text-fg-3 hover:text-fg">Inventory</Link>}>
            {intel.isLoading ? <Loading rows={5} /> : intel.data?.hostRisk.length ? <HostRisk rows={intel.data.hostRisk} /> : <Empty compact title="No open findings on any host" />}
          </Panel>
          <Panel title="Changes since previous scan" className="xl:col-span-5" flush actions={latest && <Link to={`/scans/${latest.scanId}`} className="text-xs text-fg-3 hover:text-fg">Scan</Link>}>
            {diff.isLoading ? <Loading rows={4} /> : diff.data && diff.data.baseScanId ? <Changes diff={diff.data} /> : <Empty compact title="First completed scan">Run the scope again to see what appeared or was fixed.</Empty>}
          </Panel>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <Panel title="Recurring issues" meta="grouped by check" className="xl:col-span-7" flush>
            {intel.data?.topChecks.length ? (
              <ul>
                {intel.data.topChecks.map((c) => (
                  <li key={c.checkId} className="border-b border-line/70 last:border-b-0">
                    <Link to={`/findings?q=${encodeURIComponent(c.title)}`} className="grid grid-cols-[84px_1fr_auto] items-center gap-3 px-4 py-2 hover:bg-surface-2">
                      <SeverityMeter severity={c.severity} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px]">{c.title}</span>
                        <Mono className="text-[11px] text-fg-3">{c.checkId}</Mono>
                      </span>
                      <span className="tnum text-right text-xs text-fg-3">
                        <span className="font-mono text-fg-2">{c.count}</span> on {c.hosts} host{c.hosts === 1 ? "" : "s"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty compact title={intel.isLoading ? "Loading…" : "No open findings"} />
            )}
          </Panel>
          <Panel title="Findings per scan" meta={`last ${o.trend.length}`} className="xl:col-span-5">
            <TrendChart trend={o.trend} />
          </Panel>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <Panel title="Certificates" meta="by expiry" className="xl:col-span-7" flush>
            {intel.data?.certificates.length ? (
              <ul>
                {intel.data.certificates.map((c) => {
                  const d = daysUntil(c.validTo);
                  return (
                    <li key={c.value} className="grid grid-cols-[1fr_140px_88px] items-center gap-3 border-b border-line/70 px-4 py-2 last:border-b-0">
                      <span className="min-w-0">
                        <Mono className="block truncate">{c.value}</Mono>
                        <span className="block truncate text-[11px] text-fg-3">{c.trusted === false ? "Untrusted chain · " : ""}{c.issuer}</span>
                      </span>
                      <div className="h-1 rounded-full bg-surface-3" aria-hidden>
                        <div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.min(100, (d / 90) * 100))}%`, background: d < 0 ? SEV_HEX.critical : d <= 14 ? SEV_HEX.high : d <= 30 ? SEV_HEX.medium : "#35d0b0" }} />
                      </div>
                      <span className={clsx("tnum text-right font-mono text-xs", d < 0 ? "text-sev-critical" : d <= 30 ? "text-sev-medium" : "text-fg-2")}>{d < 0 ? `expired ${-d}d` : `${d}d left`}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty compact title="No TLS certificates observed" >Enable TLS inspection when scanning.</Empty>
            )}
          </Panel>
          <Panel title="Activity" className="xl:col-span-5" flush actions={<Link to="/settings#audit" className="text-xs text-fg-3 hover:text-fg">Audit log</Link>}>
            {intel.data?.activity.length ? (
              <ol>
                {intel.data.activity.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex items-baseline justify-between gap-3 border-b border-line/70 px-4 py-1.5 last:border-b-0">
                    <span className="min-w-0 truncate text-[13px] text-fg-2">
                      {describeAction(a.action)}
                      {typeof a.details.status === "string" && <span className="text-fg-3"> → {a.details.status.replace("_", " ")}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-fg-3">
                      <Time iso={a.at} />
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty compact title="No activity yet" />
            )}
          </Panel>
        </div>
      </PageBody>
    </>
  );
}

function Metric({ label, value, sub, tone, to }: { label: string; value: React.ReactNode; sub?: string; tone?: Severity | undefined; to?: string }) {
  const body = (
    <div className={clsx("h-full px-4 py-3", to && "transition-colors hover:bg-surface-2")}>
      <div className="label flex items-center justify-between">
        {label}
        {to && <ArrowUpRight className="size-3 opacity-50" aria-hidden />}
      </div>
      <div className={clsx("tnum mt-1.5 text-[24px] leading-7 font-semibold tracking-[-0.02em]", tone && SEV_TEXT[tone])}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-fg-3">{sub}</div>}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function HostRisk({ rows }: { rows: Intel["hostRisk"] }) {
  const max = Math.max(...rows.flatMap((r) => SEVERITIES.map((s) => r.counts[s])), 1);
  return (
    <table className="w-full border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
          <th scope="col" className="border-b border-line px-4 py-1.5 text-left text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase">Host</th>
          {SEVERITIES.map((s) => (
            <th key={s} scope="col" className={clsx("w-14 border-b border-line py-1.5 text-center text-[11px] font-semibold tracking-[0.05em] uppercase", SEV_TEXT[s])}>
              {s === "critical" ? "crit" : s === "medium" ? "med" : s}
            </th>
          ))}
          <th scope="col" className="w-14 border-b border-line py-1.5 pr-4 text-right text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const total = SEVERITIES.reduce((a, s) => a + r.counts[s], 0);
          return (
            <tr key={r.host} className="hover:bg-surface-2">
              <td className="border-b border-line/70 px-4 py-1.5">
                <Link to={`/findings?q=${encodeURIComponent(r.host)}`} className="font-mono text-[12px] hover:text-signal">
                  {r.host}
                </Link>
              </td>
              {SEVERITIES.map((s) => (
                <td key={s} className="border-b border-line/70 p-[3px]">
                  <div
                    className="tnum flex h-6 items-center justify-center rounded-xs font-mono text-[11px]"
                    style={r.counts[s] ? { background: `color-mix(in srgb, ${SEV_HEX[s]} ${18 + (r.counts[s] / max) * 50}%, #111419)`, color: "#f3f4f6" } : { color: "#4b5563" }}
                  >
                    {r.counts[s] || "·"}
                  </div>
                </td>
              ))}
              <td className="tnum border-b border-line/70 py-1.5 pr-4 text-right font-mono text-[12px] text-fg-2">{total}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Changes({ diff }: { diff: ScanDiff }) {
  const blocks: { label: string; tone: string; items: { id: string; label: string; sub: string; to: string; sev?: Severity }[] }[] = [
    { label: "New findings", tone: "text-sev-high", items: diff.newFindings.map((f) => ({ id: f.id, label: f.title, sub: f.asset, to: `/findings?id=${f.id}&status=all`, sev: f.severity })) },
    { label: "No longer detected", tone: "text-ok", items: diff.fixedFindings.map((f) => ({ id: f.id, label: f.title, sub: f.asset, to: `/findings?id=${f.id}&status=all`, sev: f.severity })) },
    { label: "New assets", tone: "text-signal", items: diff.newAssets.map((a) => ({ id: a.id, label: a.value, sub: a.kind, to: `/assets?id=${a.id}` })) },
    { label: "Disappeared assets", tone: "text-fg-2", items: diff.disappearedAssets.map((a) => ({ id: a.id, label: a.value, sub: a.kind, to: `/assets?id=${a.id}` })) },
  ];
  const note = notComparedNote(diff.notCompared);
  return (
    <div>
      {note && <p className="border-b border-line/70 px-4 py-2 text-[11px] text-fg-3">{note}</p>}
      {blocks.map((b) => (
        <div key={b.label} className="border-b border-line/70 px-4 py-2 last:border-b-0">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="text-fg-3">{b.label}</span>
            <span className={clsx("tnum font-mono", b.items.length ? b.tone : "text-fg-3")}>{b.items.length}</span>
          </div>
          {b.items.slice(0, 4).map((i) => (
            <Link key={i.id} to={i.to} className="flex items-center gap-2 py-0.5 text-[13px] hover:text-signal">
              {i.sev && <SeverityMeter severity={i.sev} label={false} />}
              <span className="truncate">{i.label}</span>
              <Mono className="ml-auto shrink-0 text-[11px] text-fg-3">{i.sub}</Mono>
            </Link>
          ))}
          {b.items.length > 4 && <div className="text-[11px] text-fg-3">+{b.items.length - 4} more</div>}
        </div>
      ))}
    </div>
  );
}

function TrendChart({ trend }: { trend: Overview["trend"] }) {
  const sameDay = new Set(trend.map((t) => new Date(t.finishedAt).toDateString())).size === 1;
  const data = trend.map((t) => ({ label: fmtStamp(t.finishedAt, sameDay), ...emptySeverityCounts(), ...(t.bySeverity ?? {}) }));
  if (data.length < 2) return <Empty compact title="One scan so far">The trend appears after the next scan of any scope.</Empty>;
  return (
    <div className="h-[230px]" role="img" aria-label="Findings per scan, stacked by severity">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ left: -22, right: 4, top: 4 }} barCategoryGap="28%">
          <CartesianGrid stroke="#222830" vertical={false} />
          <XAxis dataKey="label" stroke="#8d95a1" fontSize={11} tickLine={false} axisLine={{ stroke: "#2d3440" }} />
          <YAxis stroke="#8d95a1" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
          {[...SEVERITIES].reverse().map((s) => (
            <Bar key={s} dataKey={s} stackId="sev" fill={SEV_HEX[s]} name={s} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Onboarding({ hasScope, running }: { hasScope: boolean; running: Overview["recentScans"][number] | undefined }) {
  const steps = [
    { done: hasScope, title: "Declare an authorized scope", body: "Root domains you own or are permitted to assess, plus a statement of who authorized it.", action: <Link to="/scopes?new=1"><Button variant={hasScope ? "secondary" : "primary"} size="sm">Create scope</Button></Link> },
    { done: false, title: running ? "Scan in progress" : "Run the first scan", body: running ? `${running.stage} · ${running.progress}%` : "Discovery, HTTP/TLS exposure checks and optional port scanning, all scope-enforced.", action: running ? <Link to={`/scans/${running.id}`}><Button size="sm">Watch progress</Button></Link> : hasScope ? <Link to="/scans?new=1"><Button variant="primary" size="sm">New scan</Button></Link> : null },
    { done: false, title: "Review and triage", body: "Findings are deduplicated across scans; your triage decisions persist when issues are re-detected.", action: null },
  ];
  return (
    <>
      <PageHeader title="Overview" context="No completed scans yet" />
      <PageBody>
        <ol className="max-w-2xl rounded-md border border-line bg-surface">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-4 border-b border-line px-5 py-4 last:border-b-0">
              <span className={clsx("flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs", s.done ? "border-signal bg-signal/10 text-signal" : "border-line-2 text-fg-3")}>
                {s.done ? <Check className="size-3.5" aria-label="Done" /> : i + 1}
              </span>
              <div className="flex-1">
                <div className="text-[13px] font-medium">{s.title}</div>
                <p className="mt-0.5 text-xs text-fg-3">{s.body}</p>
                {s.action && !s.done && <div className="mt-2">{s.action}</div>}
              </div>
            </li>
          ))}
        </ol>
      </PageBody>
    </>
  );
}
