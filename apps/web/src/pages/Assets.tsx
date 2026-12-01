import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Link, useSearchParams } from "react-router";
import { Badge, Card, Drawer, Empty, ErrorBanner, Input, KV, PageHeader, Pagination, Select, SeverityBadge, Spinner, Td, Th } from "../components/ui";
import { api, qs } from "../lib/api";
import { fmtDate, fmtRelative, titleCase } from "../lib/format";
import { useScopes } from "../lib/hooks";
import type { Asset, AssetStatus } from "../lib/types";

const LIMIT = 50;
const STATUS_TONE: Record<AssetStatus, "ok" | "accent" | "neutral" | "warn"> = { verified: "ok", resolved: "accent", discovered: "neutral", inferred: "warn" };
const STATUS_HELP: Record<AssetStatus, string> = {
  verified: "A service responded",
  resolved: "Has DNS records",
  discovered: "Seen in a source but not resolving",
  inferred: "Only explained by wildcard DNS",
};

export function AssetsPage() {
  const [params, setParams] = useSearchParams();
  const scopeId = params.get("scopeId") ?? "";
  const kind = params.get("kind") ?? "";
  const status = params.get("status") ?? "";
  const search = params.get("q") ?? "";
  const offset = Number(params.get("offset") ?? 0);
  const selected = params.get("id");
  const scopes = useScopes();

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
    if (!("offset" in changes)) next.delete("offset");
    setParams(next, { replace: true });
  };

  const list = useQuery({
    queryKey: ["assets", { scopeId, kind, status, search, offset }],
    queryFn: () => api<{ total: number; items: Asset[] }>(`/api/assets${qs({ scopeId, kind, status, q: search, limit: LIMIT, offset })}`),
    placeholderData: (p) => p,
  });

  return (
    <>
      <PageHeader title="Assets" subtitle="Everything discovered inside your authorized scopes." />
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Select aria-label="Scope" value={scopeId} onChange={(e) => update({ scopeId: e.target.value })} className="w-44">
            <option value="">All scopes</option>
            {scopes.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Kind" value={kind} onChange={(e) => update({ kind: e.target.value })} className="w-36">
            <option value="">All kinds</option>
            <option value="domain">Domains</option>
            <option value="subdomain">Subdomains</option>
            <option value="service">Services</option>
          </Select>
          <Select aria-label="Status" value={status} onChange={(e) => update({ status: e.target.value })} className="w-36">
            <option value="">Any status</option>
            {(Object.keys(STATUS_TONE) as AssetStatus[]).map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
          <Input aria-label="Search" placeholder="Search hostname…" defaultValue={search} onKeyDown={(e) => e.key === "Enter" && update({ q: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== search && update({ q: e.target.value })} className="w-64" />
        </div>
        {list.isLoading ? (
          <Spinner />
        ) : list.error ? (
          <div className="p-4">
            <ErrorBanner error={list.error} />
          </div>
        ) : list.data!.items.length === 0 ? (
          <Empty title="No assets yet">Run a scan against a scope to populate the inventory.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Asset</Th>
                  <Th>Kind</Th>
                  <Th>Status</Th>
                  <Th>Addresses / service</Th>
                  <Th>Technologies</Th>
                  <Th className="text-right">Open findings</Th>
                  <Th className="text-right">Last seen</Th>
                </tr>
              </thead>
              <tbody>
                {list.data!.items.map((a) => (
                  <tr key={a.id} onClick={() => update({ id: a.id, offset: String(offset) })} className={clsx("cursor-pointer hover:bg-raised/50", selected === a.id && "bg-raised/70")}>
                    <Td className="font-mono text-xs">{a.value}</Td>
                    <Td className="text-fg-muted">{a.kind}</Td>
                    <Td>
                      <span title={STATUS_HELP[a.status]}>
                        <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge>
                      </span>
                    </Td>
                    <Td className="max-w-[220px] truncate font-mono text-xs text-fg-muted">
                      {a.kind === "service" ? `${a.data.service ?? ""} ${a.data.product ?? ""}` : (a.data.addresses ?? []).join(", ") || "-"}
                    </Td>
                    <Td>
                      <div className="flex max-w-[260px] flex-wrap gap-1">
                        {(a.data.technologies ?? []).slice(0, 4).map((t) => (
                          <Badge key={t.name}>
                            {t.name}
                            {t.version ? ` ${t.version}` : ""}
                          </Badge>
                        ))}
                      </div>
                    </Td>
                    <Td className={clsx("tabular text-right", (a.openFindings ?? 0) > 0 && "font-semibold text-sev-high")}>{a.openFindings ?? 0}</Td>
                    <Td className="text-right text-fg-muted">{fmtRelative(a.lastSeen)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pagination total={list.data.total} limit={LIMIT} offset={offset} onChange={(o) => update({ offset: String(o) })} />}
      </Card>
      {selected && <AssetDrawer id={selected} onClose={() => update({ id: null, offset: String(offset) })} />}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-fg-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function AssetDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["asset", id], queryFn: () => api<Asset>(`/api/assets/${id}`) });
  const a = q.data;
  const d = a?.data;
  return (
    <Drawer
      open
      onClose={onClose}
      title={
        a ? (
          <div>
            <p className="text-xs text-fg-muted">{titleCase(a.kind)}</p>
            <h2 className="font-mono text-base font-semibold break-all">{a.value}</h2>
          </div>
        ) : (
          "Asset"
        )
      }
    >
      {q.isLoading && <Spinner />}
      <ErrorBanner error={q.error} />
      {a && d && (
        <div className="space-y-5">
          <dl className="rounded-md border border-line p-3">
            <KV k="Status">
              <Badge tone={STATUS_TONE[a.status]}>{a.status}</Badge> <span className="ml-1 text-xs text-fg-muted">{STATUS_HELP[a.status]}</span>
            </KV>
            <KV k="Sources">{a.sources.join(", ") || "-"}</KV>
            <KV k="First seen">{fmtDate(a.firstSeen)}</KV>
            <KV k="Last seen">{fmtDate(a.lastSeen)}</KV>
            {d.blockedAddresses && d.blockedAddresses.length > 0 && (
              <KV k="Not probed">
                <span className="text-warn">Resolves to non-public addresses ({d.blockedAddresses.join(", ")}); excluded from active checks by policy.</span>
              </KV>
            )}
          </dl>

          {d.records && (
            <Section title="DNS records">
              <dl className="rounded-md border border-line p-3 font-mono text-xs">
                {Object.entries(d.records)
                  .filter(([, v]) => v.length)
                  .map(([type, values]) => (
                    <KV key={type} k={type}>
                      {values.map((v) => (
                        <div key={v} className="break-all">
                          {v}
                        </div>
                      ))}
                    </KV>
                  ))}
              </dl>
            </Section>
          )}

          {d.http && (
            <Section title="HTTP">
              <div className="space-y-2">
                {[d.http.https, d.http.http].filter(Boolean).map((e) => (
                  <div key={e!.url} className="rounded-md border border-line p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs break-all">{e!.url}</code>
                      <Badge tone={e!.status < 400 ? "ok" : "warn"}>{e!.status}</Badge>
                    </div>
                    {e!.finalUrl !== e!.url && <p className="mt-1 text-xs text-fg-muted">→ {e!.finalUrl}</p>}
                    {e!.title && <p className="mt-1 text-xs text-fg-muted">Title: {e!.title}</p>}
                    {e!.server && <p className="text-xs text-fg-muted">Server: {e!.server}</p>}
                  </div>
                ))}
                {d.http.catchAll && <p className="text-xs text-fg-muted">Catch-all responses detected: exposure checks were compared against the catch-all baseline.</p>}
              </div>
            </Section>
          )}

          {d.technologies && d.technologies.length > 0 && (
            <Section title="Technologies">
              <table className="w-full text-sm">
                <tbody>
                  {d.technologies.map((t) => (
                    <tr key={t.name} className="border-b border-line/60">
                      <td className="py-1.5 pr-2 font-medium">
                        {t.name}
                        {t.version && <span className="ml-1 text-fg-muted">{t.version}</span>}
                      </td>
                      <td className="py-1.5 pr-2 text-xs text-fg-muted">{t.category}</td>
                      <td className="py-1.5 pr-2 text-xs">{t.confidence}</td>
                      <td className="py-1.5 font-mono text-[11px] text-fg-dim">{t.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {d.certificate && (
            <Section title="TLS certificate">
              <dl className="rounded-md border border-line p-3 text-xs">
                <KV k="Subject">{d.certificate.subject}</KV>
                <KV k="Issuer">{d.certificate.issuer}</KV>
                <KV k="Valid">
                  {fmtDate(d.certificate.validFrom)} → {fmtDate(d.certificate.validTo)}
                </KV>
                <KV k="SANs">{d.certificate.sans.join(", ")}</KV>
                <KV k="Trusted">{d.certificate.trusted ? "Yes" : `No (${d.certificate.trustError ?? "unknown"})`}</KV>
                <KV k="Hostname match">{d.certificate.hostnameMatches ? "Yes" : "No"}</KV>
                <KV k="Protocol">{d.certificate.protocol ?? "-"}</KV>
                {d.certificate.keyType && <KV k="Key">{`${d.certificate.keyType}${d.certificate.keyBits ? ` ${d.certificate.keyBits} bits` : ""}`}</KV>}
                {d.legacyProtocols && d.legacyProtocols.length > 0 && <KV k="Legacy protocols">{d.legacyProtocols.join(", ")}</KV>}
                <KV k="SHA-256">
                  <span className="font-mono break-all">{d.certificate.fingerprint256}</span>
                </KV>
              </dl>
            </Section>
          )}

          {a.kind === "service" && d.port && (
            <Section title="Service">
              <dl className="rounded-md border border-line p-3 text-xs">
                <KV k="Port">tcp/{d.port}</KV>
                <KV k="Service">{d.service ?? "unknown"}</KV>
                {d.product && <KV k="Product">{d.product}</KV>}
                {d.banner && <KV k="Banner"><code className="font-mono">{d.banner}</code></KV>}
                {d.address && <KV k="Address">{d.address}</KV>}
              </dl>
            </Section>
          )}

          {d.relations && d.relations.length > 0 && (
            <Section title="Relationships">
              <ul className="space-y-1 font-mono text-xs">
                {d.relations.map((r) => (
                  <li key={`${r.type}-${r.target}`}>
                    <span className="text-fg-dim">{r.type}</span> → {r.target}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title={`Findings (${a.findings?.length ?? 0})`}>
            {a.findings?.length ? (
              <ul className="divide-y divide-line/60 rounded-md border border-line">
                {a.findings.map((f) => (
                  <li key={f.id}>
                    <Link to={`/findings?id=${f.id}&status=all`} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-raised/50">
                      <SeverityBadge severity={f.severity} />
                      <span className="flex-1 truncate">{f.title}</span>
                      <span className="text-xs text-fg-dim">{f.status}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-fg-muted">No findings for this asset.</p>
            )}
          </Section>
        </div>
      )}
    </Drawer>
  );
}
