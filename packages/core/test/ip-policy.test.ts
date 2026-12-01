import { describe, expect, it } from "vitest";
import { checkAddress } from "../src/index.js";

describe("checkAddress: denied by default", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["127.255.255.254", "loopback"],
    ["10.1.2.3", "private"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["192.168.1.1", "private"],
    ["100.64.0.1", "carrier-grade NAT"],
    ["169.254.169.254", "cloud metadata"],
    ["0.0.0.0", "this-network"],
    ["255.255.255.255", "broadcast"],
    ["224.0.0.251", "multicast"],
    ["198.18.0.1", "benchmarking"],
    ["192.0.2.10", "documentation"],
    ["::1", "IPv6 loopback"],
    ["::", "IPv6 unspecified"],
    ["fe80::1", "IPv6 link-local"],
    ["fd12:3456::1", "unique local"],
    ["fd00:ec2::254", "AWS IMDS v6"],
    ["ff02::1", "IPv6 multicast"],
    ["2001:db8::1", "documentation"],
    ["2001::1", "Teredo"],
  ])("%s (%s)", (addr) => {
    expect(checkAddress(addr).allowed).toBe(false);
  });
});

describe("checkAddress: IPv4 embedded in IPv6 is judged by the IPv4 address", () => {
  it.each([
    ["::ffff:127.0.0.1", "127.0.0.1"],
    ["::ffff:7f00:1", "127.0.0.1"],
    ["::ffff:169.254.169.254", "169.254.169.254"],
    ["64:ff9b::a00:1", "10.0.0.1"],
    ["2002:7f00:1::", "127.0.0.1"],
    ["2002:a9fe:a9fe::1", "169.254.169.254"],
  ])("%s -> %s is blocked", (addr, embedded) => {
    const v = checkAddress(addr);
    expect(v.allowed).toBe(false);
    expect(v.effectiveAddress).toBe(embedded);
  });

  it("allows NAT64 of a public IPv4 address", () => {
    expect(checkAddress("64:ff9b::808:808").allowed).toBe(true);
  });
});

describe("checkAddress: public addresses", () => {
  it.each(["8.8.8.8", "1.1.1.1", "93.184.215.14", "2606:4700:4700::1111"])("%s is allowed", (addr) => {
    const v = checkAddress(addr);
    expect(v.allowed).toBe(true);
    expect(v.matchedAllowlist).toBe(false);
  });
});

describe("checkAddress: input hardening", () => {
  it.each(["", "localhost", "0x7f.1", "2130706433", "127.1", "1.2.3.4.5", "999.1.1.1", "::g"])(
    "rejects non-canonical input %j",
    (addr) => {
      expect(checkAddress(addr).allowed).toBe(false);
    },
  );
});

describe("checkAddress: operator allowlist", () => {
  const policy = { allowedCidrs: ["192.168.56.0/24", "169.254.0.0/16", "0.0.0.0/0"] };

  it("permits an authorized lab range", () => {
    const v = checkAddress("192.168.56.10", policy);
    expect(v.allowed).toBe(true);
    expect(v.matchedAllowlist).toBe(true);
  });

  it("never permits hard-denied ranges such as cloud metadata, even via allowlist", () => {
    expect(checkAddress("169.254.169.254", policy).allowed).toBe(false);
    expect(checkAddress("::ffff:169.254.169.254", policy).allowed).toBe(false);
    expect(checkAddress("0.0.0.0", policy).allowed).toBe(false);
  });

  it("does not widen to ranges outside the allowlist", () => {
    expect(checkAddress("10.0.0.5", { allowedCidrs: ["192.168.56.0/24"] }).allowed).toBe(false);
  });

  it("rejects malformed allowlist entries loudly", () => {
    expect(() => checkAddress("8.8.8.8", { allowedCidrs: ["not-a-cidr"] })).toThrow(/Invalid CIDR/);
  });
});
