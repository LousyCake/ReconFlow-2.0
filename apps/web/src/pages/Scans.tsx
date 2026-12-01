import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button, Card, Empty, ErrorBanner, Field, Input, Modal, PageHeader, ProgressBar, ScanStatusBadge, Select, Spinner, Td, Th, Textarea, Toggle } from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDuration, fmtRelative } from "../lib/format";
import { isActive, useScopes, useSettings, useStartScan } from "../lib/hooks";
import type { Modules, Scan } from "../lib/types";

const DEFAULT_PORTS = "21, 22, 23, 25, 53, 80, 110, 143, 443, 445, 465, 587, 993, 995, 1433, 1521, 2375, 3306, 3389, 5432, 5900, 6379, 8080, 8443, 9200, 11211, 27017";

export function ScansPage() {
  const [params, setParams] = useSearchParams();
  const scopeId = params.get("scopeId") ?? "";
  const [open, setOpen] = useState(params.get("new") === "1");
  const scopes = useScopes();
  const list = useQuery({
    queryKey: ["scans", { scopeId }],
    queryFn: () => api<Scan[]>(`/api/scans${qs({ scopeId, limit: 100 })}`),
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 2000 : false),
  });

  const closeModal = () => {
    setOpen(false);
    if (params.get("new")) {
      params.delete("new");
      setParams(params, { replace: true });
    }
  };

  return (
    <>
      <PageHeader
        title="Scans"
        subtitle="Queued scans run one at a time per scope; interrupted scans resume automatically after a restart."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)} disabled={!scopes.data?.length}>
            New scan
          </Button>
        }
      />
      <Card padded={false}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Select aria-label="Scope" value={scopeId} onChange={(e) => setParams(e.target.value ? { scopeId: e.target.value } : {}, { replace: true })} className="w-52">
            <option value="">All scopes</option>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
        {list.isLoading ? (
          <Spinner />
        ) : list.error ? (
          <div className="p-4">
            <ErrorBanner error={list.error} />
          </div>
        ) : list.data!.length === 0 ? (
          <Empty title="No scans yet">{scopes.data?.length ? "Start a scan to discover assets and findings." : <Link to="/scopes?new=1" className="text-accent hover:underline">Create a scope first.</Link>}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Scope</Th>
                  <Th>Status</Th>
                  <Th>Modules</Th>
                  <Th className="text-right">Hosts</Th>
                  <Th className="text-right">Findings</Th>
                  <Th className="text-right">Duration</Th>
                  <Th className="text-right">Created</Th>
                </tr>
              </thead>
              <tbody>
                {list.data!.map((s) => (
                  <tr key={s.id} className="hover:bg-raised/50">
                    <Td>
                      <Link to={`/scans/${s.id}`} className="font-medium hover:underline">
                        {s.scopeName}
                      </Link>
                    </Td>
                    <Td className="w-56">
                      {isActive(s) ? (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs text-fg-muted">
                            <span>{s.stage}</span>
                            <span className="tabular">{s.progress}%</span>
                          </div>
                          <ProgressBar value={s.progress} active={s.status === "running"} />
                        </div>
                      ) : (
                        <ScanStatusBadge status={s.status} />
                      )}
                    </Td>
                    <Td className="text-xs text-fg-muted">{Object.entries(s.config.modules).filter(([, v]) => v).map(([k]) => k).join(", ")}</Td>
                    <Td className="tabular text-right">{s.stats.hosts ?? "-"}</Td>
                    <Td className="tabular text-right">{s.stats.findings ?? "-"}</Td>
                    <Td className="tabular text-right text-fg-muted">{fmtDuration(s.startedAt, s.finishedAt)}</Td>
                    <Td className="text-right text-fg-muted">{fmtRelative(s.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <NewScanModal onClose={closeModal} initialScopeId={scopeId || params.get("scope") || undefined} />}
    </>
  );
}

const MODULES: { key: keyof Modules; label: string; description: string }[] = [
  { key: "passive", label: "Certificate Transparency", description: "Passive subdomain discovery via crt.sh. No traffic to targets." },
  { key: "bruteforce", label: "DNS wordlist", description: "Resolve ~70 common hostnames, with wildcard detection." },
  { key: "http", label: "HTTP exposure checks", description: "Headers, cookies, HTTPS redirect, error disclosure, validated sensitive-file checks." },
  { key: "tls", label: "TLS inspection", description: "Certificate validity, trust, hostname, key size, legacy protocols." },
  { key: "ports", label: "TCP port scan", description: "Connect scan of the ports below on each permitted address. Opt-in." },
];

export function NewScanModal({ onClose, initialScopeId }: { onClose: () => void; initialScopeId?: string | undefined }) {
  const scopes = useScopes();
  const settings = useSettings();
  const start = useStartScan();
  const navigate = useNavigate();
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

  const submit = () => {
    const p = modules.ports ? parsePorts() : undefined;
    if (p === null) return;
    start.mutate(
      { scopeId, config: { modules, concurrency, timeoutMs: timeoutSec * 1000, ...(p ? { ports: p } : {}) } },
      { onSuccess: (scan) => navigate(`/scans/${scan.id}`) },
    );
  };
  const selected = scopes.data?.find((s) => s.id === scopeId);

  return (
    <Modal
      open
      onClose={onClose}
      title="New scan"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={start.isPending} disabled={!scopeId || !Object.values(modules).some(Boolean)}>
            Start scan
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorBanner error={start.error} />
        <Field label="Scope">
          <Select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.rootDomains.join(", ")})
              </option>
            ))}
          </Select>
        </Field>
        {selected && (
          <p className="rounded-md border border-line bg-panel-2 p-2.5 text-xs text-fg-muted">
            <span className="font-medium text-fg">Authorization on record:</span> {selected.authorizationNote}
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {MODULES.map((m) => (
            <Toggle key={m.key} label={m.label} description={m.description} checked={modules[m.key]} onChange={(v) => setModules({ ...modules, [m.key]: v })} />
          ))}
        </div>
        {modules.ports && (
          <Field label="Ports" hint="Comma or space separated, max 100." error={portError}>
            <Textarea rows={2} value={ports} onChange={(e) => setPorts(e.target.value)} className="font-mono text-xs" />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Concurrency" hint="Parallel hosts (1–20)">
            <Input type="number" min={1} max={20} value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} />
          </Field>
          <Field label="Request timeout (seconds)" hint="1–60">
            <Input type="number" min={1} max={60} value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value))} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
