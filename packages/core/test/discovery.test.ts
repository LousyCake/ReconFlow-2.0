import { describe, expect, it } from "vitest";
import {
  detectWildcard,
  discoverAssets,
  emailSecurityFindings,
  normalizeScope,
  parseCrtShJson,
  type SourceResult,
} from "../src/index.js";
import { fakeDns } from "./helpers/fake-dns.js";

const noPassive = async (): Promise<SourceResult> => ({ source: "crt.sh", names: [] });
const scope = normalizeScope({ rootDomains: ["example.com"] });

describe("wildcard detection", () => {
  it("detects a wildcard zone and records its answers", async () => {
    const dns = fakeDns({ "*.example.com": { A: ["203.0.113.7"] } });
    const w = await detectWildcard(dns, "example.com");
    expect(w.isWildcard).toBe(true);
    expect([...w.addresses]).toEqual(["203.0.113.7"]);
  });

  it("reports no wildcard for a normal zone", async () => {
    const w = await detectWildcard(fakeDns({ "www.example.com": { A: ["8.8.8.8"] } }), "example.com");
    expect(w.isWildcard).toBe(false);
  });
});

describe("discoverAssets", () => {
  it("resolves wordlist hosts, follows in-scope CNAMEs and builds relations", async () => {
    const dns = fakeDns({
      "example.com": { A: ["93.184.215.14"], MX: ["10 mail.example.com"], NS: ["ns1.example.net"], TXT: ["v=spf1 -all"] },
      "_dmarc.example.com": { TXT: ["v=DMARC1; p=reject"] },
      "www.example.com": { CNAME: ["edge.example.com"] },
      "edge.example.com": { A: ["93.184.215.15"] },
      "mail.example.com": { A: ["93.184.215.16"] },
    });
    const res = await discoverAssets(scope, { dns, passiveSource: noPassive, wordlist: ["www", "mail", "nothere"] });
    const names = res.hosts.map((h) => h.hostname);
    expect(names).toEqual(["edge.example.com", "example.com", "mail.example.com", "www.example.com"]);
    const www = res.hosts.find((h) => h.hostname === "www.example.com")!;
    expect(www.relations).toContainEqual({ type: "cname", target: "edge.example.com" });
    expect(www.status).toBe("resolved");
    const edge = res.hosts.find((h) => h.hostname === "edge.example.com")!;
    expect(edge.sources).toEqual(["cname:www.example.com"]);
    expect(res.findings.filter((f) => f.checkId.startsWith("email."))).toEqual([]);
  });

  it("drops wordlist guesses that only exist because of a wildcard", async () => {
    const dns = fakeDns({
      "example.com": { A: ["93.184.215.14"] },
      "*.example.com": { A: ["93.184.215.99"] },
      "api.example.com": { A: ["93.184.215.20"] },
    });
    const res = await discoverAssets(scope, { dns, passiveSource: noPassive, wordlist: ["www", "admin", "api"] });
    expect(res.hosts.map((h) => h.hostname)).toEqual(["api.example.com", "example.com"]);
    expect(res.wildcards[0]!.isWildcard).toBe(true);
    expect(res.findings.map((f) => f.checkId)).toContain("dns.wildcard-record");
  });

  it("keeps CT-log names that match a wildcard, but marks them inferred", async () => {
    const dns = fakeDns({ "example.com": { A: ["93.184.215.14"] }, "*.example.com": { A: ["93.184.215.99"] } });
    const passive = async (): Promise<SourceResult> => ({ source: "crt.sh", names: ["legacy.example.com"] });
    const res = await discoverAssets(scope, { dns, passiveSource: passive, bruteforce: false });
    const legacy = res.hosts.find((h) => h.hostname === "legacy.example.com")!;
    expect(legacy.status).toBe("inferred");
  });

  it("ignores out-of-scope names from passive sources", async () => {
    const passive = async (): Promise<SourceResult> => ({
      source: "crt.sh",
      names: ["a.example.com", "example.com.evil.net", "other.org"],
    });
    const dns = fakeDns({ "a.example.com": { A: ["8.8.8.8"] } });
    const res = await discoverAssets(scope, { dns, passiveSource: passive, bruteforce: false });
    expect(res.hosts.map((h) => h.hostname).sort()).toEqual(["a.example.com", "example.com"]);
  });

  it("flags private addresses in public DNS and marks them blocked for probing", async () => {
    const dns = fakeDns({ "vpn.example.com": { A: ["10.20.30.40"] } });
    const res = await discoverAssets(scope, { dns, passiveSource: noPassive, wordlist: ["vpn"] });
    const vpn = res.hosts.find((h) => h.hostname === "vpn.example.com")!;
    expect(vpn.blockedAddresses).toEqual(["10.20.30.40"]);
    expect(res.findings.map((f) => f.checkId)).toContain("dns.internal-address-disclosure");
  });

  it("records passive source failures without failing discovery", async () => {
    const passive = async (): Promise<SourceResult> => ({ source: "crt.sh", names: [], error: "HTTP 502" });
    const res = await discoverAssets(scope, { dns: fakeDns({}), passiveSource: passive, bruteforce: false });
    expect(res.sourceErrors).toEqual([{ source: "crt.sh", error: "HTTP 502" }]);
  });

  it("respects maxHosts and reports truncation", async () => {
    const res = await discoverAssets(scope, {
      dns: fakeDns({}),
      passiveSource: noPassive,
      wordlist: Array.from({ length: 50 }, (_, i) => `h${i}`),
      maxHosts: 10,
    });
    expect(res.truncated).toBe(true);
  });

  it("stops when cancelled", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      discoverAssets(scope, { dns: fakeDns({}), passiveSource: noPassive, signal: ac.signal }),
    ).rejects.toMatchObject({ code: "CANCELLED" });
  });
});

describe("resolver failures", () => {
  const failing = (types: string[]) => {
    const base = fakeDns({ "example.com": { A: ["93.184.215.14"] }, "www.example.com": { A: ["93.184.215.15"] } });
    return {
      query: async (h: string, t: Parameters<typeof base.query>[1]) => {
        if (types.includes(t)) throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
        return base.query(h, t);
      },
    };
  };

  it("continues discovery and reports DNS failures instead of failing the scan", async () => {
    const res = await discoverAssets(scope, { dns: failing(["MX", "NS"]), passiveSource: noPassive, wordlist: ["www"] });
    expect(res.hosts.map((h) => h.hostname)).toEqual(["example.com", "www.example.com"]);
    expect(res.sourceErrors.find((e) => e.source === "dns")?.error).toMatch(/DNS lookup\(s\) failed/);
  });

  it("never reports missing SPF/DMARC when TXT lookups failed", async () => {
    const res = await discoverAssets(scope, { dns: failing(["TXT"]), passiveSource: noPassive, bruteforce: false });
    expect(res.findings.filter((f) => f.checkId.startsWith("email."))).toEqual([]);
  });

  it("system client falls back to the OS resolver for addresses when the configured resolver is unreachable", async () => {
    const { createSystemDnsClient } = await import("../src/index.js");
    const client = createSystemDnsClient({ servers: ["127.0.0.1:9"], timeoutMs: 500, tries: 1 });
    expect(await client.query("localhost", "A")).toContain("127.0.0.1");
    expect(client.health!().fallbacks).toBeGreaterThan(0);
    await expect(client.query("localhost", "TXT")).rejects.toMatchObject({ name: "DnsQueryError" });
  });
});

describe("email security", () => {
  it("flags missing SPF and DMARC with higher severity when the domain receives mail", () => {
    const f = emailSecurityFindings("example.com", [], ["10 mx.example.com"], []);
    expect(f.map((x) => [x.checkId, x.severity])).toEqual([
      ["email.spf-missing", "medium"],
      ["email.dmarc-missing", "medium"],
    ]);
  });

  it("flags +all, multiple SPF records and p=none", () => {
    expect(emailSecurityFindings("e.com", ["v=spf1 +all"], [], ["v=DMARC1; p=none"]).map((x) => x.checkId)).toEqual([
      "email.spf-permissive",
      "email.dmarc-monitor-only",
    ]);
    expect(emailSecurityFindings("e.com", ["v=spf1 -all", "v=spf1 ~all"], [], ["v=DMARC1; p=reject"]).map((x) => x.checkId)).toEqual([
      "email.spf-multiple",
    ]);
  });
});

describe("crt.sh parsing", () => {
  it("extracts unique names, strips wildcards and rejects garbage", () => {
    const json = JSON.stringify([
      { name_value: "*.example.com\nwww.example.com" },
      { name_value: "WWW.example.com." },
      { name_value: "admin@example.com" },
      { other: 1 },
    ]);
    expect(parseCrtShJson(json).sort()).toEqual(["example.com", "www.example.com"]);
    expect(parseCrtShJson("not json")).toEqual([]);
  });
});
