import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, Card, ErrorBanner, Field, Input, PageHeader, Pagination, Spinner, Td, Th, Toggle } from "../components/ui";
import { api, setCsrfToken } from "../lib/api";
import { fmtDate } from "../lib/format";
import { useSettings } from "../lib/hooks";
import type { AuditEntry, Modules, Settings } from "../lib/types";

const MODULE_LABELS: Record<keyof Modules, string> = { passive: "Certificate Transparency", bruteforce: "DNS wordlist", http: "HTTP checks", tls: "TLS inspection", ports: "TCP port scan" };

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <DefaultsCard />
        <PasswordCard />
      </div>
      <div className="mt-4">
        <AuditCard />
      </div>
    </>
  );
}

function DefaultsCard() {
  const qc = useQueryClient();
  const q = useSettings();
  const [form, setForm] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (s: Settings) => api<Settings>("/api/settings", { method: "PUT", body: s }),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
  });
  if (!form) return <Card title="Scan defaults">{q.error ? <ErrorBanner error={q.error} /> : <Spinner />}</Card>;
  return (
    <Card title="Scan defaults">
      <div className="space-y-3">
        <ErrorBanner error={save.error} />
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(MODULE_LABELS) as (keyof Modules)[]).map((k) => (
            <Toggle key={k} label={MODULE_LABELS[k]} checked={form.defaultModules[k]} onChange={(v) => setForm({ ...form, defaultModules: { ...form.defaultModules, [k]: v } })} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Concurrency">
            <Input type="number" min={1} max={20} value={form.defaultConcurrency} onChange={(e) => setForm({ ...form, defaultConcurrency: Number(e.target.value) })} />
          </Field>
          <Field label="Timeout (seconds)">
            <Input type="number" min={1} max={60} value={form.defaultTimeoutMs / 1000} onChange={(e) => setForm({ ...form, defaultTimeoutMs: Number(e.target.value) * 1000 })} />
          </Field>
        </div>
        <Field label="Report author" hint="Shown on PDF and JSON reports.">
          <Input value={form.reportAuthor} maxLength={100} onChange={(e) => setForm({ ...form, reportAuthor: e.target.value })} />
        </Field>
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(form)}>
          {saved ? "Saved" : "Save defaults"}
        </Button>
      </div>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const change = useMutation({
    mutationFn: () => api<{ csrfToken: string }>("/api/auth/password", { method: "POST", body: { currentPassword: current, newPassword: next } }),
    onSuccess: (r) => {
      setCsrfToken(r.csrfToken);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    },
  });
  const mismatch = confirm.length > 0 && confirm !== next;
  return (
    <Card title="Change password">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setDone(false);
          if (!mismatch) change.mutate();
        }}
      >
        <ErrorBanner error={change.error} />
        {done && <p className="text-sm text-ok">Password changed. Other sessions were signed out.</p>}
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </Field>
        <Field label="New password" hint="At least 12 characters.">
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={12} />
        </Field>
        <Field label="Confirm new password" error={mismatch ? "Passwords do not match" : undefined}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" loading={change.isPending} disabled={mismatch}>
          Change password
        </Button>
      </form>
    </Card>
  );
}

function AuditCard() {
  const LIMIT = 25;
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ["audit", offset], queryFn: () => api<{ total: number; items: AuditEntry[] }>(`/api/audit?limit=${LIMIT}&offset=${offset}`), placeholderData: (p) => p });
  const rows = q.data?.items ?? [];
  return (
    <Card title="Audit log" padded={false}>
      {q.isLoading ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <Th>Time</Th>
                <Th>Action</Th>
                <Th>Target</Th>
                <Th>Source IP</Th>
                <Th>Details</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-fg-muted">{fmtDate(r.at)}</Td>
                  <Td className="font-mono text-xs">{r.action}</Td>
                  <Td className="max-w-[200px] truncate font-mono text-xs text-fg-muted">{r.target ?? "-"}</Td>
                  <Td className="font-mono text-xs text-fg-muted">{r.ip ?? "-"}</Td>
                  <Td className="max-w-[320px] truncate font-mono text-[11px] text-fg-dim">{Object.keys(r.details).length ? JSON.stringify(r.details) : ""}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorBanner error={q.error} />
      <Pagination total={q.data?.total ?? 0} limit={LIMIT} offset={offset} onChange={setOffset} />
    </Card>
  );
}
