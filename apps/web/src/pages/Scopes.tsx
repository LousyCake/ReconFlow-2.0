import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Button,
  DefList,
  Dialog,
  Empty,
  ErrorBanner,
  Field,
  Input,
  Loading,
  Mono,
  PageHeader,
  Panel,
  ScanStatusMark,
  SeverityBar,
  Textarea,
  Time,
  useToast,
} from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDate, fmtDuration, splitList } from "../lib/format";
import { useScopes } from "../lib/hooks";
import type { Facets, Scan, Scope } from "../lib/types";
import { NewScanDialog } from "./Scans";

export function ScopesPage() {
  const [params, setParams] = useSearchParams();
  const scopes = useScopes();
  const [editing, setEditing] = useState<Scope | "new" | null>(params.get("new") === "1" ? "new" : null);
  const [deleting, setDeleting] = useState<Scope | null>(null);
  const [scanning, setScanning] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const selectedId = params.get("id") ?? scopes.data?.[0]?.id ?? null;
  const selected = scopes.data?.find((s) => s.id === selectedId) ?? null;

  const del = useMutation({
    mutationFn: (id: string) => api(`/api/scopes/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleting(null);
      setParams({}, { replace: true });
      toast({ tone: "ok", text: "Scope deleted" });
      void qc.invalidateQueries();
    },
  });

  const closeForm = () => {
    setEditing(null);
    if (params.get("new")) {
      params.delete("new");
      setParams(params, { replace: true });
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Scopes"
        context="ReconFlow refuses to contact anything outside a declared scope"
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            New scope
          </Button>
        }
      />
      {scopes.isLoading ? (
        <Loading />
      ) : scopes.error ? (
        <div className="p-6"><ErrorBanner error={scopes.error} /></div>
      ) : scopes.data!.length === 0 ? (
        <Empty title="No scopes yet" action={<Button variant="primary" size="sm" onClick={() => setEditing("new")}>New scope</Button>}>
          A scope lists the root domains you own or are permitted to assess, together with a statement of who authorized it. Scans can only run inside a scope.
        </Empty>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)]">
          <nav aria-label="Scopes" className="min-h-0 overflow-y-auto border-r border-line bg-nav/40">
            <ul>
              {scopes.data!.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setParams({ id: s.id }, { replace: true })}
                    aria-current={s.id === selectedId ? "true" : undefined}
                    className={clsx("block w-full border-b border-line/70 px-4 py-3 text-left transition-colors", s.id === selectedId ? "bg-surface-2 shadow-[inset_2px_0_0_var(--color-signal)]" : "hover:bg-surface-2/50")}
                  >
                    <div className="text-[13px] font-medium">{s.name}</div>
                    <Mono className="mt-0.5 block truncate text-[11px] text-fg-3">{s.rootDomains.join(", ")}</Mono>
                    {s.allowedCidrs.length > 0 && <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-warn"><AlertTriangle className="size-3" aria-hidden />private ranges allowlisted</span>}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-h-0 overflow-y-auto">
            {selected && <ScopeDetail scope={selected} onEdit={() => setEditing(selected)} onDelete={() => setDeleting(selected)} onScan={() => setScanning(selected.id)} />}
          </div>
        </div>
      )}

      {editing && <ScopeForm scope={editing === "new" ? null : editing} onClose={closeForm} onSaved={(s) => setParams({ id: s.id }, { replace: true })} />}
      {scanning && <NewScanDialog onClose={() => setScanning(null)} initialScopeId={scanning} />}
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        description="This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep scope
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
              Delete scope and its data
            </Button>
          </>
        }
      >
        <ErrorBanner error={del.error} />
        <p className="text-[13px] text-fg-2">All scans, assets and findings of this scope are permanently deleted. Export any reports you need first.</p>
      </Dialog>
    </div>
  );
}

function ScopeDetail({ scope: s, onEdit, onDelete, onScan }: { scope: Scope; onEdit: () => void; onDelete: () => void; onScan: () => void }) {
  const scans = useQuery({ queryKey: ["scans", { scopeId: s.id }], queryFn: () => api<Scan[]>(`/api/scans${qs({ scopeId: s.id, limit: 200 })}`) });
  const facets = useQuery({ queryKey: ["facets", s.id], queryFn: () => api<Facets>(`/api/findings/facets${qs({ scopeId: s.id })}`) });
  const assets = useQuery({ queryKey: ["assets", { scopeId: s.id, count: true }], queryFn: () => api<{ total: number }>(`/api/assets${qs({ scopeId: s.id, limit: 1 })}`) });
  const last = scans.data?.[0];
  const open = facets.data ? Object.values(facets.data.openBySeverity).reduce((a, b) => a + b, 0) : undefined;

  return (
    <div className="space-y-4 px-6 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold">{s.name}</h2>
          <p className="text-xs text-fg-3">Created {fmtDate(s.createdAt)} · updated {fmtDate(s.updatedAt)}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={onScan}>
            Scan this scope
          </Button>
          <Button onClick={onEdit}>Edit</Button>
          <Button variant="ghost" onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 divide-x divide-line rounded-md border border-line bg-surface">
        <Link to={`/assets?scopeId=${s.id}`} className="px-4 py-3 hover:bg-surface-2">
          <div className="label">Assets</div>
          <div className="tnum mt-1 text-[20px] font-semibold">{assets.data?.total ?? "–"}</div>
        </Link>
        <Link to={`/findings?scopeId=${s.id}`} className="px-4 py-3 hover:bg-surface-2">
          <div className="label">Open findings</div>
          <div className="tnum mt-1 text-[20px] font-semibold">{open ?? "–"}</div>
          {facets.data && <SeverityBar counts={facets.data.openBySeverity} height={4} className="mt-1.5" />}
        </Link>
        <div className="px-4 py-3">
          <div className="label">Last scan</div>
          <div className="mt-1 text-[13px]">{last ? <Link to={`/scans/${last.id}`} className="hover:text-signal"><Time iso={last.createdAt} /></Link> : "never"}</div>
          {last && <div className="mt-1"><ScanStatusMark status={last.status} /></div>}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Boundary">
          <div className="space-y-3 text-[13px]">
            <div>
              <div className="mb-1 text-xs text-fg-3">In scope</div>
              <ul className="space-y-0.5">
                {s.rootDomains.map((d) => (
                  <li key={d} className="flex items-center gap-2">
                    <span className="size-1.5 rounded-full bg-signal" aria-hidden />
                    <Mono className="text-fg">{d}</Mono>
                    <span className="text-xs text-fg-3">and every subdomain</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="mb-1 text-xs text-fg-3">Excluded</div>
              {s.excludedHosts.length ? (
                <ul className="space-y-0.5">
                  {s.excludedHosts.map((h) => (
                    <li key={h} className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-fg-3" aria-hidden />
                      <Mono className="text-fg-2 line-through decoration-fg-3">{h}</Mono>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-xs text-fg-3">No exclusions</span>
              )}
            </div>
            <div>
              <div className="mb-1 text-xs text-fg-3">Private ranges allowlisted</div>
              {s.allowedCidrs.length ? (
                <div className="flex items-start gap-2 text-warn">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    <Mono>{s.allowedCidrs.join(", ")}</Mono>
                    <span className="block text-xs text-fg-3">Scans may contact these non-public addresses. Only allowlist networks you control.</span>
                  </span>
                </div>
              ) : (
                <span className="text-xs text-fg-3">None: private, loopback and reserved addresses are never probed</span>
              )}
            </div>
            <DefList items={[["HTTP/TLS ports", <Mono key="p">{s.httpPorts.join(", ")}</Mono>]]} />
            <p className="flex items-start gap-2 rounded-sm bg-surface-2 px-3 py-2 text-xs text-fg-3">
              <Lock className="mt-px size-3.5 shrink-0" aria-hidden />
              Always blocked regardless of scope: cloud metadata (169.254.0.0/16, fd00:ec2::254), multicast, 0.0.0.0/8 and reserved ranges. Every redirect and DNS answer is re-checked.
            </p>
          </div>
        </Panel>

        <Panel title="Authorization record">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden />
            <div>
              <blockquote className="text-[13px] leading-relaxed">{s.authorizationNote}</blockquote>
              <p className="mt-2 text-xs text-fg-3">
                Confirmed by the operator on <span className="text-fg-2">{fmtDate(s.authorizedAt)}</span>. Re-confirmed on every edit and printed on every report.
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Scan history" meta={scans.data ? `${scans.data.length} scan(s)` : undefined} flush>
        {scans.isLoading ? (
          <Loading rows={3} />
        ) : scans.data?.length ? (
          <ul>
            {scans.data.slice(0, 10).map((x) => (
              <li key={x.id} className="border-b border-line/70 last:border-b-0">
                <Link to={`/scans/${x.id}`} className="grid grid-cols-[110px_1fr_90px_80px_90px] items-center gap-3 px-4 py-2 text-[13px] hover:bg-surface-2">
                  <ScanStatusMark status={x.status} />
                  <Mono className="text-[11px] text-fg-3">{x.id.slice(0, 8)}</Mono>
                  <span className="tnum text-right font-mono text-[12px] text-fg-2">{x.stats.findings ?? "–"} found</span>
                  <span className="tnum text-right font-mono text-[12px] text-fg-3">{fmtDuration(x.startedAt, x.finishedAt)}</span>
                  <span className="text-right text-xs text-fg-3"><Time iso={x.createdAt} /></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty compact title="Not scanned yet" action={<Button size="sm" variant="primary" onClick={onScan}>Scan this scope</Button>} />
        )}
      </Panel>
    </div>
  );
}

function ScopeForm({ scope, onClose, onSaved }: { scope: Scope | null; onClose: () => void; onSaved: (s: Scope) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(scope?.name ?? "");
  const [domains, setDomains] = useState(scope?.rootDomains.join("\n") ?? "");
  const [excluded, setExcluded] = useState(scope?.excludedHosts.join("\n") ?? "");
  const [cidrs, setCidrs] = useState(scope?.allowedCidrs.join("\n") ?? "");
  const [ports, setPorts] = useState(scope?.httpPorts.join(", ") ?? "80, 443");
  const [note, setNote] = useState(scope?.authorizationNote ?? "");
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => setConfirmed(false), [scope]);
  const domainList = splitList(domains);

  const save = useMutation({
    mutationFn: () =>
      api<Scope>(scope ? `/api/scopes/${scope.id}` : "/api/scopes", {
        method: scope ? "PUT" : "POST",
        body: {
          name,
          rootDomains: domainList,
          excludedHosts: splitList(excluded),
          allowedCidrs: splitList(cidrs),
          httpPorts: splitList(ports).map(Number),
          authorizationNote: note,
          authorizationConfirmed: confirmed,
        },
      }),
    onSuccess: (s) => {
      void qc.invalidateQueries({ queryKey: ["scopes"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      toast({ tone: "ok", text: scope ? "Scope updated" : "Scope created" });
      onSaved(s);
      onClose();
    },
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={scope ? `Edit ${scope.name}` : "New scope"}
      description="Domains are validated and normalized by the same code that enforces scope during scans."
      size="lg"
      footer={
        <>
          <span className="mr-auto text-xs text-fg-3">{domainList.length} root domain(s)</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!confirmed || !name.trim() || !domainList.length || note.trim().length < 10} onClick={() => save.mutate()}>
            {scope ? "Save scope" : "Create scope"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorBanner error={save.error} />
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Corporate web estate" />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Root domains" hint="One per line. Every subdomain is included.">
            <Textarea rows={4} value={domains} onChange={(e) => setDomains(e.target.value)} className="font-mono text-xs" placeholder="example.com" spellCheck={false} />
          </Field>
          <Field label="Excluded hosts" hint="Hosts inside the domains that must never be contacted.">
            <Textarea rows={4} value={excluded} onChange={(e) => setExcluded(e.target.value)} className="font-mono text-xs" placeholder="payments.example.com" spellCheck={false} />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Allowlisted private ranges" hint="Optional, for lab networks you own (minimum /16 IPv4, /48 IPv6). Metadata ranges can never be allowed.">
            <Textarea rows={2} value={cidrs} onChange={(e) => setCidrs(e.target.value)} className="font-mono text-xs" placeholder="192.168.56.0/24" spellCheck={false} />
          </Field>
          <Field label="HTTP/TLS ports" hint="Ports that HTTP and TLS checks may use.">
            <Input value={ports} onChange={(e) => setPorts(e.target.value)} className="font-mono text-xs" spellCheck={false} />
          </Field>
        </div>
        <Field label="Authorization statement" hint="Who authorized this assessment and a reference (ticket, contract, email). Printed on every report.">
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        <label className={clsx("flex cursor-pointer items-start gap-2.5 border-l-2 px-3 py-2.5 text-[13px]", confirmed ? "border-signal bg-signal/[0.05]" : "border-warn bg-warn/[0.05]")}>
          <input type="checkbox" className="mt-0.5 size-3.5 accent-[#35d0b0]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>I own these assets or have explicit written permission to assess them, and I accept responsibility for this scope.</span>
        </label>
      </div>
    </Dialog>
  );
}
