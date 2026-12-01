import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Button,
  DefList,
  Empty,
  ErrorBanner,
  FindingStatusMark,
  Input,
  Loading,
  Mono,
  PageHeader,
  Pagination,
  Segmented,
  Select,
  SeverityMeter,
  SidePanel,
  StatusMark,
  Table,
  Tag,
  Td,
  Th,
  Time,
  Tr,
} from "../components/ui";
import { api, qs } from "../lib/api";
import { daysUntil, fmtDate, hostOf, titleCase } from "../lib/format";
import { useMediaQuery, useScopes } from "../lib/hooks";
import type { Asset, AssetStatus } from "../lib/types";

const PAGE = 100;
const STATUS_TONE: Record<AssetStatus, "ok" | "active" | "neutral" | "warn"> = { verified: "ok", resolved: "active", discovered: "neutral", inferred: "warn" };
const STATUS_HELP: Record<AssetStatus, string> = {
  verified: "A service responded",
  resolved: "Has DNS records; no service confirmed",
  discovered: "Seen in a source but does not resolve",
  inferred: "Only explained by wildcard DNS",
};
type Sort = "name" | "findings" | "seen";

/** Operator-facing name of a discovery source. */
export const sourceLabel = (s: string) =>
  s.startsWith("cname:") ? "CNAME" : ({ seed: "scope root", wordlist: "wordlist", "crt.sh": "CT log", tls: "TLS", portscan: "port scan" } as Record<string, string>)[s] ?? s;

interface HostRow {
  host: string;
  asset: Asset | undefined;
  services: Asset[];
  findings: number;
  lastSeen: string;
}

export function AssetsPage() {
  const [params, setParams] = useSearchParams();
  const scopeId = params.get("scopeId") ?? "";
  const status = params.get("status") ?? "all";
  const search = params.get("q") ?? "";
  const kindParam = params.get("kind");
  const sort = (params.get("sort") as Sort) ?? "findings";
  const page = Number(params.get("page") ?? 0);
  const selected = params.get("id");
  const wide = useMediaQuery("(min-width: 1280px)");
  const scopes = useScopes();
  const [draft, setDraft] = useState(search);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => setDraft(search), [search]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    if (!("page" in changes) && !("id" in changes)) next.delete("page");
    setParams(next, { replace: true });
  };

  const list = useQuery({
    queryKey: ["assets", { scopeId, search }],
    queryFn: () => api<{ total: number; items: Asset[] }>(`/api/assets${qs({ scopeId, q: search, limit: 2000 })}`),
    placeholderData: (p) => p,
  });

  const { rows, counts } = useMemo(() => {
    const items = list.data?.items ?? [];
    const counts: Record<string, number> = { all: 0, verified: 0, resolved: 0, discovered: 0, inferred: 0 };
    const map = new Map<string, HostRow>();
    for (const a of items) {
      const host = a.kind === "service" ? hostOf(a.value) : a.value;
      const r = map.get(host) ?? { host, asset: undefined, services: [], findings: 0, lastSeen: a.lastSeen };
      if (a.kind === "service") r.services.push(a);
      else r.asset = a;
      r.findings += a.openFindings ?? 0;
      if (a.lastSeen > r.lastSeen) r.lastSeen = a.lastSeen;
      map.set(host, r);
    }
    let rows = [...map.values()];
    for (const r of rows) {
      counts.all = (counts.all ?? 0) + 1;
      const st = r.asset?.status ?? "verified";
      counts[st] = (counts[st] ?? 0) + 1;
    }
    if (status !== "all") rows = rows.filter((r) => (r.asset?.status ?? "verified") === status);
    if (kindParam === "service") rows = rows.filter((r) => r.services.length > 0);
    rows.sort((a, b) => (sort === "name" ? a.host.localeCompare(b.host) : sort === "seen" ? b.lastSeen.localeCompare(a.lastSeen) : b.findings - a.findings || a.host.localeCompare(b.host)));
    return { rows, counts };
  }, [list.data, status, sort, kindParam]);

  const visible = rows.slice(page * PAGE, page * PAGE + PAGE);
  const toggle = (h: string) => setExpanded((s) => (s.has(h) ? new Set([...s].filter((x) => x !== h)) : new Set([...s, h])));
  const showPane = !!selected && wide;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Assets" context={list.data ? `${counts.all} hosts · ${list.data.items.filter((a) => a.kind === "service").length} services across ${scopeId ? "1 scope" : `${scopes.data?.length ?? 0} scope(s)`}` : "Inventory"}>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Asset status"
            value={status}
            onChange={(v) => update({ status: v === "all" ? null : v })}
            options={(["all", "verified", "resolved", "discovered", "inferred"] as const).map((s) => ({ value: s, label: titleCase(s), count: counts[s] ?? 0 }))}
          />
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
            <Input aria-label="Search assets" placeholder="Hostname or host:port" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== search && update({ q: draft })} className="w-56 pl-8" />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => update({ q: null })} className="absolute top-1.5 right-1.5 rounded-xs p-0.5 text-fg-3 hover:text-fg">
                <X className="size-3.5" />
              </button>
            )}
          </form>
          <label className="flex items-center gap-1.5 text-xs text-fg-2">
            <input type="checkbox" className="size-3.5 accent-[#35d0b0]" checked={kindParam === "service"} onChange={(e) => update({ kind: e.target.checked ? "service" : null })} />
            Only hosts with services
          </label>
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
          ) : rows.length === 0 ? (
            <Empty title={list.data!.items.length ? "No assets match these filters" : "No assets yet"} action={!list.data!.items.length && <Link to="/scans?new=1"><Button variant="primary" size="sm">Run a scan</Button></Link>}>
              {!list.data!.items.length && "Assets appear here as scans discover and verify them."}
            </Empty>
          ) : (
            <>
              <Table>
                <thead>
                  <tr>
                    <Th sort={sort === "name" ? "asc" : null} onSort={() => update({ sort: "name" })}>Host</Th>
                    <Th className="w-[110px]">Status</Th>
                    {!showPane && <Th>Addresses</Th>}
                    <Th>Services</Th>
                    {!showPane && <Th>Technologies</Th>}
                    {!showPane && <Th>Sources</Th>}
                    <Th className="w-[90px]" align="right" sort={sort === "findings" ? "desc" : null} onSort={() => update({ sort: null })}>Findings</Th>
                    {!showPane && <Th className="w-[96px]" align="right" sort={sort === "seen" ? "desc" : null} onSort={() => update({ sort: "seen" })}>Last seen</Th>}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const a = r.asset;
                    const open = expanded.has(r.host);
                    const addrs = a?.data.addresses ?? [];
                    return (
                      <HostRows key={r.host} row={r} open={open} compact={showPane} onToggle={() => toggle(r.host)} selected={selected} onSelect={(id) => update({ id })}>
                        <Td>
                          <div className="flex items-center gap-1.5">
                            {r.services.length > 0 ? (
                              <button
                                type="button"
                                aria-label={`${open ? "Collapse" : "Expand"} services of ${r.host}`}
                                aria-expanded={open}
                                onClick={(e) => (e.stopPropagation(), toggle(r.host))}
                                className="rounded-xs p-0.5 text-fg-3 hover:bg-surface-3 hover:text-fg"
                              >
                                {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                              </button>
                            ) : (
                              <span className="w-[18px]" />
                            )}
                            <Mono className="text-fg">{r.host}</Mono>
                            {a?.kind === "domain" && <Tag tone="signal">root</Tag>}
                          </div>
                        </Td>
                        <Td>
                          {a ? (
                            <span title={STATUS_HELP[a.status]}>
                              <StatusMark tone={STATUS_TONE[a.status]}>{a.status}</StatusMark>
                            </span>
                          ) : (
                            <span className="text-xs text-fg-3">service only</span>
                          )}
                        </Td>
                        {!showPane && (
                          <Td className="max-w-[200px]">
                            <Mono className="block truncate text-fg-2" title={addrs.join(", ")}>
                              {addrs[0] ?? "–"}
                              {addrs.length > 1 && <span className="text-fg-3"> +{addrs.length - 1}</span>}
                            </Mono>
                            {(a?.data.blockedAddresses?.length ?? 0) > 0 && <span className="text-[11px] text-warn">not probed: non-public address</span>}
                          </Td>
                        )}
                        <Td>
                          <div className="flex flex-wrap gap-1">
                            {r.services
                              .map((s) => s.data.port ?? Number(s.value.split(":")[1]))
                              .sort((x, y) => x - y)
                              .map((p) => (
                                <Mono key={p} className="rounded-xs bg-surface-3 px-1 text-[11px] text-fg-2">
                                  {p}
                                </Mono>
                              ))}
                            {!r.services.length && <span className="text-fg-3">–</span>}
                          </div>
                        </Td>
                        {!showPane && (
                          <Td>
                            <div className="flex max-w-[240px] flex-wrap gap-1">
                              {(a?.data.technologies ?? []).slice(0, 3).map((t) => (
                                <Tag key={t.name} title={`${t.category} · ${t.confidence} · ${t.evidence}`}>
                                  {t.name}
                                  {t.version ? <span className="ml-1 text-fg-3">{t.version}</span> : null}
                                </Tag>
                              ))}
                              {(a?.data.technologies?.length ?? 0) > 3 && <span className="text-[11px] text-fg-3">+{a!.data.technologies!.length - 3}</span>}
                            </div>
                          </Td>
                        )}
                        {!showPane && <Td className="text-[11px] text-fg-3">{[...new Set((a?.sources ?? []).map(sourceLabel))].join(", ") || "–"}</Td>}
                        <Td align="right">
                          <span className={clsx("tnum font-mono text-[12px]", r.findings ? "font-semibold text-sev-high" : "text-fg-3")}>{r.findings}</span>
                        </Td>
                        {!showPane && (
                          <Td align="right" className="text-xs text-fg-3">
                            <Time iso={r.lastSeen} />
                          </Td>
                        )}
                      </HostRows>
                    );
                  })}
                </tbody>
              </Table>
              <Pagination total={rows.length} limit={PAGE} offset={page * PAGE} onChange={(o) => update({ page: String(o / PAGE) })} />
            </>
          )}
        </div>
        {showPane && (
          <aside aria-label="Asset detail" className="min-h-0 overflow-y-auto border-l border-line bg-surface">
            <AssetDetail id={selected!} onClose={() => update({ id: null })} />
          </aside>
        )}
      </div>
      {selected && !wide && (
        <SidePanel open onClose={() => update({ id: null })} label="Asset detail">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <AssetDetail id={selected} onClose={() => update({ id: null })} />
          </div>
        </SidePanel>
      )}
    </div>
  );
}

function HostRows({ row, open, compact, onToggle, selected, onSelect, children }: { row: HostRow; open: boolean; compact: boolean; onToggle: () => void; selected: string | null; onSelect: (id: string) => void; children: React.ReactNode }) {
  const target = row.asset ?? row.services[0];
  return (
    <>
      <Tr onClick={target ? () => onSelect(target.id) : onToggle} selected={!!target && selected === target.id}>
        {children}
      </Tr>
      {open &&
        row.services
          .sort((a, b) => (a.data.port ?? 0) - (b.data.port ?? 0))
          .map((s) => (
            <Tr key={s.id} onClick={() => onSelect(s.id)} selected={selected === s.id} className="bg-canvas/40">
              <Td>
                <span className="pl-7 font-mono text-[12px] text-fg-2">
                  <span className="text-fg-3">└ </span>:{s.data.port ?? s.value.split(":")[1]}
                </span>
              </Td>
              <Td>
                <StatusMark tone="ok">open</StatusMark>
              </Td>
              {!compact && (
                <Td>
                  <Mono className="text-fg-3">{s.data.address ?? "–"}</Mono>
                </Td>
              )}
              <Td colSpan={compact ? 1 : 3}>
                <span className="text-xs text-fg-2">
                  {s.data.service ?? "unknown"}
                  {s.data.product && <Mono className="ml-2 text-fg-3">{s.data.product}</Mono>}
                  {s.data.certificate && <span className="ml-2 text-fg-3">cert → {fmtDate(s.data.certificate.validTo)}</span>}
                </span>
              </Td>
              <Td align="right">
                <span className={clsx("tnum font-mono text-[12px]", s.openFindings ? "text-sev-high" : "text-fg-3")}>{s.openFindings ?? 0}</span>
              </Td>
              {!compact && (
                <Td align="right" className="text-xs text-fg-3">
                  <Time iso={s.lastSeen} />
                </Td>
              )}
            </Tr>
          ))}
    </>
  );
}

function Section({ title, children, meta }: { title: string; children: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <section>
      <h3 className="label mb-1.5 flex items-baseline justify-between">
        {title}
        {meta && <span className="font-mono text-[11px] font-normal tracking-normal text-fg-3 normal-case">{meta}</span>}
      </h3>
      {children}
    </section>
  );
}

export function AssetDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["asset", id], queryFn: () => api<Asset>(`/api/assets/${id}`) });
  const a = q.data;
  if (q.isLoading) return <Loading rows={10} />;
  if (q.error || !a) return <div className="p-4"><ErrorBanner error={q.error ?? "Asset not found"} /></div>;
  const d = a.data;
  const cert = d.certificate;
  const certDays = cert ? daysUntil(cert.validTo) : 0;

  return (
    <article className="animate-rise">
      <header className="sticky top-0 z-[2] border-b border-line bg-surface px-5 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-fg-3">
            <span>{titleCase(a.kind)}</span>
            <span aria-hidden>·</span>
            <StatusMark tone={STATUS_TONE[a.status]}>{a.status}</StatusMark>
          </div>
          <button aria-label="Close" onClick={onClose} className="rounded-xs p-1 text-fg-3 hover:bg-surface-3 hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        <h2 className="mt-1.5 font-mono text-[15px] font-medium break-all">{a.value}</h2>
        <p className="mt-0.5 text-xs text-fg-3">{STATUS_HELP[a.status]}</p>
      </header>
      <div className="space-y-5 px-5 py-4">
        <DefList
          items={[
            ["First seen", fmtDate(a.firstSeen)],
            ["Last seen", fmtDate(a.lastSeen)],
            ["Sources", [...new Set(a.sources.map(sourceLabel))].join(", ") || "–"],
            ...(d.addresses?.length ? ([["Addresses", <Mono key="a">{d.addresses.join(", ")}</Mono>]] as [string, React.ReactNode][]) : []),
            ...(d.blockedAddresses?.length ? ([["Not probed", <span key="b" className="text-warn">{d.blockedAddresses.join(", ")} is non-public; excluded by policy</span>]] as [string, React.ReactNode][]) : []),
          ]}
        />

        {d.records && Object.values(d.records).some((v) => v.length) && (
          <Section title="DNS records">
            <table className="w-full font-mono text-[12px]">
              <tbody>
                {Object.entries(d.records)
                  .filter(([, v]) => v.length)
                  .flatMap(([type, values]) =>
                    values.map((v, i) => (
                      <tr key={`${type}-${v}`} className="border-b border-line/60 last:border-b-0">
                        <td className="w-16 py-1 align-top text-fg-3">{i === 0 ? type : ""}</td>
                        <td className="py-1 break-all text-fg-2">{v}</td>
                      </tr>
                    )),
                  )}
              </tbody>
            </table>
          </Section>
        )}

        {d.http && (d.http.https || d.http.http) && (
          <Section title="HTTP endpoints" meta={d.http.catchAll ? "catch-all responses detected" : undefined}>
            <div className="divide-y divide-line/60 rounded-sm border border-line">
              {[d.http.https, d.http.http].filter((e): e is NonNullable<typeof e> => !!e).map((e) => (
                <div key={e.url} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Mono className="break-all text-fg-2">{e.url}</Mono>
                    <Mono className={clsx("tnum", e.status < 400 ? "text-ok" : "text-warn")}>{e.status}</Mono>
                  </div>
                  {e.finalUrl !== e.url && <Mono className="block text-[11px] text-fg-3">→ {e.finalUrl}</Mono>}
                  {(e.title || e.server) && (
                    <div className="mt-0.5 text-[11px] text-fg-3">
                      {e.title && <>“{e.title}”</>} {e.server && <Mono className="text-[11px]">{e.server}</Mono>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {d.technologies && d.technologies.length > 0 && (
          <Section title="Technologies" meta="evidence-based">
            <table className="w-full text-[12px]">
              <tbody>
                {d.technologies.map((t) => (
                  <tr key={t.name} className="border-b border-line/60 last:border-b-0">
                    <td className="py-1.5 pr-2 font-medium">
                      {t.name} {t.version && <Mono className="text-fg-3">{t.version}</Mono>}
                    </td>
                    <td className="py-1.5 pr-2 text-fg-3">{t.category}</td>
                    <td className="py-1.5 pr-2 text-fg-3">{t.confidence}</td>
                    <td className="py-1.5 text-right">
                      <Mono className="text-[11px] text-fg-3">{t.evidence}</Mono>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {cert && (
          <Section title="TLS certificate" meta={certDays < 0 ? "expired" : `${certDays} days left`}>
            <DefList
              items={[
                ["Subject", cert.subject],
                ["Issuer", cert.issuer],
                ["Valid", `${fmtDate(cert.validFrom)} → ${fmtDate(cert.validTo)}`],
                ["SANs", <Mono key="s">{cert.sans.join(", ")}</Mono>],
                ["Chain", cert.trusted ? <span key="t" className="text-ok">Trusted</span> : <span key="t" className="text-warn">Untrusted ({cert.trustError ?? "unknown"})</span>],
                ["Hostname", cert.hostnameMatches ? "Matches" : <span key="h" className="text-warn">Mismatch</span>],
                ["Protocol", cert.protocol ?? "–"],
                ...(cert.keyType ? ([["Key", `${cert.keyType}${cert.keyBits ? ` · ${cert.keyBits} bits` : ""}`]] as [string, string][]) : []),
                ...(d.legacyProtocols?.length ? ([["Legacy TLS", <span key="l" className="text-warn">{d.legacyProtocols.join(", ")} accepted</span>]] as [string, React.ReactNode][]) : []),
                ["SHA-256", <Mono key="f" className="text-[11px] break-all text-fg-3">{cert.fingerprint256}</Mono>],
              ]}
            />
          </Section>
        )}

        {a.kind === "service" && d.port && (
          <Section title="Service">
            <DefList
              items={[
                ["Port", <Mono key="p">tcp/{d.port}</Mono>],
                ["Service", d.service ?? "unknown"],
                ...(d.product ? ([["Product", d.product]] as [string, string][]) : []),
                ...(d.banner ? ([["Banner", <Mono key="b" className="text-[11px]">{d.banner}</Mono>]] as [string, React.ReactNode][]) : []),
                ...(d.address ? ([["Address", <Mono key="a">{d.address}</Mono>]] as [string, React.ReactNode][]) : []),
              ]}
            />
          </Section>
        )}

        {d.relations && d.relations.filter((r) => r.type !== "resolves_to").length > 0 && (
          <Section title="Relationships">
            <ul className="space-y-0.5 font-mono text-[12px]">
              {d.relations
                .filter((r) => r.type !== "resolves_to")
                .map((r) => (
                  <li key={`${r.type}-${r.target}`} className="text-fg-2">
                    <span className="inline-block w-14 text-fg-3">{r.type}</span>→ {r.target}
                  </li>
                ))}
            </ul>
          </Section>
        )}

        <Section title="Findings" meta={`${a.findings?.length ?? 0} total`}>
          {a.findings?.length ? (
            <ul className="divide-y divide-line/60 rounded-sm border border-line">
              {a.findings.map((f) => (
                <li key={f.id}>
                  <Link to={`/findings?id=${f.id}&status=all`} className="grid grid-cols-[72px_1fr_auto] items-center gap-2 px-3 py-1.5 hover:bg-surface-2">
                    <SeverityMeter severity={f.severity} />
                    <span className="truncate text-[13px]">{f.title}</span>
                    <FindingStatusMark status={f.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-fg-3">No findings on this asset.</p>
          )}
        </Section>
      </div>
    </article>
  );
}
