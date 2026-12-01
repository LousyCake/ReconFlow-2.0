import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Link } from "react-router";
import { Card, Empty, ErrorBanner, PageHeader, SeverityBadge, Spinner, Td, Th } from "../components/ui";
import { api } from "../lib/api";
import { fmtDate } from "../lib/format";
import { SEVERITIES, type Scan } from "../lib/types";

export function ReportsPage() {
  const scans = useQuery({ queryKey: ["scans", { status: "completed" }], queryFn: () => api<Scan[]>("/api/scans?status=completed&limit=100") });
  return (
    <>
      <PageHeader title="Reports" subtitle="Each report contains scope, authorization, methodology, findings with redacted evidence, assets and limitations." />
      <Card padded={false}>
        {scans.isLoading ? (
          <Spinner />
        ) : scans.error ? (
          <div className="p-4">
            <ErrorBanner error={scans.error} />
          </div>
        ) : scans.data!.length === 0 ? (
          <Empty title="No completed scans">Reports become available once a scan completes.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Scope</Th>
                  <Th>Completed</Th>
                  <Th>Findings</Th>
                  <Th className="text-right">Download</Th>
                </tr>
              </thead>
              <tbody>
                {scans.data!.map((s) => (
                  <tr key={s.id} className="hover:bg-raised/40">
                    <Td>
                      <Link to={`/scans/${s.id}`} className="font-medium hover:underline">
                        {s.scopeName}
                      </Link>
                      <span className="block font-mono text-[11px] text-fg-dim">{s.id.slice(0, 8)}</span>
                    </Td>
                    <Td className="text-fg-muted">{fmtDate(s.finishedAt)}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {SEVERITIES.filter((sev) => (s.stats.bySeverity?.[sev] ?? 0) > 0).map((sev) => (
                          <span key={sev} className="flex items-center gap-1">
                            <SeverityBadge severity={sev} />
                            <span className="tabular text-xs">{s.stats.bySeverity![sev]}</span>
                          </span>
                        ))}
                        {!s.stats.findings && <span className="text-xs text-fg-dim">none</span>}
                      </div>
                    </Td>
                    <Td className="text-right">
                      <div className="inline-flex gap-1.5">
                        {(["pdf", "json", "csv"] as const).map((f) => (
                          <a key={f} href={`/api/reports/scans/${s.id}?format=${f}`} download className="inline-flex h-7 items-center gap-1 rounded-md border border-line-strong bg-raised px-2.5 text-xs hover:border-fg-dim">
                            <Download className="size-3" /> {f.toUpperCase()}
                          </a>
                        ))}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
