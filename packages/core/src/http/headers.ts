import type { FindingInput } from "../model/types.js";
import type { SafeFetchResult } from "../net/safe-fetch.js";

type Headers = SafeFetchResult["headers"];

export const header = (h: Headers, name: string): string | undefined => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v.join(", ") : v;
};
const headerList = (h: Headers, name: string): string[] => {
  const v = h[name.toLowerCase()];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
};

const isHtml = (h: Headers) => /text\/html|application\/xhtml/i.test(header(h, "content-type") ?? "");

/**
 * Security-header and cookie analysis for one HTTPS (or HTTP-only) response.
 * Severities are deliberately conservative: a missing header is a hardening gap, not a vulnerability.
 */
export function analyzeHeaders(asset: string, res: SafeFetchResult, isHttps: boolean): FindingInput[] {
  const out: FindingInput[] = [];
  const h = res.headers;
  const base = { asset, confidence: "confirmed" as const, detectionMethod: `HTTP ${res.status} response headers from ${res.finalUrl}` };
  const add = (f: Omit<FindingInput, "asset" | "confidence" | "detectionMethod">) => out.push({ ...base, ...f });

  if (isHttps) {
    const hsts = header(h, "strict-transport-security");
    if (!hsts) {
      add({
        checkId: "http.hsts-missing",
        title: "HSTS header missing",
        severity: "low",
        description: "Without Strict-Transport-Security, browsers may be downgraded to HTTP by an active network attacker.",
        remediation: "Send `Strict-Transport-Security: max-age=31536000; includeSubDomains` on HTTPS responses.",
        evidence: { summary: "No Strict-Transport-Security header" },
        references: ["https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Strict_Transport_Security_Cheat_Sheet.html"],
      });
    } else {
      const age = Number(/max-age\s*=\s*"?(\d+)/i.exec(hsts)?.[1] ?? 0);
      if (age < 15552000) {
        add({
          checkId: "http.hsts-short",
          title: "HSTS max-age shorter than 180 days",
          severity: "info",
          description: "A short HSTS lifetime reduces downgrade protection between visits.",
          remediation: "Use max-age of at least 15552000 (180 days); 31536000 is common.",
          evidence: { summary: `Strict-Transport-Security: ${hsts}` },
        });
      }
    }
  }

  if (isHtml(h)) {
    const csp = header(h, "content-security-policy");
    if (!csp) {
      add({
        checkId: "http.csp-missing",
        title: "Content-Security-Policy missing",
        severity: "low",
        description: "No CSP is set on an HTML response; a CSP limits the impact of XSS.",
        remediation: "Define a Content-Security-Policy, starting from `default-src 'self'` and tightening per page.",
        evidence: { summary: "No Content-Security-Policy header on HTML response" },
      });
    }
    const framing = header(h, "x-frame-options") || /frame-ancestors/i.test(csp ?? "");
    if (!framing) {
      add({
        checkId: "http.clickjacking-protection-missing",
        title: "No clickjacking protection",
        severity: "low",
        description: "Neither X-Frame-Options nor CSP frame-ancestors is set, so the page can be framed by other sites.",
        remediation: "Send `Content-Security-Policy: frame-ancestors 'self'` (or X-Frame-Options: DENY).",
        evidence: { summary: "No X-Frame-Options or frame-ancestors directive" },
      });
    }
  }

  if ((header(h, "x-content-type-options") ?? "").toLowerCase() !== "nosniff") {
    add({
      checkId: "http.nosniff-missing",
      title: "X-Content-Type-Options: nosniff missing",
      severity: "info",
      description: "Browsers may MIME-sniff responses, which can turn uploads into executable content.",
      remediation: "Send `X-Content-Type-Options: nosniff`.",
      evidence: { summary: `X-Content-Type-Options: ${header(h, "x-content-type-options") ?? "(absent)"}` },
    });
  }

  for (const name of ["server", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version"]) {
    const v = header(h, name);
    if (v && /\d+\.\d+/.test(v)) {
      add({
        checkId: "http.version-disclosure",
        location: name,
        title: `Software version disclosed in ${name} header`,
        severity: "info",
        description: "Exact version strings help attackers match known vulnerabilities. This is informational; it does not imply the version is vulnerable.",
        remediation: `Remove or genericize the ${name} header.`,
        evidence: { summary: `${name}: ${v}` },
      });
    }
  }

  if (isHttps) {
    for (const cookie of headerList(h, "set-cookie")) {
      const name = cookie.split("=")[0]?.trim() ?? "?";
      const attrs = cookie.toLowerCase();
      const missing = [
        !/;\s*secure\b/.test(attrs) && "Secure",
        !/;\s*httponly\b/.test(attrs) && "HttpOnly",
        !/;\s*samesite=/.test(attrs) && "SameSite",
      ].filter(Boolean) as string[];
      if (missing.length) {
        add({
          checkId: "http.cookie-flags",
          location: `cookie:${name}`,
          title: `Cookie "${name}" missing ${missing.join(", ")}`,
          severity: missing.includes("Secure") ? "low" : "info",
          confidence: "firm",
          description: "Cookie attributes protect against interception (Secure), script access (HttpOnly) and cross-site sending (SameSite). Not every cookie is sensitive; review whether this one is.",
          remediation: `Set ${missing.join(", ")} on the cookie where appropriate.`,
          evidence: { summary: `Set-Cookie: ${name}=[value omitted]; missing ${missing.join(", ")}` },
        } as FindingInput);
      }
    }
  }
  return out;
}
