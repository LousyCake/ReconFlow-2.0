import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { Button, Empty, ErrorBanner, Field, Input, Loading, Mono, OptionRow, PageHeader, Pagination, Table, Td, Th, Time, useToast } from "../components/ui";
import { api, setCsrfToken } from "../lib/api";
import { describeAction } from "../lib/format";
import { useSettings } from "../lib/hooks";
import type { AuditEntry, Modules, Settings } from "../lib/types";

const MODULE_LABELS: Record<keyof Modules, [string, string]> = {
  passive: ["Certificate Transparency", "Passive subdomain discovery via crt.sh"],
  bruteforce: ["DNS wordlist", "Resolve common hostnames"],
  http: ["HTTP exposure checks", "Headers, redirects, validated sensitive files"],
  tls: ["TLS inspection", "Certificates and protocol versions"],
  ports: ["TCP port scan", "Opt-in connect scan"],
};

const SECTIONS = [
  ["defaults", "Scan defaults"],
  ["security", "Account security"],
  ["audit", "Audit log"],
] as const;

export function SettingsPage() {
  const [active, setActive] = useState<string>(window.location.hash.replace("#", "") || "defaults");
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Settings" context="Local instance configuration" />
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="border-r border-line px-3 py-4">
          <ul className="space-y-px">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  onClick={() => setActive(id)}
                  aria-current={active === id ? "true" : undefined}
                  className={clsx("block rounded-sm px-2.5 py-1.5 text-[13px]", active === id ? "bg-surface-2 text-fg" : "text-fg-2 hover:text-fg")}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-h-0 space-y-10 overflow-y-auto px-6 py-5">
          <section id="defaults" className="max-w-3xl scroll-mt-4">
            <SectionHead title="Scan defaults" note="Pre-filled in the New scan dialog. Each scan can still override them." />
            <DefaultsForm />
          </section>
          <section id="security" className="max-w-xl scroll-mt-4">
            <SectionHead title="Account security" note="Changing the password signs out every other session." />
            <PasswordForm />
          </section>
          <section id="audit" className="scroll-mt-4">
            <SectionHead title="Audit log" note="Security-relevant actions: sign-ins, scope changes, scans, triage decisions and exports." />
            <AuditLog />
          </section>
        </div>
      </div>
    </div>
  );
}

const SectionHead = ({ title, note }: { title: string; note: string }) => (
  <header className="mb-3 border-b border-line pb-2">
    <h2 className="text-[14px] font-semibold">{title}</h2>
    <p className="text-xs text-fg-3">{note}</p>
  </header>
);

function DefaultsForm() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSettings();
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (s: Settings) => api<Settings>("/api/settings", { method: "PUT", body: s }),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      toast({ tone: "ok", text: "Scan defaults saved" });
    },
  });
  if (!form) return q.error ? <ErrorBanner error={q.error} /> : <Loading rows={4} />;
  const dirty = JSON.stringify(form) !== JSON.stringify(q.data);
  return (
    <div className="space-y-4">
      <ErrorBanner error={save.error} />
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-fg-2">Modules enabled by default</legend>
        <div className="grid divide-y divide-line/60 rounded-sm border border-line sm:grid-cols-2 sm:divide-y-0">
          {(Object.keys(MODULE_LABELS) as (keyof Modules)[]).map((k) => (
            <OptionRow key={k} label={MODULE_LABELS[k][0]} description={MODULE_LABELS[k][1]} checked={form.defaultModules[k]} onChange={(v) => setForm({ ...form, defaultModules: { ...form.defaultModules, [k]: v } })} />
          ))}
        </div>
      </fieldset>
      <div className="grid max-w-xl grid-cols-3 gap-3">
        <Field label="Concurrency" hint="1–20 hosts">
          <Input type="number" min={1} max={20} value={form.defaultConcurrency} onChange={(e) => setForm({ ...form, defaultConcurrency: Number(e.target.value) })} />
        </Field>
        <Field label="Timeout (s)" hint="1–60">
          <Input type="number" min={1} max={60} value={form.defaultTimeoutMs / 1000} onChange={(e) => setForm({ ...form, defaultTimeoutMs: Number(e.target.value) * 1000 })} />
        </Field>
        <Field label="Report author" hint="On report covers">
          <Input value={form.reportAuthor} maxLength={100} onChange={(e) => setForm({ ...form, reportAuthor: e.target.value })} />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button variant="primary" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(form)}>
          Save defaults
        </Button>
        {dirty && (
          <button type="button" className="text-xs text-fg-3 hover:text-fg" onClick={() => q.data && setForm(q.data)}>
            Discard changes
          </button>
        )}
      </div>
    </div>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const change = useMutation({
    mutationFn: () => api<{ csrfToken: string }>("/api/auth/password", { method: "POST", body: { currentPassword: current, newPassword: next } }),
    onSuccess: (r) => {
      setCsrfToken(r.csrfToken);
      setCurrent("");
      setNext("");
      setConfirm("");
      toast({ tone: "ok", text: "Password changed. Other sessions were signed out." });
    },
  });
  const mismatch = confirm.length > 0 && confirm !== next;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!mismatch) change.mutate();
      }}
    >
      <ErrorBanner error={change.error} />
      <Field label="Current password">
        <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="New password" hint="At least 12 characters">
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={12} />
        </Field>
        <Field label="Confirm new password" error={mismatch ? "Passwords do not match" : undefined}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
      </div>
      <Button type="submit" variant="primary" loading={change.isPending} disabled={mismatch || !current || next.length < 12}>
        Change password
      </Button>
    </form>
  );
}

function AuditLog() {
  const LIMIT = 25;
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ["audit", offset], queryFn: () => api<{ total: number; items: AuditEntry[] }>(`/api/audit?limit=${LIMIT}&offset=${offset}`), placeholderData: (p) => p });
  if (q.isLoading) return <Loading rows={5} />;
  if (q.error) return <ErrorBanner error={q.error} />;
  if (!q.data!.items.length) return <Empty compact title="No events recorded yet" />;
  return (
    <div className="rounded-md border border-line bg-surface">
      <Table>
        <thead>
          <tr>
            <Th className="w-[120px]">When</Th>
            <Th>Event</Th>
            <Th>Target</Th>
            <Th>Details</Th>
            <Th className="w-[120px]">Source</Th>
          </tr>
        </thead>
        <tbody>
          {q.data!.items.map((r) => (
            <tr key={r.id}>
              <Td className="text-xs text-fg-3">
                <Time iso={r.at} />
              </Td>
              <Td>
                <div className={clsx("text-[13px]", r.action === "auth.login_failed" && "text-warn")}>{describeAction(r.action)}</div>
                <Mono className="text-[11px] text-fg-3">{r.action}</Mono>
              </Td>
              <Td className="max-w-[160px]">
                <Mono className="block truncate text-[11px] text-fg-3" title={r.target ?? undefined}>
                  {r.target ?? "–"}
                </Mono>
              </Td>
              <Td className="max-w-[360px]">
                <Mono className="block truncate text-[11px] text-fg-3" title={JSON.stringify(r.details)}>
                  {Object.keys(r.details).length ? Object.entries(r.details).map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" ") : ""}
                </Mono>
              </Td>
              <Td>
                <Mono className="text-[11px] text-fg-3">{r.ip ?? "–"}</Mono>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pagination total={q.data!.total} limit={LIMIT} offset={offset} onChange={setOffset} />
    </div>
  );
}
