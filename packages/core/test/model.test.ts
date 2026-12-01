import { describe, expect, it } from "vitest";
import { dedupeFindings, excerpt, exposureScore, findingKey, highestSeverity, redactSecrets, type FindingInput } from "../src/index.js";

const f = (over: Partial<FindingInput>): FindingInput => ({
  checkId: "x", title: "t", severity: "low", confidence: "confirmed", asset: "a.example.com", detectionMethod: "m",
  description: "d", remediation: "r", evidence: { summary: "s" }, ...over,
});

describe("finding identity and scoring", () => {
  it("keys are stable and location-sensitive", () => {
    expect(findingKey(f({}))).toBe(findingKey(f({ title: "different" })));
    expect(findingKey(f({ location: "/a" }))).not.toBe(findingKey(f({ location: "/b" })));
  });
  it("dedupes repeated findings", () => {
    expect(dedupeFindings([f({}), f({}), f({ asset: "b" })])).toHaveLength(2);
  });
  it("scores transparently and caps at 100", () => {
    expect(exposureScore([])).toBe(0);
    expect(exposureScore([f({ severity: "high" }), f({ severity: "medium", confidence: "tentative" })])).toBe(23);
    expect(exposureScore(Array.from({ length: 5 }, () => f({ severity: "critical" })))).toBe(100);
    expect(exposureScore([f({ severity: "info" })])).toBe(0);
  });
  it("finds the highest severity", () => {
    expect(highestSeverity([f({ severity: "low" }), f({ severity: "high" })])).toBe("high");
    expect(highestSeverity([])).toBeNull();
  });
});

describe("redaction", () => {
  it.each([
    ["DB_PASSWORD=hunter2", "DB_PASSWORD=[REDACTED]"],
    ["export API_TOKEN = abc", "export API_TOKEN = [REDACTED]"],
    ["key AKIAABCDEFGHIJKLMNOP end", "key AKIA**************** end"], // gitleaks:allow (fake key for redaction test)
    ["postgres://user:s3cret@db:5432/app", "postgres://user:[REDACTED]@db:5432/app"],
    ["tok ghp_aaaaaaaaaaaaaaaaaaaaaaaa", "tok ghp_[REDACTED]"],
  ])("redacts %j", (input, expected) => {
    expect(redactSecrets(input)).toBe(expected);
  });

  it("redacts JWTs and private keys", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJlLXZhbHVl"; // gitleaks:allow (fake JWT)
    expect(redactSecrets(`Bearer ${jwt}`)).toBe("Bearer [REDACTED_JWT]");
    expect(redactSecrets("-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----")).toBe("[REDACTED_PRIVATE_KEY]");
  });

  it("produces short printable excerpts", () => {
    expect(excerpt(Buffer.from([0x00, 0x41, 0x42, 0xff]))).toBe(".AB.");
    expect(excerpt("a".repeat(500), 10)).toBe("aaaaaaaaaa…");
  });
});
