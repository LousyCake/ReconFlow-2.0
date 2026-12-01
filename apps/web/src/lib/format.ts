export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "n/a";

export const fmtShortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "2-digit" }) : "n/a";

/** Compact label for scan points on a time axis: time-of-day when all on one day, else date. */
export const fmtStamp = (iso: string | null | undefined, sameDay: boolean) =>
  !iso ? "n/a" : sameDay ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : fmtShortDate(iso);

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtShortDate(iso);
}

export function fmtDuration(start: string | null, end: string | null): string {
  if (!start) return "–";
  const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export function daysUntil(iso: string): number {
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const splitList = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Host part of an asset identifier ("www.example.com:443" -> "www.example.com"). */
export const hostOf = (asset: string) => asset.split(":")[0] ?? asset;

const MODULE_LABEL: Record<string, string> = { http: "HTTP checks", tls: "TLS inspection", ports: "port scan" };
/** Note explaining which modules a scan diff could not compare. */
export const notComparedNote = (mods: string[] | undefined) =>
  mods?.length ? `Not compared: ${mods.map((m) => MODULE_LABEL[m] ?? m).join(", ")} (ran in only one of the two scans)` : null;

/** Human-readable audit action. */
export const describeAction = (action: string) =>
  ({
    "scan.create": "Started a scan",
    "scan.retry": "Re-ran a scan",
    "scan.cancel": "Cancelled a scan",
    "scan.delete": "Deleted a scan",
    "scope.create": "Created a scope",
    "scope.update": "Updated a scope",
    "scope.delete": "Deleted a scope",
    "finding.status": "Triaged a finding",
    "report.export": "Exported a report",
    "settings.update": "Changed scan defaults",
    "auth.login": "Signed in",
    "auth.logout": "Signed out",
    "auth.setup": "Created the operator account",
    "auth.password_changed": "Changed password",
    "auth.login_failed": "Failed sign-in attempt",
  })[action] ?? action;
