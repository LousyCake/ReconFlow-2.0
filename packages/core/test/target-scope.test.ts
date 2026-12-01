import { describe, expect, it } from "vitest";
import { GuardError, isHostInScope, normalizeScope, parseDomain } from "../src/index.js";

describe("parseDomain", () => {
  it.each([
    ["example.com", "example.com"],
    ["  Sub.Example.COM  ", "sub.example.com"],
    ["example.com.", "example.com"],
    ["bücher.de", "xn--bcher-kva.de"],
    ["a-b.example.co.uk", "a-b.example.co.uk"],
  ])("normalizes %j -> %s", (input, expected) => {
    expect(parseDomain(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "http://example.com",
    "example.com/path",
    "example.com:8080",
    "user@example.com",
    "*.example.com",
    "example.com?x=1",
    "exa mple.com",
    "exa\nmple.com",
    "example.com\u0000.evil.net",
    "exam\tple.com",
    "%2e%2e.example.com",
    "127.0.0.1",
    "::1",
    "[::1]",
    "2130706433",
    "0x7f.1",
    "127.1",
    "localhost",
    "foo.localhost",
    "printer.local",
    "db.internal",
    "router.home.arpa",
    "a..example.com",
    "-bad.example.com",
    "bad-.example.com",
    `${"a".repeat(64)}.com`,
    "com",
  ])("rejects %j", (input) => {
    expect(() => parseDomain(input)).toThrow(GuardError);
  });
});

describe("scope enforcement", () => {
  const scope = normalizeScope({
    rootDomains: ["Example.com"],
    excludedHosts: ["payments.example.com"],
  });

  it.each(["example.com", "www.example.com", "a.b.example.com", "WWW.EXAMPLE.COM."])(
    "%s is in scope",
    (host) => expect(isHostInScope(host, scope)).toBe(true),
  );

  it.each([
    "evilexample.com",
    "example.com.evil.net",
    "example.co",
    "payments.example.com",
    "127.0.0.1",
    "localhost",
    "",
  ])("%j is out of scope", (host) => expect(isHostInScope(host, scope)).toBe(false));

  it("defaults to ports 80 and 443 only", () => {
    expect([...scope.allowedPorts].sort()).toEqual([443, 80]);
  });

  it("requires at least one root domain", () => {
    expect(() => normalizeScope({ rootDomains: [] })).toThrow(GuardError);
  });

  it("rejects invalid ports and CIDRs", () => {
    expect(() => normalizeScope({ rootDomains: ["example.com"], allowedPorts: [0] })).toThrow();
    expect(() => normalizeScope({ rootDomains: ["example.com"], allowedCidrs: ["10.0.0.0/33"] })).toThrow();
  });
});
