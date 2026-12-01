import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronDown, ChevronRight, ExternalLink, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Button,
  ConfidenceMark,
  DefList,
  Empty,
  ErrorBanner,
  Field,
  FindingStatusMark,
  Input,
  Loading,
  Mono,
  PageHeader,
  Pagination,
  Segmented,
  Select,
  SEV_HEX,
  SeverityMeter,
  SidePanel,
  Table,
  Td,
  Textarea,
  Th,
  Time,
  Tr,
  useToast,
} from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDate, hostOf, titleCase } from "../lib/format";
import { useMediaQuery, useScopes } from "../lib/hooks";
import { SEVERITIES, type Facets, type Finding, type FindingStatus, type Severity } from "../lib/types";

const LIMIT = 50;
const STATUSES: FindingStatus[] = ["open", "accepted_risk", "false_positive", "resolved"];
type Sort = "severity" | "lastSeen" | "firstSeen";

export function FindingsPage() {
  const [params, setParams] = useSearchParams();
  const severities = params.getAll("severity") as Severity[];
  const status = params.get("status") ?? "open";
  const scopeId = params.get("scopeId") ?? "";
  const search = params.get("q") ?? "";
  const sort = (params.get("sort") as Sort) ?? "severity";
  const view = params.get("view") === "group" ? "group" : "list";
  const offset = Number(params.get("offset") ?? 0);
  const selected = params.get("id");
  const wide = useMediaQuery("(min-width: 1280px)");
  const scopes = useScopes();
  const [draft, setDraft] = useState(search);
  useEffect(() => setDraft(search), [search]);

  const update = (changes: Record<string, string | string[] | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      next.delete(k);
      if (Array.isArray(v)) v.forEach((x) => next.append(k, x));
      else if (v) next.set(k, v);
    }
    if (!("offset" in changes) && !("id" in changes)) next.delete("offset");
    setParams(next, { replace: true });
  };

  const facets = useQuery({ queryKey: ["facets", scopeId], queryFn: () => api<Facets>(`/api/findings/facets${qs({ scopeId })}`) });
  const limit = view === "group" ? 500 : LIMIT;
  const list = useQuery({
    queryKey: ["findings", { severities, status, scopeId, search, offset, sort, limit }],
    queryFn: () =>
      api<{ total: number; items: Finding[] }>(
        `/api/findings${qs({ severity: severities, status: status === "all" ? undefined : status, scopeId, q: search, sort, limit, offset: view === "group" ? 0 : offset })}`,
      ),
    placeholderData: (prev) => prev,
  });

  const toggleSev = (s: Severity) => update({ severity: severities.includes(s) ? severities.filter((x) => x !== s) : [...severities, s] });
  const byStatus = facets.data?.byStatus ?? {};
  const allCount = STATUSES.reduce((a, s) => a + (byStatus[s] ?? 0), 0);
  const showPane = !!selected && wide;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Findings" context="Deduplicated across scans · triage decisions persist when an issue is re-detected">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Status"
            value={status}
            onChange={(v) => update({ status: v })}
            options={[
              { value: "open", label: "Open", count: byStatus.open ?? 0 },
              { value: "accepted_risk", label: "Accepted", count: byStatus.accepted_risk ?? 0 },
              { value: "false_positive", label: "False positive", count: byStatus.false_positive ?? 0 },
              { value: "resolved", label: "Resolved", count: byStatus.resolved ?? 0 },
              { value: "all", label: "All", count: allCount },
            ]}
          />
          <div className="flex items-center gap-1" role="group" aria-label="Severity filter">
            {SEVERITIES.map((s) => {
              const on = severities.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleSev(s)}
                  className={clsx("flex h-8 items-center gap-1.5 rounded-sm border px-2 text-xs capitalize transition-colors", on ? "border-fg-3 bg-surface-3 text-fg" : "border-line-2 text-fg-3 hover:text-fg-2")}
                  style={on ? { boxShadow: `inset 0 -2px 0 ${SEV_HEX[s]}` } : undefined}
                >
                  {s}
                  <span className="tnum font-mono text-[11px] text-fg-3">{facets.data?.openBySeverity[s] ?? 0}</span>
                </button>
              );
            })}
          </div>
          <Select aria-label="Scope" value={scopeId} onChange={(e) => update({ scopeId: e.target.value })} className="w-auto min-w-36">
            <option value="">All scopes</option>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <form
            role="search"
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              update({ q: draft });
            }}
          >
            <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-fg-3" aria-hidden />
            <Input aria-label="Search findings" placeholder="Title, host or check id" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== search && update({ q: draft })} className="w-60 pl-8" />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => update({ q: null })} className="absolute top-1.5 right-1.5 rounded-xs p-0.5 text-fg-3 hover:text-fg">
                <X className="size-3.5" />
              </button>
            )}
          </form>
          <div className="ml-auto">
            <Segmented label="View" value={view} onChange={(v) => update({ view: v === "group" ? "group" : null })} options={[{ value: "list", label: "List" }, { value: "group", label: "By check" }]} />
          </div>
        </div>
      </PageHeader>

      <div className={clsx("grid min-h-0 flex-1", showPane ? "grid-cols-[minmax(0,1fr)_minmax(440px,40%)]" : "grid-cols-1")}>
        <div className={clsx("min-h-0 overflow-y-auto transition-opacity", list.isPlaceholderData && "opacity-50")} aria-busy={list.isFetching}>
          {list.isLoading ? (
            <Loading />
          ) : list.error ? (
            <div className="p-4">
              <ErrorBanner error={list.error} />
            </div>
          ) : list.data!.items.length === 0 ? (
            <Empty title="No findings match these filters" action={(search || severities.length || status !== "open") && <Button size="sm" onClick={() => update({ q: null, severity: [], status: null })}>Reset filters</Button>}>
              {status === "open" && !search && !severities.length ? "Nothing open. Run a scan to look for new exposures." : undefined}
            </Empty>
          ) : view === "group" ? (
            <GroupedFindings items={list.data!.items} selected={selected} onSelect={(id) => update({ id })} />
          ) : (
            <>
              <Table fixed={showPane}>
                <thead>
                  <tr>
                    <Th className="w-[104px]" sort={sort === "severity" ? "desc" : null} onSort={() => update({ sort: null })}>
                      Severity
                    </Th>
                    <Th>Finding</Th>
                    <Th className={showPane ? "w-[34%]" : undefined}>Asset</Th>
                    <Th className="w-[110px]">Status</Th>
                    {!showPane && (
                      <>
                        <Th className="w-[96px]" align="right" sort={sort === "firstSeen" ? "desc" : null} onSort={() => update({ sort: "firstSeen" })}>
                          First seen
                        </Th>
                        <Th className="w-[96px]" align="right" sort={sort === "lastSeen" ? "desc" : null} onSort={() => update({ sort: "lastSeen" })}>
                          Last seen
                        </Th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {list.data!.items.map((f) => (
                    <Tr key={f.id} onClick={() => update({ id: f.id, offset: String(offset) })} selected={selected === f.id} edge={selected === f.id ? undefined : f.severity}>
                      <Td>
                        <SeverityMeter severity={f.severity} />
                      </Td>
                      <Td className="min-w-0">
                        <div className="truncate font-medium" title={f.title}>{f.title}</div>
                        <div className="mt-0.5 flex min-w-0 items-center gap-2 whitespace-nowrap">
                          <Mono className="truncate text-[11px] text-fg-3">{f.checkId}</Mono>
                          <span className="shrink-0">
                            <ConfidenceMark confidence={f.confidence} />
                          </span>
                        </div>
                      </Td>
                      <Td className={showPane ? undefined : "max-w-[280px]"}>
                        <Mono className="block truncate text-fg-2" title={f.asset}>
                          {f.asset}
                        </Mono>
                        {f.location && <Mono className="block truncate text-[11px] text-fg-3">{f.location}</Mono>}
                      </Td>
                      <Td>
                        <FindingStatusMark status={f.status} />
                      </Td>
                      {!showPane && (
                        <>
                          <Td align="right" className="text-xs text-fg-3">
                            <Time iso={f.firstSeen} />
                          </Td>
                          <Td align="right" className="text-xs text-fg-3">
                            <Time iso={f.lastSeen} />
                          </Td>
                        </>
                      )}
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination total={list.data!.total} limit={LIMIT} offset={offset} onChange={(o) => update({ offset: String(o) })} />
            </>
          )}
        </div>
        {showPane && (
          <aside aria-label="Finding detail" className="min-h-0 overflow-y-auto border-l border-line bg-surface">
            <FindingDetail id={selected!} onClose={() => update({ id: null, offset: String(offset) })} />
          </aside>
        )}
      </div>
      {selected && !wide && (
        <SidePanel open onClose={() => update({ id: null, offset: String(offset) })} label="Finding detail">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <FindingDetail id={selected} onClose={() => update({ id: null, offset: String(offset) })} />
          </div>
        </SidePanel>
      )}
    </div>
  );
}

function GroupedFindings({ items, selected, onSelect }: { items: Finding[]; selected: string | null; onSelect: (id: string) => void }) {
  const groups = useMemo(() => {
    // Group by check AND title: one check id can describe different issues (e.g. FTP vs Redis exposure).
    const m = new Map<string, Finding[]>();
    for (const f of items) {
      const k = `${f.checkId}\u0000${f.title}`;
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    const rank = (s: Severity) => SEVERITIES.indexOf(s);
    return [...m.entries()]
      .map(([key, fs]) => ({ key, checkId: fs[0]!.checkId, items: fs, worst: fs.reduce<Severity>((w, f) => (rank(f.severity) < rank(w) ? f.severity : w), "info") }))
      .sort((a, b) => rank(a.worst) - rank(b.worst) || b.items.length - a.items.length);
  }, [items]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));

  return (
    <div>
      {groups.map((g) => {
        const expanded = open.has(g.key);
        const hosts = new Set(g.items.map((f) => hostOf(f.asset))).size;
        return (
          <div key={g.key} className="border-b border-line">
            <button type="button" aria-expanded={expanded} onClick={() => toggle(g.key)} className="grid w-full grid-cols-[16px_92px_1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2" style={{ boxShadow: `inset 2px 0 0 ${SEV_HEX[g.worst]}` }}>
              {expanded ? <ChevronDown className="size-3.5 text-fg-3" aria-hidden /> : <ChevronRight className="size-3.5 text-fg-3" aria-hidden />}
              <SeverityMeter severity={g.worst} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{g.items[0]!.title}</span>
                <Mono className="text-[11px] text-fg-3">{g.checkId}</Mono>
              </span>
              <span className="text-xs text-fg-3">
                <span className="tnum font-mono text-fg-2">{g.items.length}</span> finding{g.items.length === 1 ? "" : "s"} · {hosts} host{hosts === 1 ? "" : "s"}
              </span>
            </button>
            {expanded && (
              <ul className="bg-canvas/40">
                {g.items.map((f) => (
                  <li key={f.id}>
                    <button type="button" onClick={() => onSelect(f.id)} className={clsx("grid w-full grid-cols-[1fr_120px_96px] items-center gap-3 py-1.5 pr-4 pl-[60px] text-left hover:bg-surface-2", selected === f.id && "bg-surface-3")}>
                      <Mono className="truncate text-fg-2">
                        {f.asset}
                        {f.location ? <span className="text-fg-3"> {f.location}</span> : null}
                      </Mono>
                      <FindingStatusMark status={f.status} />
                      <span className="text-right text-xs text-fg-3">
                        <Time iso={f.lastSeen} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FindingDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["finding", id], queryFn: () => api<Finding>(`/api/findings/${id}`) });
  const [status, setStatus] = useState<FindingStatus | "">("");
  const [note, setNote] = useState("");
  useEffect(() => {
    setStatus("");
    setNote("");
  }, [id]);
  const save = useMutation({
    mutationFn: () => api<Finding>(`/api/findings/${id}`, { method: "PATCH", body: { status, ...(note ? { note } : {}) } }),
    onSuccess: (f) => {
      setNote("");
      setStatus("");
      toast({ tone: "ok", text: `Finding marked ${titleCase(f.status).toLowerCase()}` });
      for (const k of ["findings", "finding", "facets", "overview", "intel"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const f = q.data;
  if (q.isLoading) return <Loading rows={10} />;
  if (q.error || !f) return <div className="p-4"><ErrorBanner error={q.error ?? "Finding not found"} /></div>;
  const needsNote = status !== "" && status !== "open";

  return (
    <article className="animate-rise">
      <header className="sticky top-0 z-[2] border-b border-line bg-surface px-5 pt-4 pb-3" style={{ boxShadow: `inset 0 2px 0 ${SEV_HEX[f.severity]}` }}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <SeverityMeter severity={f.severity} />
            <FindingStatusMark status={f.status} />
            <ConfidenceMark confidence={f.confidence} />
          </div>
          <button aria-label="Close" onClick={onClose} className="rounded-xs p-1 text-fg-3 hover:bg-surface-3 hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        <h2 className="mt-2 text-[15px] leading-snug font-semibold">{f.title}</h2>
        <Link to={`/assets?q=${encodeURIComponent(hostOf(f.asset))}`} className="mt-0.5 inline-block font-mono text-[12px] text-fg-2 hover:text-signal">
          {f.asset}
          {f.location ? ` ${f.location}` : ""}
        </Link>
      </header>

      <div className="space-y-5 px-5 py-4">
        <section>
          <h3 className="label mb-1.5">Evidence</h3>
          <div className="overflow-hidden rounded-sm border border-line bg-canvas font-mono text-[12px] leading-relaxed">
            {f.evidence.request && (
              <div className="flex gap-2 border-b border-line/70 px-3 py-1.5 text-fg-2">
                <span className="text-signal select-none" aria-label="Request">→</span>
                <span className="break-all">{f.evidence.request}</span>
              </div>
            )}
            {f.evidence.response && (
              <div className="flex gap-2 border-b border-line/70 px-3 py-1.5 text-fg-2">
                <span className="text-fg-3 select-none" aria-label="Response">←</span>
                <span className="break-all">{f.evidence.response}</span>
              </div>
            )}
            <pre className="px-3 py-2 break-words whitespace-pre-wrap text-fg">{f.evidence.summary}</pre>
          </div>
          <p className="mt-1 text-[11px] text-fg-3">Truncated and redacted at collection time. Secret values are never stored.</p>
        </section>

        <section>
          <h3 className="label mb-1.5">What it means</h3>
          <p className="text-[13px] leading-relaxed text-fg-2">{f.description}</p>
        </section>

        <section className="border-l-2 border-signal/60 pl-3">
          <h3 className="label mb-1.5">Remediation</h3>
          <p className="text-[13px] leading-relaxed">{f.remediation}</p>
          {f.references.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {f.references.map((r) => (
                <li key={r}>
                  <a href={r} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-signal hover:underline">
                    {r.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h3 className="label mb-1">Detection</h3>
          <DefList
            items={[
              ["Check", <Mono key="c">{f.checkId}</Mono>],
              ["Method", f.detectionMethod],
              ["Confidence", titleCase(f.confidence)],
              ["First seen", fmtDate(f.firstSeen)],
              ["Last seen", fmtDate(f.lastSeen)],
              ["Seen in", `${f.occurrences} scan${f.occurrences === 1 ? "" : "s"}`],
              ...(f.statusNote ? ([["Status note", f.statusNote]] as [string, string][]) : []),
            ]}
          />
        </section>

        <section className="rounded-sm border border-line bg-surface-2 p-3">
          <h3 className="label mb-2">Triage</h3>
          <div className="space-y-3">
            <Segmented
              label="Set status"
              value={status}
              onChange={(v) => setStatus(v)}
              options={STATUSES.filter((s) => s !== f.status).map((s) => ({ value: s, label: titleCase(s) }))}
            />
            <Field label="Justification" hint={needsNote ? "Required when closing a finding. Recorded in the audit log." : "Optional when reopening."}>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder={needsNote ? "e.g. Compensating control: WAF rule 1042" : undefined} />
            </Field>
            <ErrorBanner error={save.error} />
            <Button variant="primary" disabled={!status || (needsNote && !note.trim())} loading={save.isPending} onClick={() => save.mutate()}>
              Update finding
            </Button>
          </div>
        </section>
      </div>
    </article>
  );
}
