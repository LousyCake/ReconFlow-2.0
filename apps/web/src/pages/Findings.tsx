import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useState } from "react";
import { useSearchParams } from "react-router";
import {
  Button,
  Card,
  ConfidenceBadge,
  Drawer,
  Empty,
  ErrorBanner,
  Field,
  FindingStatusBadge,
  Input,
  KV,
  PageHeader,
  Pagination,
  Select,
  SeverityBadge,
  Spinner,
  Td,
  Textarea,
  Th,
} from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDate, fmtRelative, titleCase } from "../lib/format";
import { useScopes } from "../lib/hooks";
import { SEVERITIES, type Finding, type FindingStatus, type Severity } from "../lib/types";

const LIMIT = 50;
const STATUSES: FindingStatus[] = ["open", "accepted_risk", "false_positive", "resolved"];

export function FindingsPage() {
  const [params, setParams] = useSearchParams();
  const severities = params.getAll("severity") as Severity[];
  const status = params.get("status") ?? "open";
  const scopeId = params.get("scopeId") ?? "";
  const search = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0);
  const selected = params.get("id");
  const scopes = useScopes();

  const update = (changes: Record<string, string | string[] | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      next.delete(k);
      if (Array.isArray(v)) v.forEach((x) => next.append(k, x));
      else if (v) next.set(k, v);
    }
    if (!("offset" in changes)) next.delete("offset");
    setParams(next, { replace: true });
  };

  const list = useQuery({
    queryKey: ["findings", { severities, status, scopeId, search, offset }],
    queryFn: () =>
      api<{ total: number; items: Finding[] }>(
        `/api/findings${qs({ severity: severities, status: status === "all" ? undefined : status, scopeId, q: search, limit: LIMIT, offset })}`,
      ),
    placeholderData: (prev) => prev,
  });

  const toggleSev = (s: Severity) => update({ severity: severities.includes(s) ? severities.filter((x) => x !== s) : [...severities, s] });

  return (
    <>
      <PageHeader title="Findings" subtitle="Deduplicated across scans. Triage decisions persist when the issue is re-detected." />
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Severity filter">
            {SEVERITIES.map((s) => (
              <button
                key={s}
                onClick={() => toggleSev(s)}
                aria-pressed={severities.includes(s)}
                className={clsx("rounded border px-2 py-1 text-xs capitalize", severities.includes(s) ? "border-accent bg-accent/10 text-fg" : "border-line-strong text-fg-muted hover:text-fg")}
              >
                {s}
              </button>
            ))}
          </div>
          <Select aria-label="Status" value={status} onChange={(e) => update({ status: e.target.value })} className="w-40">
            <option value="all">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
          <Select aria-label="Scope" value={scopeId} onChange={(e) => update({ scopeId: e.target.value })} className="w-44">
            <option value="">All scopes</option>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input aria-label="Search" placeholder="Search title, asset or check…" defaultValue={search} onKeyDown={(e) => e.key === "Enter" && update({ q: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== search && update({ q: e.target.value })} className="w-64" />
        </div>
        {list.isLoading ? (
          <Spinner />
        ) : list.error ? (
          <div className="p-4">
            <ErrorBanner error={list.error} />
          </div>
        ) : list.data!.items.length === 0 ? (
          <Empty title="No findings match these filters" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Severity</Th>
                  <Th>Finding</Th>
                  <Th>Asset</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Last seen</Th>
                </tr>
              </thead>
              <tbody>
                {list.data!.items.map((f) => (
                  <tr key={f.id} onClick={() => update({ id: f.id, offset: String(offset) })} className={clsx("cursor-pointer hover:bg-raised/50", selected === f.id && "bg-raised/70")}>
                    <Td>
                      <SeverityBadge severity={f.severity} />
                    </Td>
                    <Td>
                      <span className="block font-medium">{f.title}</span>
                      <span className="text-xs text-fg-dim">
                        {f.checkId} · <ConfidenceBadge confidence={f.confidence} />
                      </span>
                    </Td>
                    <Td className="max-w-[260px] truncate font-mono text-xs text-fg-muted">
                      {f.asset}
                      {f.location ? ` ${f.location}` : ""}
                    </Td>
                    <Td>
                      <FindingStatusBadge status={f.status} />
                    </Td>
                    <Td className="text-right text-fg-muted">{fmtRelative(f.lastSeen)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pagination total={list.data.total} limit={LIMIT} offset={offset} onChange={(o) => update({ offset: String(o) })} />}
      </Card>
      {selected && <FindingDrawer id={selected} onClose={() => update({ id: null, offset: String(offset) })} />}
    </>
  );
}

function FindingDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["finding", id], queryFn: () => api<Finding>(`/api/findings/${id}`) });
  const [status, setStatus] = useState<FindingStatus | "">("");
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () => api<Finding>(`/api/findings/${id}`, { method: "PATCH", body: { status, ...(note ? { note } : {}) } }),
    onSuccess: () => {
      setNote("");
      setStatus("");
      void qc.invalidateQueries({ queryKey: ["findings"] });
      void qc.invalidateQueries({ queryKey: ["finding", id] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
    },
  });
  const f = q.data;

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        f ? (
          <div>
            <div className="mb-1 flex items-center gap-2">
              <SeverityBadge severity={f.severity} />
              <FindingStatusBadge status={f.status} />
            </div>
            <h2 className="text-base font-semibold">{f.title}</h2>
            <p className="font-mono text-xs text-fg-muted">{f.asset}</p>
          </div>
        ) : (
          "Finding"
        )
      }
    >
      {q.isLoading && <Spinner />}
      <ErrorBanner error={q.error} />
      {f && (
        <div className="space-y-5">
          <section>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">Description</h3>
            <p className="text-sm leading-relaxed">{f.description}</p>
          </section>
          <section>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">Evidence</h3>
            <pre className="overflow-x-auto rounded-md border border-line bg-bg p-3 font-mono text-xs whitespace-pre-wrap text-fg">{f.evidence.summary}</pre>
            {(f.evidence.request || f.evidence.response) && (
              <dl className="mt-2">
                {f.evidence.request && <KV k="Request"><code className="font-mono text-xs">{f.evidence.request}</code></KV>}
                {f.evidence.response && <KV k="Response"><code className="font-mono text-xs">{f.evidence.response}</code></KV>}
              </dl>
            )}
            <p className="mt-1 text-xs text-fg-dim">Evidence is truncated and redacted; secret values are never stored.</p>
          </section>
          <section>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">Remediation</h3>
            <p className="text-sm leading-relaxed">{f.remediation}</p>
            {f.references.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs">
                {f.references.map((r) => (
                  <li key={r}>
                    <a href={r} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                      {r}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <dl className="rounded-md border border-line p-3">
            <KV k="Check">{f.checkId}</KV>
            <KV k="Confidence">{titleCase(f.confidence)}</KV>
            <KV k="Detection">{f.detectionMethod}</KV>
            {f.location && <KV k="Location">{f.location}</KV>}
            <KV k="First seen">{fmtDate(f.firstSeen)}</KV>
            <KV k="Last seen">{fmtDate(f.lastSeen)}</KV>
            <KV k="Seen in scans">{f.occurrences}</KV>
            {f.statusNote && <KV k="Status note">{f.statusNote}</KV>}
          </dl>
          <section className="rounded-md border border-line p-3">
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-fg-muted uppercase">Triage</h3>
            <div className="space-y-3">
              <Field label="Set status">
                <Select value={status} onChange={(e) => setStatus(e.target.value as FindingStatus)}>
                  <option value="">Choose…</option>
                  {STATUSES.filter((s) => s !== f.status).map((s) => (
                    <option key={s} value={s}>
                      {titleCase(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Justification" hint={status && status !== "open" ? "Required when closing a finding; recorded in the audit log." : undefined}>
                <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
              </Field>
              <ErrorBanner error={save.error} />
              <Button variant="primary" disabled={!status || (status !== "open" && !note.trim())} loading={save.isPending} onClick={() => save.mutate()}>
                Update finding
              </Button>
            </div>
          </section>
        </div>
      )}
    </Drawer>
  );
}
