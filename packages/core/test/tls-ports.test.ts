import { createServer as createNetServer, type Server as NetServer } from "node:net";
import { createServer as createTlsServer, type Server as TlsServer } from "node:tls";
import type { AddressInfo } from "node:net";
import selfsigned from "selfsigned";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GuardError,
  identifyBanner,
  inspectTls,
  normalizeScope,
  portFindings,
  scanPorts,
  tlsFindings,
  type CertificateInfo,
} from "../src/index.js";

const resolver = async () => [{ address: "127.0.0.1", family: 4 as const }];
let tlsServer: TlsServer;
let sshLike: NetServer;
let tlsPort: number;
let sshPort: number;

beforeAll(async () => {
  // selfsigned 5: generate() is async and validity is set with notAfterDate (10 days keeps the cert "expiring soon").
  const pems = await selfsigned.generate([{ name: "commonName", value: "app.lab.example.com" }], {
    notAfterDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    keySize: 2048,
    algorithm: "sha256",
    extensions: [{ name: "subjectAltName", altNames: [{ type: 2, value: "app.lab.example.com" }] }],
  });
  tlsServer = createTlsServer({ key: pems.private, cert: pems.cert }, (s) => s.end());
  sshLike = createNetServer((s) => s.end("SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13\r\n"));
  await new Promise<void>((r) => tlsServer.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => sshLike.listen(0, "127.0.0.1", r));
  tlsPort = (tlsServer.address() as AddressInfo).port;
  sshPort = (sshLike.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((r) => tlsServer.close(r));
  await new Promise((r) => sshLike.close(r));
});

const scopeWith = (ports: number[]) =>
  normalizeScope({ rootDomains: ["lab.example.com"], allowedCidrs: ["127.0.0.1/32"], allowedPorts: ports });

describe("inspectTls", () => {
  it("reads certificate details and flags a self-signed, soon-expiring certificate", async () => {
    const r = await inspectTls("app.lab.example.com", tlsPort, { scope: scopeWith([tlsPort]), resolver, checkLegacy: false });
    expect(r.certificate.sans).toContain("app.lab.example.com");
    expect(r.certificate.hostnameMatches).toBe(true);
    expect(r.certificate.selfSigned).toBe(true);
    expect(r.certificate.trusted).toBe(false);
    expect(r.certificate.protocol).toMatch(/TLSv1\.[23]/);
    const ids = r.findings.map((f) => f.checkId);
    expect(ids).toContain("tls.untrusted-certificate");
    expect(ids).toContain("tls.cert-expiring");
    expect(ids).not.toContain("tls.hostname-mismatch");
  });

  it("detects hostname mismatch", async () => {
    const r = await inspectTls("other.lab.example.com", tlsPort, { scope: scopeWith([tlsPort]), resolver, checkLegacy: false });
    expect(r.findings.map((f) => f.checkId)).toContain("tls.hostname-mismatch");
  });

  it("refuses out-of-scope hosts and ports", async () => {
    await expect(inspectTls("evil.com", tlsPort, { scope: scopeWith([tlsPort]), resolver })).rejects.toBeInstanceOf(GuardError);
    await expect(inspectTls("app.lab.example.com", 8443, { scope: scopeWith([tlsPort]), resolver })).rejects.toMatchObject({ code: "BLOCKED_PORT" });
  });
});

describe("tlsFindings", () => {
  const cert = (over: Partial<CertificateInfo>): CertificateInfo => ({
    subject: "CN=a", issuer: "CN=CA", sans: ["a.example.com"], validFrom: "2026-01-01T00:00:00Z", validTo: "2027-01-01T00:00:00Z",
    serialNumber: "1", fingerprint256: "AA", selfSigned: false, trusted: true, hostnameMatches: true, protocol: "TLSv1.3", cipher: "x",
    ...over,
  });
  const now = new Date("2026-06-01T00:00:00Z");
  const ids = (c: CertificateInfo, legacy: string[] = []) => tlsFindings("a.example.com", 443, c, legacy, now).map((f) => [f.checkId, f.severity]);

  it("is silent for a healthy certificate", () => expect(ids(cert({}))).toEqual([]));
  it("rates expiry by time remaining", () => {
    expect(ids(cert({ validTo: "2026-05-01T00:00:00Z" }))).toEqual([["tls.cert-expired", "high"]]);
    expect(ids(cert({ validTo: "2026-06-10T00:00:00Z" }))).toEqual([["tls.cert-expiring", "medium"]]);
    expect(ids(cert({ validTo: "2026-06-25T00:00:00Z" }))).toEqual([["tls.cert-expiring", "low"]]);
  });
  it("flags weak RSA keys and legacy protocols", () => {
    expect(ids(cert({ keyType: "RSA", keyBits: 1024 }), ["TLSv1"])).toEqual([
      ["tls.weak-key", "medium"],
      ["tls.legacy-protocol", "medium"],
    ]);
  });
  it("does not report an expired cert twice as untrusted", () => {
    expect(ids(cert({ validTo: "2026-05-01T00:00:00Z", trusted: false, trustError: "CERT_HAS_EXPIRED" }))).toEqual([["tls.cert-expired", "high"]]);
  });
});

describe("port scanning", () => {
  it("finds open ports, identifies banners and reports closed ports", async () => {
    const closed = await new Promise<number>((r) => {
      const s = createNetServer();
      s.listen(0, "127.0.0.1", () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => r(p));
      });
    });
    const { address, results } = await scanPorts("app.lab.example.com", { scope: scopeWith([443]), resolver, ports: [sshPort, closed], timeoutMs: 1500 });
    expect(address).toBe("127.0.0.1");
    const open = results.find((r) => r.port === sshPort)!;
    expect(open).toMatchObject({ state: "open", service: "ssh", product: "OpenSSH_9.6p1" });
    expect(results.find((r) => r.port === closed)!.state).toBe("closed");
  });

  it("enforces scope, address policy and port limits", async () => {
    await expect(scanPorts("evil.com", { scope: scopeWith([443]), resolver })).rejects.toMatchObject({ code: "OUT_OF_SCOPE" });
    const noAllow = normalizeScope({ rootDomains: ["lab.example.com"] });
    await expect(scanPorts("app.lab.example.com", { scope: noAllow, resolver })).rejects.toMatchObject({ code: "BLOCKED_ADDRESS" });
    await expect(
      scanPorts("app.lab.example.com", { scope: scopeWith([443]), resolver, ports: Array.from({ length: 101 }, (_, i) => i + 1) }),
    ).rejects.toMatchObject({ code: "BLOCKED_PORT" });
  });

  it("rates risky services with firm (not confirmed) confidence", () => {
    const f = portFindings("db.example.com", "198.51.100.5", [
      { port: 6379, state: "open", service: "redis" },
      { port: 443, state: "open", service: "https" },
      { port: 3389, state: "closed" },
    ]);
    expect(f.map((x) => [x.location, x.severity, x.confidence])).toEqual([["tcp/6379", "high", "firm"]]);
  });

  it.each([
    ["SSH-2.0-OpenSSH_8.9p1", { service: "ssh", product: "OpenSSH_8.9p1" }],
    ["220 mail.example.com ESMTP Postfix", { service: "smtp", product: "Postfix" }],
    ["220 (vsFTPd 3.0.5)", { service: "ftp", product: "vsFTPd 3.0.5" }],
    ["RFB 003.008\n", { service: "vnc" }],
    ["HTTP/1.1 400 Bad Request", {}],
  ])("identifies banner %j", (banner, expected) => {
    expect(identifyBanner(banner)).toEqual(expected);
  });
});
