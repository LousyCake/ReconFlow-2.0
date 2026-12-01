import { checkServerIdentity, connect, type PeerCertificate, type TLSSocket } from "node:tls";
import type { FindingInput } from "../model/types.js";
import { GuardError } from "../net/errors.js";
import { resolveAndValidate, systemResolver, type Resolver } from "../net/resolve.js";
import { assertHostInScope, type NormalizedScope } from "../net/scope.js";

export interface CertificateInfo {
  subject: string;
  issuer: string;
  sans: string[];
  validFrom: string;
  validTo: string;
  serialNumber: string;
  fingerprint256: string;
  selfSigned: boolean;
  keyBits?: number;
  keyType?: string;
  /** Chain validates against the system trust store. */
  trusted: boolean;
  trustError?: string;
  hostnameMatches: boolean;
  protocol: string | null;
  cipher: string;
}

export interface TlsResult {
  host: string;
  port: number;
  address: string;
  certificate: CertificateInfo;
  legacyProtocols: string[];
  findings: FindingInput[];
}

export interface TlsOptions {
  scope: NormalizedScope;
  resolver?: Resolver;
  timeoutMs?: number;
  signal?: AbortSignal;
  now?: Date;
  checkLegacy?: boolean;
}

const dn = (o: Record<string, unknown> | undefined) =>
  o ? Object.entries(o).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("+") : String(v)}`).join(", ") : "";

function handshake(
  address: string,
  host: string,
  port: number,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  extra: Record<string, unknown> = {},
): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new GuardError("CANCELLED", "Operation cancelled"));
    const socket = connect({ host: address, port, servername: host, rejectUnauthorized: false, ...extra });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new GuardError("TIMEOUT", `TLS handshake timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    const onAbort = () => {
      socket.destroy();
      reject(new GuardError("CANCELLED", "Operation cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    socket.once("secureConnect", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
  });
}

export function describeCertificate(host: string, socket: TLSSocket): CertificateInfo {
  const cert = socket.getPeerCertificate(true) as PeerCertificate & { bits?: number; asn1Curve?: string; pubkey?: Buffer };
  if (!cert || !cert.raw) throw new Error("No certificate presented");
  const sans = (cert.subjectaltname ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("DNS:") || s.startsWith("IP Address:"))
    .map((s) => s.replace(/^DNS:|^IP Address:/, ""));
  const hostnameMatches = checkServerIdentity(host, cert) === undefined;
  const authErr = socket.authorizationError ? String(socket.authorizationError) : undefined;
  return {
    subject: dn(cert.subject as unknown as Record<string, unknown>),
    issuer: dn(cert.issuer as unknown as Record<string, unknown>),
    sans,
    validFrom: new Date(cert.valid_from).toISOString(),
    validTo: new Date(cert.valid_to).toISOString(),
    serialNumber: cert.serialNumber,
    fingerprint256: cert.fingerprint256,
    selfSigned: dn(cert.subject as unknown as Record<string, unknown>) === dn(cert.issuer as unknown as Record<string, unknown>),
    ...(cert.bits ? { keyBits: cert.bits } : {}),
    ...(cert.asn1Curve ? { keyType: `EC ${cert.asn1Curve}` } : cert.bits ? { keyType: "RSA" } : {}),
    trusted: socket.authorized,
    ...(authErr ? { trustError: authErr } : {}),
    hostnameMatches,
    protocol: socket.getProtocol(),
    cipher: socket.getCipher()?.name ?? "unknown",
  };
}

export async function inspectTls(host: string, port: number, opts: TlsOptions): Promise<TlsResult> {
  const { scope, resolver = systemResolver, timeoutMs = 8000, signal, checkLegacy = true } = opts;
  assertHostInScope(host, scope);
  if (!scope.allowedPorts.has(port)) throw new GuardError("BLOCKED_PORT", `Port ${port} is not in scope`);
  const { addresses } = await resolveAndValidate(host, { allowedCidrs: scope.allowedCidrs }, resolver);
  const address = addresses[0]!.address;

  const socket = await handshake(address, host, port, timeoutMs, signal);
  let certificate: CertificateInfo;
  try {
    certificate = describeCertificate(host, socket);
  } finally {
    socket.destroy();
  }

  const legacyProtocols: string[] = [];
  if (checkLegacy) {
    for (const version of ["TLSv1", "TLSv1.1"] as const) {
      try {
        const s = await handshake(address, host, port, Math.min(timeoutMs, 4000), signal, {
          minVersion: version,
          maxVersion: version,
          ciphers: "DEFAULT@SECLEVEL=0",
        });
        if (s.getProtocol() === version) legacyProtocols.push(version);
        s.destroy();
      } catch (err) {
        if (err instanceof GuardError && err.code === "CANCELLED") throw err;
        // handshake refused: protocol not supported (or not testable locally)
      }
    }
  }

  return {
    host,
    port,
    address,
    certificate,
    legacyProtocols,
    findings: tlsFindings(host, port, certificate, legacyProtocols, opts.now ?? new Date()),
  };
}

const TRUST_ERRORS = /SELF_SIGNED|UNABLE_TO_GET_ISSUER|UNABLE_TO_VERIFY_LEAF|CERT_UNTRUSTED|CERT_REVOKED|INVALID_CA|CERT_SIGNATURE_FAILURE/;

export function tlsFindings(
  host: string,
  port: number,
  c: CertificateInfo,
  legacy: string[],
  now: Date,
): FindingInput[] {
  const asset = `${host}:${port}`;
  const out: FindingInput[] = [];
  const base = { asset, confidence: "confirmed" as const, detectionMethod: "TLS handshake and certificate inspection" };
  const ev = { summary: `Subject ${c.subject}; issuer ${c.issuer}; valid ${c.validFrom.slice(0, 10)} to ${c.validTo.slice(0, 10)}`, data: { sans: c.sans, fingerprint256: c.fingerprint256 } };
  const days = (new Date(c.validTo).getTime() - now.getTime()) / 86_400_000;

  if (days < 0) {
    out.push({ ...base, checkId: "tls.cert-expired", title: "TLS certificate has expired", severity: "high", description: "Clients will reject the connection or users will be trained to click through warnings.", remediation: "Renew the certificate and automate renewal (e.g. ACME).", evidence: ev });
  } else if (days <= 14) {
    out.push({ ...base, checkId: "tls.cert-expiring", title: `TLS certificate expires in ${Math.ceil(days)} days`, severity: "medium", description: "The certificate will expire soon.", remediation: "Renew now and automate renewal.", evidence: ev });
  } else if (days <= 30) {
    out.push({ ...base, checkId: "tls.cert-expiring", title: `TLS certificate expires in ${Math.ceil(days)} days`, severity: "low", description: "The certificate will expire within 30 days.", remediation: "Schedule renewal and automate it.", evidence: ev });
  }
  if (new Date(c.validFrom) > now) {
    out.push({ ...base, checkId: "tls.cert-not-yet-valid", title: "TLS certificate is not yet valid", severity: "medium", description: "The certificate's validity period has not started.", remediation: "Check the issuing process and server clock.", evidence: ev });
  }
  if (!c.hostnameMatches) {
    out.push({ ...base, checkId: "tls.hostname-mismatch", title: "TLS certificate does not match hostname", severity: "medium", description: `The certificate is not valid for ${host}. Browsers will show an error.`, remediation: "Issue a certificate whose SAN list includes this hostname.", evidence: ev });
  }
  if (!c.trusted && c.trustError && TRUST_ERRORS.test(c.trustError)) {
    out.push({ ...base, checkId: "tls.untrusted-certificate", title: c.selfSigned ? "Self-signed TLS certificate" : "TLS certificate chain not trusted", severity: "medium", description: "The certificate does not chain to a publicly trusted CA, so clients cannot authenticate the server.", remediation: "Use a certificate from a trusted CA and serve the full intermediate chain.", evidence: { ...ev, summary: `${ev.summary}; verification error ${c.trustError}` } });
  }
  if (c.keyType === "RSA" && c.keyBits && c.keyBits < 2048) {
    out.push({ ...base, checkId: "tls.weak-key", title: `Weak RSA key (${c.keyBits} bits)`, severity: "medium", description: "RSA keys below 2048 bits are considered breakable.", remediation: "Reissue with RSA 2048+ or ECDSA P-256.", evidence: ev });
  }
  if (legacy.length) {
    out.push({ ...base, checkId: "tls.legacy-protocol", title: `Deprecated protocol accepted: ${legacy.join(", ")}`, severity: "medium", description: "TLS 1.0/1.1 are deprecated (RFC 8996) and lack modern protections.", remediation: "Disable TLS 1.0 and 1.1; support TLS 1.2 and 1.3 only.", evidence: { summary: `Handshake succeeded with ${legacy.join(", ")}` }, references: ["https://www.rfc-editor.org/rfc/rfc8996"] });
  }
  return out;
}
