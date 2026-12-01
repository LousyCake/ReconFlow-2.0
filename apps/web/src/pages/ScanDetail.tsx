import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Badge, Button, Card, Empty, ErrorBanner, KV, Modal, PageHeader, ProgressBar, ScanStatusBadge, SeverityBadge, Spinner } from "../components/ui";
import { api } from "../lib/api";
import { fmtDate, fmtDuration } from "../lib/format";
import { isActive } from "../lib/hooks";
import { SEVERITIES, type Scan, type ScanDiff } from "../lib/types";

export function ScanDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scan = useQuery({
    queryKey: ["scan", id],
    queryFn: () => api<Scan>(`/api/scans/${id}`),
    refetchInterval: (q) => (q.state.data && isActive(q.state.data) ? 1500 : false),
  });
  const s = scan.data;
  const diff = useQuery({ queryKey: ["scan-diff", id], queryFn: () => api<ScanDiff>(`/api/scans/${id}/diff`), enabled: s?.status === "completed" });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["scan", id] });
    void qc.invalidateQueries({ queryKey: ["scans"] });
    void qc.invalidateQueries({ queryKey: ["overview"] });
  };
  const cancel = useMutation({ mutationFn: () => api(`/api/scans/${id}/cancel`, { method: "POST" }), onSuccess: invalidate });
  const retry = useMutation({ mutationFn: () => api<Scan>(`/api/scans/${id}/retry`, { method: "POST" }), onSuccess: (n) => (invalidate(), navigate(`/scans/${n.id}`)) });
  const del = useMutation({ mutationFn: () => api(`/api/scans/${id}`, { method: "DELETE" }), onSuccess: () => (invalidate(), navigate("/scans")) });

  if (scan.isLoading) return <Spinner />;
  if (scan.error || !s) return <ErrorBanner error={scan.error ?? "Scan not found"} />;
  const st = s.stats;
  const active = isActive(s);

  return (
    <>
      <PageHeader
        title={`Scan · ${s.scopeName ?? "scope"}`}
        subtitle={<span className="font-mono text-xs">{s.id}</span>}
        actions={
          <>
            {active && (
              <Button variant="danger" onClick={() => cancel.mutate()} loading={cancel.isPending} disabled={s.cancelRequested}>
                {s.cancelRequested ? "Cancelling…" : "Cancel scan"}
              </Button>
            )}
            {!active && (
              <Button onClick={() => retry.mutate()} loading={retry.isPending}>
                Run again
              </Button>
            )}
            {!active && (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </>
        }
      />
      <ErrorBanner error={cancel.error ?? retry.error ?? del.error} />

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-4">
          <ScanStatusBadge status={s.status} />
          <div className="min-w-[240px] flex-1">
            <div className="mb-1 flex justify-between text-xs text-fg-muted">
              <span>{s.stage}</span>
              <span className="tabular">{s.progress}%</span>
            </div>
            <ProgressBar value={s.progress} active={s.status === "running"} />
          </div>
          <div className="text-xs text-fg-muted">
            Duration <span className="tabular text-fg">{fmtDuration(s.startedAt, s.finishedAt)}</span>
          </div>
        </div>
        {s.error && <p className="mt-3 text-sm text-danger">Error: {s.error}</p>}
        {s.job && s.job.attempts > 1 && <p className="mt-2 text-xs text-warn">Attempt {s.job.attempts}{s.job.lastError ? `: previous attempt failed (${s.job.lastError})` : ""}</p>}
      </Card>

      {s.status === "completed" && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          {[
            ["Hosts", st.hosts],
            ["Live", st.liveHosts],
            ["HTTPS", st.httpsHosts],
            ["Open ports", st.openPorts],
            ["New assets", st.newAssets],
            ["New findings", st.newFindings],
            ["Auto-resolved", st.resolvedFindings],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line bg-panel p-3">
              <p className="text-[11px] tracking-wide text-fg-muted uppercase">{k}</p>
              <p className="tabular mt-1 text-xl font-semibold">{v ?? 0}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {s.status === "completed" && (
            <Card title="Changes since previous scan" padded={false}>
              {diff.isLoading ? (
                <Spinner />
              ) : diff.data && !diff.data.baseScanId ? (
                <Empty title="First completed scan of this scope">Future scans will show new and fixed findings here.</Empty>
              ) : diff.data ? (
                <div className="grid gap-px bg-line md:grid-cols-2">
                  <DiffList title={`New findings (${diff.data.newFindings.length})`} items={diff.data.newFindings.map((f) => ({ key: f.id, to: `/findings?id=${f.id}&status=all`, sev: f.severity, label: f.title, sub: f.asset }))} />
                  <DiffList title={`No longer detected (${diff.data.fixedFindings.length})`} items={diff.data.fixedFindings.map((f) => ({ key: f.id, to: `/findings?id=${f.id}&status=all`, sev: f.severity, label: f.title, sub: f.asset }))} />
                  <DiffList title={`New assets (${diff.data.newAssets.length})`} items={diff.data.newAssets.map((a) => ({ key: a.id, to: `/assets?id=${a.id}`, label: a.value, sub: a.kind }))} />
                  <DiffList title={`Disappeared assets (${diff.data.disappearedAssets.length})`} items={diff.data.disappearedAssets.map((a) => ({ key: a.id, to: `/assets?id=${a.id}`, label: a.value, sub: a.kind }))} />
                </div>
              ) : (
                <ErrorBanner error={diff.error} />
              )}
            </Card>
          )}
          {s.status === "completed" && st.bySeverity && (
            <Card title="Findings in this scan">
              <div className="flex flex-wrap gap-3">
                {SEVERITIES.map((sev) => (
                  <Link key={sev} to={`/findings?severity=${sev}&scopeId=${s.scopeId}&status=all`} className="flex items-center gap-2 rounded-md border border-line px-3 py-2 hover:border-line-strong">
                    <SeverityBadge severity={sev} />
                    <span className="tabular text-lg font-semibold">{st.bySeverity![sev]}</span>
                  </Link>
                ))}
              </div>
              <p className="mt-3 text-xs text-fg-muted">
                Exposure score: <span className="tabular font-semibold text-fg">{st.exposureScore ?? 0}</span> / 100
              </p>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Configuration">
            <dl>
              <KV k="Created">{fmtDate(s.createdAt)}</KV>
              <KV k="Started">{fmtDate(s.startedAt)}</KV>
              <KV k="Finished">{fmtDate(s.finishedAt)}</KV>
              <KV k="Modules">
                <div className="flex flex-wrap gap-1">
                  {Object.entries(s.config.modules).map(([k, v]) => (
                    <Badge key={k} tone={v ? "accent" : "neutral"}>
                      {k}
                    </Badge>
                  ))}
                </div>
              </KV>
              {s.config.modules.ports && <KV k="Ports">{s.config.ports.length} ports</KV>}
              <KV k="Concurrency">{s.config.concurrency}</KV>
              <KV k="Timeout">{s.config.timeoutMs / 1000}s</KV>
              {s.retryOf && (
                <KV k="Re-run of">
                  <Link to={`/scans/${s.retryOf}`} className="font-mono text-xs text-accent hover:underline">
                    {s.retryOf.slice(0, 8)}
                  </Link>
                </KV>
              )}
            </dl>
          </Card>
          {s.status === "completed" && (
            <Card title="Notes">
              <ul className="space-y-1.5 text-xs text-fg-muted">
                {(st.skippedPrivate ?? 0) > 0 && <li>{st.skippedPrivate} host(s) resolve to non-public addresses and were not probed.</li>}
                {st.wildcardZones?.length ? <li>Wildcard DNS: {st.wildcardZones.join(", ")}. Guessed names matching the wildcard were discarded.</li> : null}
                {st.sourceErrors?.map((e) => (
                  <li key={e.source} className="text-warn">
                    {e.source} unavailable: {e.error}
                  </li>
                ))}
                {st.truncated && <li className="text-warn">Host limit reached; some candidates were not resolved.</li>}
                {!st.skippedPrivate && !st.wildcardZones?.length && !st.sourceErrors?.length && !st.truncated && <li>No anomalies.</li>}
              </ul>
            </Card>
          )}
          {!active && (
            <Card title="Export report">
              <div className="flex flex-wrap gap-2">
                {(["pdf", "json", "csv"] as const).map((f) => (
                  <a key={f} href={`/api/reports/scans/${s.id}?format=${f}`} download className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-3 text-sm hover:border-fg-dim">
                    <Download className="size-3.5" /> {f.toUpperCase()}
                  </a>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete scan?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
              Delete scan
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">The scan record and its history links are removed. Assets and findings remain in the inventory.</p>
      </Modal>
    </>
  );
}

function DiffList({ title, items }: { title: string; items: { key: string; to: string; label: string; sub: string; sev?: (typeof SEVERITIES)[number] }[] }) {
  return (
    <div className="bg-panel p-4">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-fg-muted uppercase">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-fg-dim">None</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 12).map((i) => (
            <li key={i.key}>
              <Link to={i.to} className="flex items-center gap-2 text-sm hover:underline">
                {i.sev && <SeverityBadge severity={i.sev} />}
                <span className="truncate">{i.label}</span>
                <span className="ml-auto shrink-0 font-mono text-[11px] text-fg-dim">{i.sub}</span>
              </Link>
            </li>
          ))}
          {items.length > 12 && <li className="text-xs text-fg-dim">+{items.length - 12} more</li>}
        </ul>
      )}
    </div>
  );
}
