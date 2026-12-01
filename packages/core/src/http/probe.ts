import { randomBytes } from "node:crypto";
import type { FindingInput } from "../model/types.js";
import { GuardError } from "../net/errors.js";
import { safeFetch, type SafeFetchOptions, type SafeFetchResult } from "../net/safe-fetch.js";
import { analyzeHeaders, header } from "./headers.js";
import { detectCatchAll, detectErrorDisclosure, runExposureChecks } from "./exposure.js";
import { fingerprint, type Technology } from "./fingerprint.js";

export interface EndpointSummary {
  url: string;
  finalUrl: string;
  status: number;
  title?: string;
  server?: string;
  redirects: number;
}

export interface HttpProfile {
  host: string;
  https: EndpointSummary | null;
  http: EndpointSummary | null;
  /** HTTPS answered, but only with certificate verification disabled. */
  httpsCertificateInvalid: boolean;
  catchAll: boolean;
  technologies: Technology[];
  findings: FindingInput[];
  errors: string[];
}

export interface ProbeOptions extends Omit<SafeFetchOptions, "method"> {
  exposureChecks?: boolean;
  /** Non-default ports (must also be in scope.allowedPorts). */
  ports?: { http?: number; https?: number };
}

const origin = (scheme: "http" | "https", host: string, port: number) =>
  `${scheme}://${host}${(scheme === "http" && port === 80) || (scheme === "https" && port === 443) ? "" : `:${port}`}`;

const TLS_ERR = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME|unable to get|certificate/i;

const summarize = (url: string, r: SafeFetchResult): EndpointSummary => {
  const title = /<title[^>]*>([^<]{0,200})<\/title>/i.exec(r.body.toString("utf8"))?.[1]?.trim();
  const server = header(r.headers, "server");
  return {
    url,
    finalUrl: r.finalUrl,
    status: r.status,
    redirects: r.redirects.length,
    ...(title ? { title } : {}),
    ...(server ? { server: server.slice(0, 120) } : {}),
  };
};

const scopeAllows = (o: SafeFetchOptions, port: number) => o.scope.allowedPorts.has(port);

async function attempt(url: string, opts: SafeFetchOptions): Promise<{ res?: SafeFetchResult; error?: unknown }> {
  try {
    return { res: await safeFetch(url, opts) };
  } catch (error) {
    if (error instanceof GuardError && error.code === "CANCELLED") throw error;
    return { error };
  }
}

/** Probe http:// and https:// on the default ports for one in-scope host. */
export async function probeHttp(host: string, opts: ProbeOptions): Promise<HttpProfile> {
  const { exposureChecks = true, ports = {}, ...fetchOpts } = opts;
  const httpsBase = origin("https", host, ports.https ?? 443);
  const httpBase = origin("http", host, ports.http ?? 80);
  const profile: HttpProfile = {
    host,
    https: null,
    http: null,
    httpsCertificateInvalid: false,
    catchAll: false,
    technologies: [],
    findings: [],
    errors: [],
  };

  const httpsAllowed = scopeAllows(fetchOpts, ports.https ?? 443);
  const httpAllowed = scopeAllows(fetchOpts, ports.http ?? 80);
  let https: Awaited<ReturnType<typeof attempt>> = httpsAllowed ? await attempt(`${httpsBase}/`, fetchOpts) : {};
  if (!https.res && https.error && TLS_ERR.test(String((https.error as Error).message) + String((https.error as { code?: string }).code))) {
    const retry = await attempt(`${httpsBase}/`, { ...fetchOpts, insecureTls: true });
    if (retry.res) {
      https = retry;
      profile.httpsCertificateInvalid = true;
    }
  }
  const http: Awaited<ReturnType<typeof attempt>> = httpAllowed ? await attempt(`${httpBase}/`, fetchOpts) : {};
  if (https.error && !https.res) profile.errors.push(`https: ${(https.error as Error).message}`);
  if (http.error && !http.res) profile.errors.push(`http: ${(http.error as Error).message}`);

  if (https.res) profile.https = summarize(`${httpsBase}/`, https.res);
  if (http.res) profile.http = summarize(`${httpBase}/`, http.res);

  const primary = https.res ?? http.res;
  if (!primary) return profile;

  const base = { asset: host, confidence: "confirmed" as const };
  if (http.res && !https.res) {
    profile.findings.push({
      ...base,
      checkId: "http.no-https",
      title: "Site served over plain HTTP only",
      severity: "medium",
      confidence: "firm",
      detectionMethod: "HTTP responded; HTTPS on port 443 did not",
      description: "Traffic, including credentials and session cookies, can be read and modified in transit.",
      remediation: "Enable HTTPS with a trusted certificate and redirect all HTTP traffic to it.",
      evidence: { summary: `${httpBase}/ -> ${http.res.status}; https failed: ${profile.errors.find((e) => e.startsWith("https")) ?? "no response"}` },
    });
  } else if (http.res && https.res && new URL(http.res.finalUrl).protocol !== "https:") {
    profile.findings.push({
      ...base,
      checkId: "http.no-https-redirect",
      title: "HTTP does not redirect to HTTPS",
      severity: "low",
      detectionMethod: "Followed http:// redirects",
      description: "Users who type the bare domain or follow http:// links stay on an unencrypted connection.",
      remediation: "Return a 301 redirect from HTTP to HTTPS for all paths, and enable HSTS.",
      evidence: { summary: `${httpBase}/ ended at ${http.res.finalUrl} (HTTP ${http.res.status})` },
    });
  }

  profile.findings.push(...analyzeHeaders(host, primary, primary === https.res));
  profile.technologies = fingerprint(primary);

  const tlsOpts = { ...fetchOpts, ...(profile.httpsCertificateInvalid && primary === https.res ? { insecureTls: true } : {}) };
  const baseUrl = primary === https.res ? httpsBase : httpBase;

  const rootErr = detectErrorDisclosure(host, primary);
  if (rootErr) profile.findings.push(rootErr);
  const notFound = await attempt(`${baseUrl}/rf-missing-${randomBytes(4).toString("hex")}`, { ...tlsOpts, maxRedirects: 0 });
  if (notFound.res) {
    const e = detectErrorDisclosure(host, notFound.res);
    if (e && !rootErr) profile.findings.push(e);
  }

  if (exposureChecks) {
    const catchAll = await detectCatchAll(baseUrl, tlsOpts);
    profile.catchAll = catchAll.catchAll;
    profile.findings.push(...(await runExposureChecks(host, baseUrl, tlsOpts, catchAll)));
  }
  return profile;
}
