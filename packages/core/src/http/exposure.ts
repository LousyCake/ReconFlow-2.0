import { createHash, randomBytes } from "node:crypto";
import type { FindingInput, Severity } from "../model/types.js";
import { excerpt } from "../model/redact.js";
import { safeFetch, type SafeFetchOptions, type SafeFetchResult } from "../net/safe-fetch.js";
import { header } from "./headers.js";

interface ExposureCheck {
  id: string;
  path: string;
  title: string;
  severity: Severity;
  /** Must positively identify the artifact from content; status 200 alone is never enough. */
  validate: (res: SafeFetchResult, text: string) => boolean;
  /** Evidence builder; must not include secret values. */
  evidence?: (text: string) => string;
  description: string;
  remediation: string;
}

const notHtml = (res: SafeFetchResult) => !/html/i.test(header(res.headers, "content-type") ?? "");
const startsWithBytes = (buf: Buffer, bytes: number[]) => bytes.every((b, i) => buf[i] === b);

const envKeys = (text: string) =>
  [...text.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,63})\s*=/gm)].map((m) => m[1]!);

export const EXPOSURE_CHECKS: ExposureCheck[] = [
  {
    id: "exposure.git",
    path: "/.git/HEAD",
    title: "Git repository metadata exposed",
    severity: "high",
    validate: (_r, t) => /^(ref: refs\/[\w./-]+|[0-9a-f]{40})\s*$/.test(t.trim()),
    evidence: (t) => `/.git/HEAD: ${t.trim().slice(0, 60)}`,
    description: "The .git directory is web-accessible. Attackers can usually reconstruct source code, history and any secrets ever committed.",
    remediation: "Block access to /.git (and other dot-directories) in the web server and remove the directory from the web root.",
  },
  {
    id: "exposure.git",
    path: "/.git/config",
    title: "Git repository metadata exposed",
    severity: "high",
    validate: (r, t) => notHtml(r) && /^\s*\[core\]/m.test(t),
    evidence: () => "/.git/config contains a [core] section",
    description: "The .git directory is web-accessible. Attackers can usually reconstruct source code, history and any secrets ever committed.",
    remediation: "Block access to /.git in the web server and remove the directory from the web root.",
  },
  {
    id: "exposure.env-file",
    path: "/.env",
    title: "Environment file (.env) exposed",
    severity: "high",
    validate: (r, t) => notHtml(r) && envKeys(t).length >= 2,
    evidence: (t) => `Variable names (values not stored): ${[...new Set(envKeys(t))].slice(0, 15).join(", ")}`,
    description: "A .env file is publicly readable. These files typically contain database passwords, API keys and signing secrets.",
    remediation: "Remove the file from the web root, block dotfiles, and rotate every credential it contained.",
  },
  {
    id: "exposure.sql-dump",
    path: "/backup.sql",
    title: "Database dump exposed",
    severity: "high",
    validate: (r, t) => notHtml(r) && /(-- MySQL dump|PostgreSQL database dump|CREATE TABLE|INSERT INTO)/i.test(t),
    evidence: () => "SQL dump markers present (content not stored)",
    description: "A database export is publicly downloadable.",
    remediation: "Remove backups from the web root and store them in access-controlled storage.",
  },
  {
    id: "exposure.backup-archive",
    path: "/backup.zip",
    title: "Backup archive exposed",
    severity: "high",
    validate: (r) => notHtml(r) && startsWithBytes(r.body, [0x50, 0x4b, 0x03, 0x04]),
    evidence: () => "ZIP signature (PK\\x03\\x04) at offset 0 (content not stored)",
    description: "An archive named like a backup is publicly downloadable and may contain source code or data.",
    remediation: "Remove the archive from the web root.",
  },
  {
    id: "exposure.phpinfo",
    path: "/phpinfo.php",
    title: "phpinfo() page exposed",
    severity: "medium",
    validate: (_r, t) => /phpinfo\(\)/i.test(t) && /PHP Version/i.test(t),
    evidence: (t) => `PHP Version ${/PHP Version\s*([\d.]+)/i.exec(t)?.[1] ?? "?"} page`,
    description: "phpinfo() discloses configuration, paths, loaded modules and sometimes environment variables.",
    remediation: "Delete the file.",
  },
  {
    id: "exposure.server-status",
    path: "/server-status",
    title: "Apache server-status page exposed",
    severity: "medium",
    validate: (_r, t) => /Apache Server Status for/i.test(t),
    evidence: () => "Apache Server Status page",
    description: "mod_status reveals client IPs, requested URLs and server internals.",
    remediation: "Restrict /server-status to localhost or an admin network.",
  },
  {
    id: "exposure.spring-actuator",
    path: "/actuator/env",
    title: "Spring Boot actuator env endpoint exposed",
    severity: "high",
    validate: (_r, t) => /"propertySources"\s*:/.test(t),
    evidence: () => "JSON with propertySources (values not stored)",
    description: "The actuator env endpoint exposes configuration properties, often including credentials.",
    remediation: "Disable or authenticate actuator endpoints (management.endpoints.web.exposure.include).",
  },
  {
    id: "exposure.ds-store",
    path: "/.DS_Store",
    title: ".DS_Store file exposed",
    severity: "low",
    validate: (r) => startsWithBytes(r.body, [0x00, 0x00, 0x00, 0x01, 0x42, 0x75, 0x64, 0x31]),
    evidence: () => "Bud1 signature: file names in the directory can be enumerated",
    description: "macOS folder metadata reveals file names in the directory.",
    remediation: "Delete .DS_Store files from the web root and block dotfiles.",
  },
];

export interface CatchAllProfile {
  catchAll: boolean;
  status?: number;
  signature?: string;
}

const signatureOf = (res: SafeFetchResult) =>
  createHash("sha256")
    .update(res.body.toString("utf8").replace(/\d+/g, "0").replace(/\s+/g, " "))
    .digest("hex");

/** Request a path that cannot exist; a 200 means the server answers everything (SPA/catch-all). */
export async function detectCatchAll(baseUrl: string, fetchOpts: SafeFetchOptions): Promise<CatchAllProfile> {
  try {
    const res = await safeFetch(`${baseUrl}/rf-${randomBytes(8).toString("hex")}`, { ...fetchOpts, maxRedirects: 0 });
    if (res.status >= 200 && res.status < 300) {
      return { catchAll: true, status: res.status, signature: signatureOf(res) };
    }
    return { catchAll: false, status: res.status };
  } catch {
    return { catchAll: false };
  }
}

export async function runExposureChecks(
  asset: string,
  baseUrl: string,
  fetchOpts: SafeFetchOptions,
  catchAll: CatchAllProfile,
  checks: ExposureCheck[] = EXPOSURE_CHECKS,
): Promise<FindingInput[]> {
  const out: FindingInput[] = [];
  for (const check of checks) {
    if (fetchOpts.signal?.aborted) break;
    let res: SafeFetchResult;
    try {
      res = await safeFetch(`${baseUrl}${check.path}`, { ...fetchOpts, maxRedirects: 0, maxBodyBytes: 16 * 1024 });
    } catch (err) {
      if ((err as { code?: string }).code === "CANCELLED") throw err;
      continue; // redirects (e.g. to login) and errors are not exposures
    }
    if (res.status !== 200) continue;
    if (catchAll.catchAll && catchAll.signature === signatureOf(res)) continue;
    const text = res.body.toString("utf8");
    if (!check.validate(res, text)) continue;
    out.push({
      checkId: check.id,
      location: check.path,
      title: check.title,
      severity: check.severity,
      confidence: "confirmed",
      asset,
      detectionMethod: `GET ${check.path} returned 200 and content matched the ${check.id} signature`,
      description: check.description,
      remediation: check.remediation,
      evidence: {
        summary: check.evidence ? check.evidence(text) : `${check.path} accessible`,
        request: `GET ${baseUrl}${check.path}`,
        response: `HTTP ${res.status}, ${res.body.length}${res.bodyTruncated ? "+" : ""} bytes, content-type ${header(res.headers, "content-type") ?? "?"}`,
      },
    });
  }
  return out;
}

const ERROR_SIGNATURES: [RegExp, string][] = [
  [/Traceback \(most recent call last\)/, "Python traceback"],
  [/You're seeing this error because you have <code>DEBUG = True<\/code>/, "Django debug page"],
  [/Whoops! There was an error|Illuminate\\[A-Za-z\\]+Exception/, "Laravel debug page"],
  [/<b>(?:Fatal error|Warning|Parse error)<\/b>:.+ on line <b>\d+<\/b>/, "PHP error with file path"],
  [/\bat [\w$.<>]+ \((?:\/|[A-Z]:\\)[^)]+:\d+:\d+\)/, "Node.js stack trace"],
  [/\bjava\.lang\.[A-Za-z]+(?:Exception|Error)\b[\s\S]{0,200}\bat [\w$.]+\(/, "Java stack trace"],
  [/Server Error in '\/' Application\.|<title>Runtime Error<\/title>/, "ASP.NET error page"],
  [/SQLSTATE\[\w+\]|You have an error in your SQL syntax/, "SQL error message"],
];

export function detectErrorDisclosure(asset: string, res: SafeFetchResult): FindingInput | null {
  const text = res.body.toString("utf8");
  for (const [re, label] of ERROR_SIGNATURES) {
    const m = re.exec(text);
    if (!m) continue;
    return {
      checkId: "http.error-disclosure",
      location: new URL(res.finalUrl).pathname,
      title: `Verbose error disclosure (${label})`,
      severity: "medium",
      confidence: "firm",
      asset,
      detectionMethod: `Error signature in HTTP ${res.status} response body`,
      description: "Detailed errors reveal file paths, framework versions, queries or code, which helps attackers craft exploits.",
      remediation: "Disable debug mode in production and return generic error pages; log details server-side.",
      evidence: { summary: excerpt(m[0], 200), request: `GET ${res.finalUrl}` },
    };
  }
  return null;
}
