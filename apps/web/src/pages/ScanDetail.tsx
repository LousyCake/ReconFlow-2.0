import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, Download } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  Button,
  ButtonLink,
  DefList,
  Dialog,
  Empty,
  ErrorBanner,
  Loading,
  Mono,
  PageBody,
  PageHeader,
  Panel,
  ScanStatusMark,
  SEV_HEX,
  SeverityBar,
  SeverityMeter,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { fmtDate, fmtDuration, notComparedNote } from "../lib/format";
import { isActive } from "../lib/hooks";
import { emptySeverityCounts, SEVERITIES, type Scan, type ScanDiff, type Severity } from "../lib/types";
import { ModuleStrip } from "./Scans";

const STAGES: { key: string; label: string; module?: "http" | "tls" | "ports" }[] = [
  { key: "discovery", label: "Discovery" },
  { key: "http", label: "HTTP", module: "http" },
  { key: "tls", label: "TLS", module: "tls" },
  { key: "ports", label: "Ports", module: "ports" },
];

function Pipeline({ scan }: { scan: Scan }) {
  const order = STAGES.map((s) => s.key);
  const current = scan.status === "completed" ? order.length : Math.max(0, order.indexOf(scan.stage));
  return (
    <ol className="grid grid-cols-4 gap-[3px]" aria-label="Scan stages">
      {STAGES.map((st, i) => {
        const skipped = st.module ? !scan.config.modules[st.module] : false;
        const done = i < current || scan.status === "completed";
        const now = i === current && scan.status === "running";
        return (
          <li key={st.key} aria-current={now ? "step" : undefined}>
            <div className={clsx("h-1 rounded-[1px]", skipped ? "bg-surface-3" : done ? "bg-signal/70" : now ? "animate-pulse bg-signal" : "bg-line-2")} />
            <div className={clsx("mt-1.5 flex items-center gap-1 text-[11px]", skipped ? "text-fg-3 line-through" : now ? "text-signal" : done ? "text-fg-2" : "text-fg-3")}>
              {done && !skipped && <Check className="size-3" aria-hidden />}
              {st.label}
              {skipped && <span className="sr-only">(skipped)</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ScanDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scan = useQuery({
    queryKey: ["scan", id],
    queryFn: () => api<Scan>(`/api/scans/${id}`),
    refetchInterval: (q) => (q.state.data && isActive(q.state.data) ? 1500 : false),
  });
  const s = scan.data;
  const diff = useQuery({ queryKey: ["scan-diff", id], queryFn: () => api<ScanDiff>(`/api/scans/${id}/diff`), enabled: s?.status === "completed" });

  const invalidate = () => {
    for (const k of ["scan", "scans", "overview", "intel", "facets"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const cancel = useMutation({ mutationFn: () => api(`/api/scans/${id}/cancel`, { method: "POST" }), onSuccess: () => (invalidate(), toast({ tone: "ok", text: "Cancellation requested" })) });
  const retry = useMutation({ mutationFn: () => api<Scan>(`/api/scans/${id}/retry`, { method: "POST" }), onSuccess: (n) => (invalidate(), toast({ tone: "ok", text: "Scan queued again" }), navigate(`/scans/${n.id}`)) });
  const del = useMutation({ mutationFn: () => api(`/api/scans/${id}`, { method: "DELETE" }), onSuccess: () => (invalidate(), toast({ tone: "ok", text: "Scan deleted" }), navigate("/scans")) });

  if (scan.isLoading) return <Loading />;
  if (scan.error || !s) return <PageBody><ErrorBanner error={scan.error ?? "Scan not found"} /></PageBody>;
  const st = s.stats;
  const active = isActive(s);
  const sev = { ...emptySeverityCounts(), ...(st.bySeverity ?? {}) } as Record<Severity, number>;

  return (
    <>
      <PageHeader
        title={s.scopeName ?? "Scan"}
        context={
          <span>
            <Link to="/scans" className="hover:text-fg">Scans</Link> / <Mono className="text-[11px]">{s.id}</Mono>
          </span>
        }
        actions={
          <>
            {active && (
              <Button variant="danger" onClick={() => cancel.mutate()} loading={cancel.isPending} disabled={s.cancelRequested}>
                {s.cancelRequested ? "Cancelling…" : "Cancel scan"}
              </Button>
            )}
            {!active && (
              <>
                {(["pdf", "json", "csv"] as const).map((f) => (
                  <ButtonLink key={f} href={`/api/reports/scans/${s.id}?format=${f}`} download icon={<Download className="size-3" aria-hidden />}>
                    {f.toUpperCase()}
                  </ButtonLink>
                ))}
                <Button onClick={() => retry.mutate()} loading={retry.isPending}>
                  Run again
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
              </>
            )}
          </>
        }
      />
      <PageBody className="space-y-4">
        <ErrorBanner error={cancel.error ?? retry.error ?? del.error} />

        <section className="rounded-md border border-line bg-surface px-4 py-3.5" aria-label="Scan status">
          <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-fg-3">
            <ScanStatusMark status={s.status} />
            {active && <span>{s.stage} · <Mono className="tnum text-fg-2">{s.progress}%</Mono></span>}
            <span>Started <span className="text-fg-2">{fmtDate(s.startedAt)}</span></span>
            {s.finishedAt && <span>Finished <span className="text-fg-2">{fmtDate(s.finishedAt)}</span></span>}
            <span>Duration <Mono className="tnum text-fg-2">{fmtDuration(s.startedAt, s.finishedAt)}</Mono></span>
            <ModuleStrip modules={s.config.modules} />
          </div>
          <Pipeline scan={s} />
          {s.error && <p className="mt-3 text-xs text-danger">Error: {s.error}</p>}
          {s.job && s.job.attempts > 1 && <p className="mt-2 text-xs text-warn">Attempt {s.job.attempts}{s.job.lastError ? `; previous attempt: ${s.job.lastError}` : ""}</p>}
        </section>

        {s.status === "completed" && (
          <section aria-label="Scan results" className="grid grid-cols-2 divide-line rounded-md border border-line bg-surface sm:grid-cols-4 xl:grid-cols-7 xl:divide-x max-xl:[&>*]:border-b max-xl:[&>*]:border-line">
            {(
              [
                ["Hosts", st.hosts],
                ["Live", st.liveHosts],
                ["HTTPS", st.httpsHosts],
                ["Open ports", st.openPorts],
                ["New assets", st.newAssets],
                ["New findings", st.newFindings],
                ["No longer seen", st.resolvedFindings],
              ] as [string, number | undefined][]
            ).map(([k, v]) => (
              <div key={k} className="px-4 py-3">
                <div className="label">{k}</div>
                <div className={clsx("tnum mt-1 text-[22px] leading-7 font-semibold", k === "New findings" && v ? "text-sev-high" : k === "No longer seen" && v ? "text-ok" : undefined)}>{v ?? 0}</div>
              </div>
            ))}
          </section>
        )}

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="space-y-4 xl:col-span-8">
            {s.status === "completed" && (
              <Panel title="Findings in this scan" meta={`${st.findings ?? 0} total`}>
                <SeverityBar counts={sev} height={6} />
                <div className="mt-3 grid grid-cols-5 gap-2">
                  {SEVERITIES.map((v) => (
                    <Link key={v} to={`/findings?severity=${v}&scopeId=${s.scopeId}&status=all`} className="rounded-sm border border-line px-3 py-2 hover:border-line-2" style={{ boxShadow: `inset 0 2px 0 ${sev[v] ? SEV_HEX[v] : "transparent"}` }}>
                      <SeverityMeter severity={v} />
                      <div className="tnum mt-1 font-mono text-lg">{sev[v]}</div>
                    </Link>
                  ))}
                </div>
              </Panel>
            )}
            {s.status === "completed" && (
              <Panel title="Changes since previous scan" flush>
                {diff.isLoading ? (
                  <Loading rows={4} />
                ) : diff.data && !diff.data.baseScanId ? (
                  <Empty compact title="First completed scan of this scope">Later scans list what appeared and what was fixed here.</Empty>
                ) : diff.data ? (
                  <>
                  {notComparedNote(diff.data.notCompared) && <p className="border-b border-line/70 px-4 py-2 text-[11px] text-fg-3">{notComparedNote(diff.data.notCompared)}</p>}
                  <div className="grid md:grid-cols-2 md:divide-x md:divide-line">
                    <DiffList title="New findings" tone="text-sev-high" items={diff.data.newFindings.map((f) => ({ key: f.id, to: `/findings?id=${f.id}&status=all`, sev: f.severity, label: f.title, sub: f.asset }))} />
                    <DiffList title="No longer detected" tone="text-ok" items={diff.data.fixedFindings.map((f) => ({ key: f.id, to: `/findings?id=${f.id}&status=all`, sev: f.severity, label: f.title, sub: f.asset }))} />
                    <DiffList title="New assets" tone="text-signal" items={diff.data.newAssets.map((a) => ({ key: a.id, to: `/assets?id=${a.id}`, label: a.value, sub: a.kind }))} />
                    <DiffList title="Disappeared assets" tone="text-fg-2" items={diff.data.disappearedAssets.map((a) => ({ key: a.id, to: `/assets?id=${a.id}`, label: a.value, sub: a.kind }))} />
                  </div>
                  </>
                ) : (
                  <div className="p-4"><ErrorBanner error={diff.error} /></div>
                )}
              </Panel>
            )}
            {!active && s.status !== "completed" && <Panel title="Outcome"><p className="text-[13px] text-fg-2">This scan {s.status === "cancelled" ? "was cancelled before completing" : "did not complete"}. Assets and findings recorded before it stopped are kept. Use “Run again” to start a fresh scan with the same configuration.</p></Panel>}
            {active && <Panel title="Live"><p className="text-[13px] text-fg-2">Results are written as each stage finishes. Assets and findings pages update while the scan runs.</p></Panel>}
          </div>

          <div className="space-y-4 xl:col-span-4">
            <Panel title="Configuration">
              <DefList
                items={[
                  ["Scope", <Link key="s" to="/scopes" className="hover:text-signal">{s.scopeName}</Link>],
                  ["Roots", <Mono key="r" className="text-[11px]">{(s.scopeDomains ?? []).join(", ") || "–"}</Mono>],
                  ["Ports", s.config.modules.ports ? <Mono key="p" className="text-[11px]">{s.config.ports.join(", ")}</Mono> : "port scan off"],
                  ["Concurrency", String(s.config.concurrency)],
                  ["Timeout", `${s.config.timeoutMs / 1000}s`],
                  ["Created", fmtDate(s.createdAt)],
                  ...(s.retryOf ? ([["Re-run of", <Link key="re" to={`/scans/${s.retryOf}`} className="font-mono text-[11px] hover:text-signal">{s.retryOf.slice(0, 8)}</Link>]] as [string, React.ReactNode][]) : []),
                ]}
              />
            </Panel>
            {s.status === "completed" && (
              <Panel title="Notes">
                <ul className="space-y-2 text-xs leading-relaxed text-fg-2">
                  {(st.skippedPrivate ?? 0) > 0 && <li>{st.skippedPrivate} host(s) resolve to non-public addresses and were not probed.</li>}
                  {st.wildcardZones?.length ? <li>Wildcard DNS on <Mono className="text-[11px]">{st.wildcardZones.join(", ")}</Mono>. Guessed names matching the wildcard were discarded.</li> : null}
                  {st.sourceErrors?.map((e) => (
                    <li key={e.source} className="border-l-2 border-warn pl-2 text-warn">
                      {e.source}: {e.error}
                    </li>
                  ))}
                  {st.truncated && <li className="text-warn">Host limit reached; some candidates were not resolved.</li>}
                  {!st.skippedPrivate && !st.wildcardZones?.length && !st.sourceErrors?.length && !st.truncated && <li className="text-fg-3">No anomalies recorded.</li>}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      </PageBody>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this scan?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep scan
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
              Delete scan
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-fg-2">The scan record and its history links are removed. Assets and findings stay in the inventory.</p>
      </Dialog>
    </>
  );
}

function DiffList({ title, tone, items }: { title: string; tone: string; items: { key: string; to: string; label: string; sub: string; sev?: Severity }[] }) {
  return (
    <div className="border-b border-line/70 px-4 py-3">
      <h3 className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-fg-3">{title}</span>
        <span className={clsx("tnum font-mono", items.length ? tone : "text-fg-3")}>{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-fg-3">None</p>
      ) : (
        <ul className="space-y-0.5">
          {items.slice(0, 10).map((i) => (
            <li key={i.key}>
              <Link to={i.to} className="flex items-center gap-2 py-0.5 text-[13px] hover:text-signal">
                {i.sev && <SeverityMeter severity={i.sev} label={false} />}
                <span className="truncate">{i.label}</span>
                <Mono className="ml-auto shrink-0 text-[11px] text-fg-3">{i.sub}</Mono>
              </Link>
            </li>
          ))}
          {items.length > 10 && <li className="text-[11px] text-fg-3">+{items.length - 10} more</li>}
        </ul>
      )}
    </div>
  );
}
