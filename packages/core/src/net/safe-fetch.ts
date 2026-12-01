import { isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { Agent, request } from "undici";
import { GuardError } from "./errors.js";
import { checkAddress } from "./ip-policy.js";
import { resolveAndValidate, systemResolver, type ResolvedAddress, type Resolver } from "./resolve.js";
import { assertHostInScope, type NormalizedScope } from "./scope.js";

export interface SafeFetchOptions {
  scope: NormalizedScope;
  method?: "GET" | "HEAD";
  maxRedirects?: number;
  /** Overall budget for the whole request chain. */
  timeoutMs?: number;
  /** Bytes of body retained for evidence; the rest is discarded unread. */
  maxBodyBytes?: number;
  resolver?: Resolver;
  userAgent?: string;
  /** External cancellation (e.g. operator cancelled the scan). */
  signal?: AbortSignal;
  extraHeaders?: Record<string, string>;
  /**
   * Skip certificate verification. Only for analysing a host whose certificate problem has
   * already been recorded by the TLS inspector; never used to make trust decisions.
   */
  insecureTls?: boolean;
}

export interface RedirectHop {
  url: string;
  status: number;
  address: string;
}

export interface SafeFetchResult {
  url: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  /** Truncated body prefix; never the full body. */
  body: Buffer;
  bodyTruncated: boolean;
  remoteAddress: string;
  redirects: RedirectHop[];
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** A lookup() that ignores the requested name and returns the pre-validated address. */
function pinnedLookup(pinned: ResolvedAddress): LookupFunction {
  return ((_hostname: string, options: { all?: boolean } | undefined, callback: Function) => {
    if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
    else callback(null, pinned.address, pinned.family);
  }) as unknown as LookupFunction;
}

interface ValidatedUrl {
  url: URL;
  pinned: ResolvedAddress;
}

async function validateUrl(
  raw: string,
  scope: NormalizedScope,
  resolver: Resolver,
): Promise<ValidatedUrl> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new GuardError("INVALID_TARGET", "Malformed URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GuardError("BLOCKED_SCHEME", `Scheme not allowed: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new GuardError("INVALID_TARGET", "URLs with embedded credentials are not allowed");
  }
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!scope.allowedPorts.has(port)) {
    throw new GuardError("BLOCKED_PORT", `Port ${port} is not in the authorized scope`);
  }

  // WHATWG URL already canonicalizes numeric hosts (e.g. 0x7f.1 -> 127.0.0.1).
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) {
    const verdict = checkAddress(host, { allowedCidrs: scope.allowedCidrs });
    if (!verdict.allowed) throw new GuardError("BLOCKED_ADDRESS", `${host}: ${verdict.reason}`);
    if (!verdict.matchedAllowlist) {
      throw new GuardError("OUT_OF_SCOPE", "IP-literal URLs are only allowed inside allowlisted ranges");
    }
    return { url, pinned: { address: host, family: isIP(host) === 6 ? 6 : 4 } };
  }

  assertHostInScope(host, scope);
  const resolution = await resolveAndValidate(host, { allowedCidrs: scope.allowedCidrs }, resolver);
  return { url, pinned: resolution.addresses[0]! };
}

/**
 * SSRF-hardened HTTP client for scanner modules.
 * - Every hop: scheme, port, scope and every resolved address are validated.
 * - The socket connects to the validated IP only (no second DNS lookup => no rebinding window).
 * - Redirects are followed manually and re-validated; TLS still verifies the hostname.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const {
    scope,
    method = "GET",
    maxRedirects = 5,
    timeoutMs = 10_000,
    maxBodyBytes = 64 * 1024,
    resolver = systemResolver,
    userAgent = "ReconFlow/0.1 (authorized security assessment)",
    signal: external,
    extraHeaders = {},
  } = options;

  if (external?.aborted) throw new GuardError("CANCELLED", "Operation cancelled");
  const signal = external
    ? AbortSignal.any([AbortSignal.timeout(timeoutMs), external])
    : AbortSignal.timeout(timeoutMs);
  const redirects: RedirectHop[] = [];
  // Each URL is validated (and resolved) exactly once; the result is reused to connect.
  let validated = await validateUrl(rawUrl, scope, resolver);

  for (;;) {
    const { url, pinned } = validated;
    const agent = new Agent({
      connect: {
        lookup: pinnedLookup(pinned),
        timeout: Math.min(timeoutMs, 5_000),
        rejectUnauthorized: !options.insecureTls,
      },
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
    });

    try {
      const res = await request(url, {
        method,
        dispatcher: agent,
        signal,
        headers: { ...extraHeaders, "user-agent": userAgent, accept: "*/*" },
      });

      if (REDIRECT_STATUSES.has(res.statusCode)) {
        await res.body.dump();
        const location = res.headers["location"];
        const loc = Array.isArray(location) ? location[0] : location;
        if (!loc) {
          return finish(rawUrl, url, res.statusCode, res.headers, Buffer.alloc(0), false, pinned, redirects);
        }
        redirects.push({ url: url.toString(), status: res.statusCode, address: pinned.address });
        if (redirects.length > maxRedirects) {
          throw new GuardError("TOO_MANY_REDIRECTS", `Exceeded ${maxRedirects} redirects`);
        }
        let next: string;
        try {
          next = new URL(loc, url).toString();
        } catch {
          throw new GuardError("REDIRECT_BLOCKED", "Redirect to a malformed URL");
        }
        try {
          validated = await validateUrl(next, scope, resolver);
        } catch (err) {
          if (err instanceof GuardError) {
            throw new GuardError("REDIRECT_BLOCKED", `Redirect refused: ${err.message}`, { cause: err });
          }
          throw err;
        }
        continue;
      }

      const { body, truncated } = await readCapped(res.body, method === "HEAD" ? 0 : maxBodyBytes);
      return finish(rawUrl, url, res.statusCode, res.headers, body, truncated, pinned, redirects);
    } catch (err) {
      if (err instanceof GuardError) throw err;
      if (external?.aborted) throw new GuardError("CANCELLED", "Operation cancelled", { cause: err });
      if (signal.aborted || (err as { name?: string })?.name === "AbortError") {
        throw new GuardError("TIMEOUT", `Request timed out after ${timeoutMs} ms`, { cause: err });
      }
      throw err;
    } finally {
      await agent.destroy().catch(() => undefined);
    }
  }
}

async function readCapped(
  body: AsyncIterable<Buffer> & { destroy: () => void },
  max: number,
): Promise<{ body: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let size = 0;
  if (max === 0) {
    body.destroy();
    return { body: Buffer.alloc(0), truncated: false };
  }
  for await (const chunk of body) {
    const remaining = max - size;
    if (chunk.length >= remaining) {
      chunks.push(chunk.subarray(0, remaining));
      body.destroy();
      return { body: Buffer.concat(chunks), truncated: true };
    }
    chunks.push(chunk);
    size += chunk.length;
  }
  return { body: Buffer.concat(chunks), truncated: false };
}

function finish(
  requested: string,
  url: URL,
  status: number,
  headers: Record<string, string | string[] | undefined>,
  body: Buffer,
  bodyTruncated: boolean,
  pinned: ResolvedAddress,
  redirects: RedirectHop[],
): SafeFetchResult {
  return {
    url: requested,
    finalUrl: url.toString(),
    status,
    headers,
    body,
    bodyTruncated,
    remoteAddress: pinned.address,
    redirects,
  };
}
