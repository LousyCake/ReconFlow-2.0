import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, Card, Empty, ErrorBanner, PageHeader, ProgressBar, ScanStatusBadge, SEV_HEX, SeverityBadge, Spinner, Td, Th } from "../components/ui";
import { api } from "../lib/api";
import { fmtRelative, fmtShortDate } from "../lib/format";
import { isActive } from "../lib/hooks";
import { SEVERITIES, type Overview } from "../lib/types";

const tooltipStyle = { background: "#161a20", border: "1px solid #2f3742", borderRadius: 6, fontSize: 12, color: "#e5e8ec" };

function Stat({ label, value, sub, to }: { label: string; value: React.ReactNode; sub?: React.ReactNode; to?: string }) {
  const body = (
    <div className="h-full rounded-lg border border-line bg-panel p-4 transition-colors hover:border-line-strong">
      <p className="text-xs font-medium tracking-wide text-fg-muted uppercase">{label}</p>
      <p className="tabular mt-2 text-2xl font-semibold">{value}</p>
      {sub && <p className="mt-1 text-xs text-fg-muted">{sub}</p>}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export function OverviewPage() {
  const q = useQuery({
    queryKey: ["overview"],
    queryFn: () => api<Overview>("/api/overview"),
    refetchInterval: (query) => (query.state.data?.recentScans.some(isActive) ? 2000 : false),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBanner error={q.error} />;
  const o = q.data!;

  if (o.scopes.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
        <Card>
          <Empty title="Define your first authorized scope">
            <p>ReconFlow only scans domains you declare in a scope, together with a statement of who authorized the assessment.</p>
            <Link to="/scopes?new=1">
              <Button variant="primary" className="mt-4">
                Create scope
              </Button>
            </Link>
          </Empty>
        </Card>
      </>
    );
  }

  const openTotal = SEVERITIES.reduce((s, k) => s + o.openBySeverity[k], 0);
  const latest = o.trend[o.trend.length - 1];
  const sevData = SEVERITIES.map((s) => ({ severity: s, count: o.openBySeverity[s] }));
  const trend = o.trend.map((t) => ({ date: fmtShortDate(t.finishedAt), findings: t.findings ?? 0, score: t.exposureScore ?? 0 }));
  const lastScan = o.recentScans[0];

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={`${o.scopes.length} scope${o.scopes.length === 1 ? "" : "s"} · ${o.scopes.flatMap((s) => s.rootDomains).slice(0, 4).join(", ")}`}
        actions={
          <Link to="/scans?new=1">
            <Button variant="primary">New scan</Button>
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Open findings"
          value={openTotal}
          to="/findings"
          sub={
            <>
              <span className="text-sev-critical">{o.openBySeverity.critical} critical</span> · <span className="text-sev-high">{o.openBySeverity.high} high</span>
            </>
          }
        />
        <Stat label="Assets" value={o.assets.total} to="/assets" sub={`${o.assets.byStatus.verified ?? 0} verified responding`} />
        <Stat label="Exposure score" value={latest?.exposureScore ?? "n/a"} sub="Latest completed scan (0–100, see docs)" />
        <Stat label="Last scan" value={lastScan ? fmtRelative(lastScan.createdAt) : "never"} to={lastScan ? `/scans/${lastScan.id}` : "/scans"} sub={lastScan ? lastScan.scopeName : undefined} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card title="Open findings by severity" className="lg:col-span-2">
          {openTotal === 0 ? (
            <Empty title="No open findings" />
          ) : (
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={sevData} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <XAxis type="number" allowDecimals={false} stroke="#6b7380" fontSize={11} />
                  <YAxis type="category" dataKey="severity" stroke="#6b7380" fontSize={11} width={64} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "#1c2128" }} />
                  <Bar dataKey="count" radius={[0, 3, 3, 0]}>
                    {sevData.map((d) => (
                      <Cell key={d.severity} fill={SEV_HEX[d.severity]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="Findings per scan" className="lg:col-span-3">
          {trend.length < 2 ? (
            <Empty title="Not enough history yet">Run at least two scans to see a trend.</Empty>
          ) : (
            <div className="h-56">
              <ResponsiveContainer>
                <LineChart data={trend} margin={{ left: -16, right: 8 }}>
                  <CartesianGrid stroke="#232932" vertical={false} />
                  <XAxis dataKey="date" stroke="#6b7380" fontSize={11} />
                  <YAxis stroke="#6b7380" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="findings" stroke="#3b82f6" strokeWidth={2} dot={false} name="Findings" />
                  <Line type="monotone" dataKey="score" stroke="#22d3ee" strokeWidth={2} dot={false} name="Exposure score" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Priority findings" padded={false} actions={<Link to="/findings" className="text-xs text-accent hover:underline">View all</Link>}>
          {o.topFindings.length === 0 ? (
            <Empty title="No open critical, high or medium findings" />
          ) : (
            <ul className="divide-y divide-line/60">
              {o.topFindings.map((f) => (
                <li key={f.id}>
                  <Link to={`/findings?id=${f.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised/50">
                    <SeverityBadge severity={f.severity} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{f.title}</span>
                      <span className="block truncate font-mono text-xs text-fg-muted">{f.asset}</span>
                    </span>
                    <ArrowRight className="size-3.5 text-fg-dim" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent scans" padded={false} actions={<Link to="/scans" className="text-xs text-accent hover:underline">All scans</Link>}>
          {o.recentScans.length === 0 ? (
            <Empty title="No scans yet" />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Scope</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Findings</Th>
                  <Th className="text-right">Started</Th>
                </tr>
              </thead>
              <tbody>
                {o.recentScans.map((s) => (
                  <tr key={s.id} className="hover:bg-raised/50">
                    <Td>
                      <Link to={`/scans/${s.id}`} className="hover:underline">
                        {s.scopeName}
                      </Link>
                    </Td>
                    <Td>{isActive(s) ? <div className="w-28"><ProgressBar value={s.progress} active /></div> : <ScanStatusBadge status={s.status} />}</Td>
                    <Td className="tabular text-right">{s.stats.findings ?? "-"}</Td>
                    <Td className="text-right text-fg-muted">{fmtRelative(s.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
