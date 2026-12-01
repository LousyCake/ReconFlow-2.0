import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  Button,
  Dialog,
  Empty,
  ErrorBanner,
  Field,
  Input,
  Loading,
  Mono,
  OptionRow,
  PageHeader,
  ProgressBar,
  ScanStatusMark,
  Segmented,
  Select,
  Table,
  Td,
  Textarea,
  Th,
  Time,
  Tr,
  useToast,
} from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDuration } from "../lib/format";
import { isActive, useScopes, useSettings, useStartScan } from "../lib/hooks";
import type { Modules, Scan } from "../lib/types";

const DEFAULT_PORTS = "21, 22, 23, 25, 53, 80, 110, 143, 443, 445, 465, 587, 993, 995, 1433, 1521, 2375, 3306, 3389, 5432, 5900, 6379, 8080, 8443, 9200, 11211, 27017";
export const MODULE_SHORT: [keyof Modules, string][] = [
  ["passive", "CT"],
  ["bruteforce", "DNS"],
  ["http", "HTTP"],
  ["tls", "TLS"],
  ["ports", "TCP"],
];

export function ModuleStrip({ modules }: { modules: Modules }) {
  return (
    <span role="img" className="inline-flex gap-[3px]" aria-label={`Modules: ${MODULE_SHORT.filter(([k]) => modules[k]).map(([, l]) => l).join(", ")}`}>
      {MODULE_SHORT.map(([k, l]) => (
        <span key={k} aria-hidden title={`${l} ${modules[k] ? "enabled" : "disabled"}`} className={clsx("rounded-xs px-1 font-mono text-[10px] leading-4", modules[k] ? "bg-surface-3 text-fg-2" : "text-fg-3 line-through decoration-fg-3/60")}>
          {l}
        </span>
      ))}
    </span>
  );
}

export function ScansPage() {
  const [params, setParams] = useSearchParams();
  const scopeId = params.get("scopeId") ?? "";
  const filter = params.get("status") ?? "all";
  const [open, setOpen] = useState(params.get("new") === "1");
  const navigate = useNavigate();
  const scopes = useScopes();
  const list = useQuery({
    queryKey: ["scans", { scopeId }],
    queryFn: () => api<Scan[]>(`/api/scans${qs({ scopeId, limit: 200 })}`),
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 2000 : false),
  });
  const counts = useMemo(() => {
    const c = { all: 0, active: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const s of list.data ?? []) {
      c.all++;
      if (isActive(s)) c.active++;
      else if (s.status in c) c[s.status as "completed" | "failed" | "cancelled"]++;
    }
    return c;
  }, [list.data]);
  const rows = (list.data ?? []).filter((s) => filter === "all" || (filter === "active" ? isActive(s) : s.status === filter));
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    v ? next.set(k, v) : next.delete(k);
    setParams(next, { replace: true });
  };
  const closeModal = () => {
    setOpen(false);
    if (params.get("new") || params.get("scope")) {
      params.delete("new");
      params.delete("scope");
      setParams(params, { replace: true });
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Scans"
        context="One active scan per scope · interrupted scans resume automatically after a restart"
        actions={
          <Button variant="primary" onClick={() => setOpen(true)} disabled={!scopes.data?.length}>
            New scan
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Scan status"
            value={filter}
            onChange={(v) => set("status", v === "all" ? null : v)}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "active", label: "Active", count: counts.active },
              { value: "completed", label: "Completed", count: counts.completed },
              { value: "failed", label: "Failed", count: counts.failed },
              { value: "cancelled", label: "Cancelled", count: counts.cancelled },
            ]}
          />
          <Select aria-label="Scope" value={scopeId} onChange={(e) => set("scopeId", e.target.value || null)} className="w-auto min-w-36">
            <option value="">All scopes</option>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isLoading ? (
          <Loading />
        ) : list.error ? (
          <div className="p-4">
            <ErrorBanner error={list.error} />
          </div>
        ) : rows.length === 0 ? (
          <Empty
            title={list.data!.length ? "No scans match this filter" : "No scans yet"}
            action={scopes.data?.length ? <Button variant="primary" size="sm" onClick={() => setOpen(true)}>New scan</Button> : <Link to="/scopes?new=1"><Button variant="primary" size="sm">Create a scope first</Button></Link>}
          >
            {!list.data!.length && "A scan discovers assets in a scope and checks them for exposures."}
          </Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Scope</Th>
                <Th className="w-[240px]">Status</Th>
                <Th>Modules</Th>
                <Th align="right">Hosts</Th>
                <Th align="right">Findings</Th>
                <Th align="right">Change</Th>
                <Th align="right">Duration</Th>
                <Th align="right">Started</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <Tr key={s.id} onClick={() => navigate(`/scans/${s.id}`)}>
                  <Td>
                    <Link to={`/scans/${s.id}`} className="font-medium hover:text-signal" onClick={(e) => e.stopPropagation()}>
                      {s.scopeName}
                    </Link>
                    <Mono className="block text-[11px] text-fg-3">{s.id.slice(0, 8)}</Mono>
                  </Td>
                  <Td>
                    {isActive(s) ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <ScanStatusMark status={s.status} />
                          <span className="truncate text-fg-3">
                            {s.stage} <Mono className="tnum text-fg-2">{s.progress}%</Mono>
                          </span>
                        </div>
                        <ProgressBar value={s.progress} active={s.status === "running"} label={`Progress of scan ${s.id.slice(0, 8)}`} />
                      </div>
                    ) : (
                      <div>
                        <ScanStatusMark status={s.status} />
                        {s.error && <div className="truncate text-[11px] text-danger" title={s.error}>{s.error}</div>}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <ModuleStrip modules={s.config.modules} />
                  </Td>
                  <Td align="right" className="tnum font-mono text-[12px]">
                    {s.stats.hosts ?? "–"}
                    {s.stats.liveHosts !== undefined && <span className="text-fg-3"> / {s.stats.liveHosts} live</span>}
                  </Td>
                  <Td align="right" className="tnum font-mono text-[12px]">{s.stats.findings ?? "–"}</Td>
                  <Td align="right" className="tnum font-mono text-[12px]">
                    {s.status === "completed" ? (
                      <>
                        <span className={s.stats.newFindings ? "text-sev-high" : "text-fg-3"}>+{s.stats.newFindings ?? 0}</span>{" "}
                        <span className={s.stats.resolvedFindings ? "text-ok" : "text-fg-3"}>−{s.stats.resolvedFindings ?? 0}</span>
                      </>
                    ) : (
                      <span className="text-fg-3">–</span>
                    )}
                  </Td>
                  <Td align="right" className="tnum font-mono text-[12px] text-fg-2">{fmtDuration(s.startedAt, s.finishedAt)}</Td>
                  <Td align="right" className="text-xs text-fg-3">
                    <Time iso={s.startedAt ?? s.createdAt} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
      {open && <NewScanDialog onClose={closeModal} initialScopeId={scopeId || params.get("scope") || undefined} />}
    </div>
  );
}

const MODULES: { key: keyof Modules; label: string; description: string; traffic: string }[] = [
  { key: "passive", label: "Certificate Transparency", description: "Subdomains from public CT logs via crt.sh.", traffic: "1 HTTPS request to crt.sh per root domain. Nothing is sent to your targets." },
  { key: "bruteforce", label: "DNS wordlist", description: "Resolve ~70 common hostnames with wildcard detection.", traffic: "DNS queries to your resolvers only." },
  { key: "http", label: "HTTP exposure checks", description: "Headers, cookies, redirects, error pages, validated sensitive files.", traffic: "Per live host: /, 2 random paths and 9 well-known paths over HTTP and HTTPS." },
  { key: "tls", label: "TLS inspection", description: "Expiry, trust, hostname match, key size, TLS 1.0/1.1.", traffic: "Up to 3 TLS handshakes per HTTPS host." },
  { key: "ports", label: "TCP port scan", description: "Connect scan of the ports below; passive banners only.", traffic: "One TCP connection per port per live host. No payloads." },
];

export function NewScanDialog({ onClose, initialScopeId }: { onClose: () => void; initialScopeId?: string | undefined }) {
  const scopes = useScopes();
  const settings = useSettings();
  const start = useStartScan();
  const navigate = useNavigate();
  const toast = useToast();
  const [scopeId, setScopeId] = useState(initialScopeId ?? "");
  const [modules, setModules] = useState<Modules>({ passive: true, bruteforce: true, http: true, tls: true, ports: false });
  const [ports, setPorts] = useState(DEFAULT_PORTS);
  const [concurrency, setConcurrency] = useState(5);
  const [timeoutSec, setTimeoutSec] = useState(10);
  const [portError, setPortError] = useState<string>();

  useEffect(() => {
    if (!scopeId && scopes.data?.[0]) setScopeId(scopes.data[0].id);
  }, [scopes.data, scopeId]);
  useEffect(() => {
    if (settings.data) {
      setModules(settings.data.defaultModules);
      setConcurrency(settings.data.defaultConcurrency);
      setTimeoutSec(Math.round(settings.data.defaultTimeoutMs / 1000));
    }
  }, [settings.data]);

  const parsePorts = (): number[] | null => {
    const list = [...new Set(ports.split(/[\s,]+/).filter(Boolean).map(Number))];
    if (!list.length || list.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) return setPortError("Enter port numbers between 1 and 65535"), null;
    if (list.length > 100) return setPortError("At most 100 ports"), null;
    setPortError(undefined);
    return list;
  };
  const portCount = new Set(ports.split(/[\s,]+/).filter(Boolean)).size;

  const submit = () => {
    const p = modules.ports ? parsePorts() : undefined;
    if (p === null) return;
    start.mutate(
      { scopeId, config: { modules, concurrency, timeoutMs: timeoutSec * 1000, ...(p ? { ports: p } : {}) } },
      {
        onSuccess: (scan) => {
          toast({ tone: "ok", text: "Scan queued" });
          navigate(`/scans/${scan.id}`);
        },
      },
    );
  };
  const selected = scopes.data?.find((s) => s.id === scopeId);
  const enabled = MODULES.filter((m) => modules[m.key]);

  return (
    <Dialog
      open
      onClose={onClose}
      title="New scan"
      description="Every request is checked against the scope before it is sent."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={start.isPending} disabled={!scopeId || enabled.length === 0}>
            Start scan
          </Button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[1fr_300px]">
        <div className="space-y-4">
          <ErrorBanner error={start.error} />
          <Field label="Scope">
            <Select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              {scopes.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-fg-2">Modules</legend>
            <div className="divide-y divide-line/60 rounded-sm border border-line">
              {MODULES.map((m) => (
                <OptionRow key={m.key} label={m.label} description={m.description} checked={modules[m.key]} onChange={(v) => setModules({ ...modules, [m.key]: v })} meta={m.key === "ports" && modules.ports ? `${portCount} ports` : undefined} />
              ))}
            </div>
          </fieldset>
          {modules.ports && (
            <Field label="Ports" hint="Comma or space separated · maximum 100" error={portError}>
              <Textarea rows={2} value={ports} onChange={(e) => setPorts(e.target.value)} className="font-mono text-xs" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Concurrency" hint="Hosts in parallel (1–20)">
              <Input type="number" min={1} max={20} value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} />
            </Field>
            <Field label="Request timeout (s)" hint="1–60">
              <Input type="number" min={1} max={60} value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value))} />
            </Field>
          </div>
        </div>

        <section aria-label="Scan plan" className="space-y-4 rounded-sm border border-line bg-surface-2 p-4 text-xs">
          <div>
            <div className="label mb-1.5">Targets</div>
            {selected ? (
              <>
                <ul className="space-y-0.5">
                  {selected.rootDomains.map((d) => (
                    <li key={d}>
                      <Mono className="text-fg">{d}</Mono> <span className="text-fg-3">+ subdomains</span>
                    </li>
                  ))}
                </ul>
                {selected.excludedHosts.length > 0 && <p className="mt-1 text-fg-3">Excluding {selected.excludedHosts.length} host(s)</p>}
                {selected.allowedCidrs.length > 0 && (
                  <div className="mt-2 flex gap-1.5 text-warn">
                    <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden />
                    <div>
                      Private ranges allowlisted
                      <Mono className="block text-[11px]">{selected.allowedCidrs.join(", ")}</Mono>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-fg-3">Select a scope</p>
            )}
          </div>
          <div>
            <div className="label mb-1.5">What will be sent</div>
            {enabled.length ? (
              <ul className="space-y-1.5 text-fg-2">
                {enabled.map((m) => (
                  <li key={m.key} className="border-l border-line-2 pl-2">
                    <span className="text-fg">{m.label}:</span> {m.traffic}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-danger">Enable at least one module.</p>
            )}
          </div>
          {selected && (
            <div>
              <div className="label mb-1">Authorization on record</div>
              <p className="leading-relaxed text-fg-2">{selected.authorizationNote}</p>
            </div>
          )}
        </section>
      </div>
    </Dialog>
  );
}
