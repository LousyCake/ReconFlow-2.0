import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Badge, Button, Card, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Spinner, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { fmtDate, splitList } from "../lib/format";
import { useScopes } from "../lib/hooks";
import type { Scope } from "../lib/types";

export function ScopesPage() {
  const [params, setParams] = useSearchParams();
  const scopes = useScopes();
  const [editing, setEditing] = useState<Scope | "new" | null>(params.get("new") === "1" ? "new" : null);
  const [deleting, setDeleting] = useState<Scope | null>(null);
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (id: string) => api(`/api/scopes/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries();
    },
  });

  const close = () => {
    setEditing(null);
    if (params.get("new")) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Scopes"
        subtitle="ReconFlow refuses to contact anything outside a declared scope."
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            New scope
          </Button>
        }
      />
      {scopes.isLoading ? (
        <Spinner />
      ) : scopes.error ? (
        <ErrorBanner error={scopes.error} />
      ) : scopes.data!.length === 0 ? (
        <Card>
          <Empty title="No scopes yet">Create a scope for domains you own or have written permission to assess.</Empty>
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {scopes.data!.map((s) => (
            <Card
              key={s.id}
              title={s.name}
              actions={
                <>
                  <Link to={`/scans?new=1&scope=${s.id}`}>
                    <Button size="sm" variant="primary">
                      Scan
                    </Button>
                  </Link>
                  <Button size="sm" onClick={() => setEditing(s)}>
                    Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleting(s)}>
                    Delete
                  </Button>
                </>
              }
            >
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap gap-1">
                  {s.rootDomains.map((d) => (
                    <Badge key={d} tone="accent">
                      {d}
                    </Badge>
                  ))}
                </div>
                {s.excludedHosts.length > 0 && <p className="text-xs text-fg-muted">Excluded: {s.excludedHosts.join(", ")}</p>}
                {s.allowedCidrs.length > 0 && <p className="text-xs text-warn">Private ranges allowlisted: {s.allowedCidrs.join(", ")}</p>}
                <p className="text-xs text-fg-muted">HTTP ports: {s.httpPorts.join(", ")}</p>
                <p className="rounded border border-line bg-panel-2 p-2 text-xs text-fg-muted">
                  <span className="font-medium text-fg">Authorization:</span> {s.authorizationNote}
                  <span className="mt-1 block text-fg-dim">Confirmed {fmtDate(s.authorizedAt)}</span>
                </p>
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <ScopeForm scope={editing === "new" ? null : editing} onClose={close} />}
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete scope "${deleting?.name}"?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
              Delete scope and its data
            </Button>
          </>
        }
      >
        <ErrorBanner error={del.error} />
        <p className="text-sm text-fg-muted">This permanently deletes the scope with all of its scans, assets and findings. Consider exporting reports first.</p>
      </Modal>
    </>
  );
}

function ScopeForm({ scope, onClose }: { scope: Scope | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(scope?.name ?? "");
  const [domains, setDomains] = useState(scope?.rootDomains.join("\n") ?? "");
  const [excluded, setExcluded] = useState(scope?.excludedHosts.join("\n") ?? "");
  const [cidrs, setCidrs] = useState(scope?.allowedCidrs.join("\n") ?? "");
  const [ports, setPorts] = useState(scope?.httpPorts.join(", ") ?? "80, 443");
  const [note, setNote] = useState(scope?.authorizationNote ?? "");
  const [confirmed, setConfirmed] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      api<Scope>(scope ? `/api/scopes/${scope.id}` : "/api/scopes", {
        method: scope ? "PUT" : "POST",
        body: {
          name,
          rootDomains: splitList(domains),
          excludedHosts: splitList(excluded),
          allowedCidrs: splitList(cidrs),
          httpPorts: splitList(ports).map(Number),
          authorizationNote: note,
          authorizationConfirmed: confirmed,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["scopes"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={scope ? "Edit scope" : "New scope"}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!confirmed || !name || !domains.trim() || note.trim().length < 10} onClick={() => save.mutate()}>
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
          <Field label="Root domains" hint="One per line. Subdomains are included automatically.">
            <Textarea rows={4} value={domains} onChange={(e) => setDomains(e.target.value)} className="font-mono text-xs" placeholder="example.com" />
          </Field>
          <Field label="Excluded hosts" hint="Hosts inside the domains that must never be touched.">
            <Textarea rows={4} value={excluded} onChange={(e) => setExcluded(e.target.value)} className="font-mono text-xs" placeholder="payments.example.com" />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Allowlisted private ranges (optional)" hint="Only for lab networks you own, e.g. 192.168.56.0/24. Cloud metadata ranges can never be allowed.">
            <Textarea rows={2} value={cidrs} onChange={(e) => setCidrs(e.target.value)} className="font-mono text-xs" />
          </Field>
          <Field label="HTTP ports" hint="Ports HTTP/TLS checks may use.">
            <Input value={ports} onChange={(e) => setPorts(e.target.value)} className="font-mono text-xs" />
          </Field>
        </div>
        <Field label="Authorization statement" hint="Who authorized this assessment, and any reference (ticket, contract, email). Stored with every report.">
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
        </Field>
        <label className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/5 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>I own these assets or have explicit written permission to assess them, and I accept responsibility for this scope.</span>
        </label>
      </div>
    </Modal>
  );
}
