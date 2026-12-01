import { Socket } from "node:net";
import type { FindingInput, Severity } from "../model/types.js";
import { excerpt } from "../model/redact.js";
import { GuardError } from "../net/errors.js";
import { resolveAndValidate, systemResolver, type Resolver } from "../net/resolve.js";
import { assertHostInScope, type NormalizedScope } from "../net/scope.js";
import { mapLimit } from "../util/concurrency.js";

/** Conservative default list: common services whose exposure matters. */
export const DEFAULT_PORTS = [
  21, 22, 23, 25, 53, 80, 110, 143, 443, 445, 465, 587, 993, 995, 1433, 1521, 2375, 3306, 3389, 5432, 5900, 6379, 8080, 8443,
  9200, 11211, 27017,
];
export const MAX_PORTS_PER_HOST = 100;

export interface PortResult {
  port: number;
  state: "open" | "closed" | "filtered";
  service?: string;
  banner?: string;
  product?: string;
}

const SERVICE_NAMES: Record<number, string> = {
  21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 80: "http", 110: "pop3", 143: "imap", 443: "https",
  445: "smb", 465: "smtps", 587: "submission", 993: "imaps", 995: "pop3s", 1433: "mssql", 1521: "oracle",
  2375: "docker-api", 3306: "mysql", 3389: "rdp", 5432: "postgresql", 5900: "vnc", 6379: "redis", 8080: "http-alt",
  8443: "https-alt", 9200: "elasticsearch", 11211: "memcached", 27017: "mongodb",
};

/** Identify a service from a banner the server sends unprompted. No payloads are sent. */
export function identifyBanner(banner: string): { service?: string; product?: string } {
  let m: RegExpExecArray | null;
  if ((m = /^SSH-[\d.]+-([^\s\r\n]+)/.exec(banner))) return { service: "ssh", product: m[1]! };
  if (/^220[ -].*\bFTP\b/i.test(banner) || /^220[ -].*(FileZilla|vsFTPd|ProFTPD|Pure-FTPd)/i.test(banner)) {
    return { service: "ftp", product: /(FileZilla Server[\w .]*|vsFTPd [\d.]+|ProFTPD [\d.]+|Pure-FTPd)/i.exec(banner)?.[1] ?? "ftp" };
  }
  if (/^220[ -].*(SMTP|ESMTP|Postfix|Exim|Microsoft ESMTP)/i.test(banner)) {
    return { service: "smtp", product: /(Postfix|Exim [\d.]+|Microsoft ESMTP MAIL Service|Sendmail[\w .]*)/i.exec(banner)?.[1] ?? "smtp" };
  }
  if (/^\+OK/.test(banner)) return { service: "pop3" };
  if (/^\* OK.*IMAP/i.test(banner)) return { service: "imap" };
  if ((m = /^.\x00\x00\x00\x0a([\d.]+[\w.-]*)\x00/s.exec(banner))) return { service: "mysql", product: `MySQL ${m[1]}` };
  if (/^RFB \d{3}\.\d{3}/.test(banner)) return { service: "vnc" };
  return {};
}

export function tcpProbe(
  address: string,
  port: number,
  opts: { timeoutMs?: number; bannerMs?: number; signal?: AbortSignal } = {},
): Promise<PortResult> {
  const { timeoutMs = 2500, bannerMs = 1500, signal } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new GuardError("CANCELLED", "Operation cancelled"));
    const socket = new Socket();
    let settled = false;
    let connected = false;
    const chunks: Buffer[] = [];
    const finish = (r: PortResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(r);
    };
    const open = () => {
      const raw = Buffer.concat(chunks).subarray(0, 512).toString("latin1");
      const id = raw ? identifyBanner(raw) : {};
      finish({
        port,
        state: "open",
        service: id.service ?? SERVICE_NAMES[port] ?? "unknown",
        ...(raw ? { banner: excerpt(raw.replace(/[\r\n]+/g, " ").trim(), 120) } : {}),
        ...(id.product ? { product: id.product } : {}),
      });
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => (connected ? open() : finish({ port, state: "filtered" })));
    socket.on("error", (err: NodeJS.ErrnoException) =>
      connected ? open() : finish({ port, state: err.code === "ECONNREFUSED" ? "closed" : "filtered" }),
    );
    socket.on("data", (d) => {
      chunks.push(d);
      if (Buffer.concat(chunks).length >= 256) open();
    });
    socket.on("close", () => connected && open());
    signal?.addEventListener("abort", () => finish({ port, state: "filtered" }), { once: true });
    socket.connect(port, address, () => {
      connected = true;
      socket.setTimeout(bannerMs);
    });
  });
}

export interface PortScanOptions {
  scope: NormalizedScope;
  ports?: number[];
  concurrency?: number;
  timeoutMs?: number;
  resolver?: Resolver;
  signal?: AbortSignal;
}

/** TCP connect scan of one in-scope host at its validated address only. */
export async function scanPorts(host: string, opts: PortScanOptions): Promise<{ address: string; results: PortResult[] }> {
  const { scope, ports = DEFAULT_PORTS, concurrency = 8, resolver = systemResolver, signal } = opts;
  assertHostInScope(host, scope);
  const unique = [...new Set(ports)];
  if (unique.length > MAX_PORTS_PER_HOST) throw new GuardError("BLOCKED_PORT", `At most ${MAX_PORTS_PER_HOST} ports per host`);
  if (unique.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) throw new GuardError("BLOCKED_PORT", "Invalid port");
  const { addresses } = await resolveAndValidate(host, { allowedCidrs: scope.allowedCidrs }, resolver);
  const address = addresses[0]!.address;
  const results = await mapLimit(
    unique,
    concurrency,
    (p) => tcpProbe(address, p, { ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}), ...(signal ? { signal } : {}) }),
    signal,
  );
  return { address, results };
}

const RISKY: Record<number, { severity: Severity; title: string; why: string }> = {
  23: { severity: "high", title: "Telnet exposed", why: "Telnet sends credentials in cleartext." },
  21: { severity: "medium", title: "FTP exposed", why: "FTP sends credentials in cleartext and is a common brute-force target." },
  445: { severity: "high", title: "SMB exposed to the internet", why: "SMB has a long history of wormable vulnerabilities and should not be internet-facing." },
  3389: { severity: "high", title: "RDP exposed to the internet", why: "RDP is a top initial-access vector (brute force, credential stuffing, RCE bugs)." },
  5900: { severity: "high", title: "VNC exposed to the internet", why: "VNC is frequently deployed with weak or no authentication." },
  2375: { severity: "critical", title: "Docker Engine API port exposed", why: "Port 2375 is the unencrypted Docker API; if unauthenticated it grants root on the host." },
  3306: { severity: "high", title: "MySQL exposed to the internet", why: "Databases should only be reachable from application hosts." },
  5432: { severity: "high", title: "PostgreSQL exposed to the internet", why: "Databases should only be reachable from application hosts." },
  1433: { severity: "high", title: "MS SQL Server exposed to the internet", why: "Databases should only be reachable from application hosts." },
  1521: { severity: "high", title: "Oracle listener exposed to the internet", why: "Databases should only be reachable from application hosts." },
  27017: { severity: "high", title: "MongoDB exposed to the internet", why: "Exposed MongoDB instances are routinely wiped or ransomed." },
  6379: { severity: "high", title: "Redis exposed to the internet", why: "Redis often runs without authentication and can lead to code execution." },
  9200: { severity: "high", title: "Elasticsearch exposed to the internet", why: "Exposed clusters are a leading cause of data leaks." },
  11211: { severity: "medium", title: "Memcached exposed to the internet", why: "Memcached can leak cached data and be abused for amplification." },
};

export function portFindings(host: string, address: string, results: PortResult[]): FindingInput[] {
  return results
    .filter((r) => r.state === "open" && RISKY[r.port])
    .map((r) => {
      const risk = RISKY[r.port]!;
      return {
        checkId: "port.risky-service-exposed",
        location: `tcp/${r.port}`,
        title: `${risk.title} (tcp/${r.port})`,
        severity: risk.severity,
        // An open port proves reachability, not that the service is vulnerable or unauthenticated.
        confidence: "firm" as const,
        asset: `${host}:${r.port}`,
        detectionMethod: "TCP connect scan",
        description: `${risk.why} ReconFlow confirmed the port accepts connections; it did not attempt authentication.`,
        remediation: "Restrict access with a firewall/security group to known source IPs or a VPN, or disable the service.",
        evidence: { summary: `${address}:${r.port} open${r.product ? ` (${r.product})` : r.banner ? ` banner: ${r.banner}` : ""}` },
      };
    });
}
