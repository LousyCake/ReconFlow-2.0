import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { acquireDataLock } from "../src/lock.js";

describe("config", () => {
  it("binds to loopback by default", () => {
    expect(loadConfig({}).RECONFLOW_HOST).toBe("127.0.0.1");
  });
  it.each(["0.0.0.0", "192.168.1.10", "::"])("refuses %s without explicit opt-in", (host) => {
    expect(() => loadConfig({ RECONFLOW_HOST: host })).toThrow(/Refusing to bind/);
  });
  it("allows non-loopback only with RECONFLOW_ALLOW_REMOTE=true", () => {
    expect(loadConfig({ RECONFLOW_HOST: "0.0.0.0", RECONFLOW_ALLOW_REMOTE: "true" }).RECONFLOW_HOST).toBe("0.0.0.0");
  });
  it("rejects invalid values", () => {
    expect(() => loadConfig({ RECONFLOW_PORT: "99999" })).toThrow(/Invalid configuration/);
    expect(() => loadConfig({ DATABASE_URL: "not a url" })).toThrow(/Invalid configuration/);
  });
});

describe("data directory lock", () => {
  it("is exclusive while held and released afterwards", () => {
    const dir = mkdtempSync(join(tmpdir(), "rf-lock-"));
    const release = acquireDataLock(dir, "test");
    // Same process re-acquiring is allowed (pid matches); simulate another live process instead.
    writeFileSync(join(dir, "reconflow.lock"), `${process.ppid} server`);
    expect(() => acquireDataLock(dir, "second")).toThrow(/in use by server/);
    release();
    writeFileSync(join(dir, "reconflow.lock"), "999999 crashed-server");
    const r2 = acquireDataLock(dir, "after-crash"); // stale lock from a dead pid is cleared
    r2();
    expect(existsSync(join(dir, "reconflow.lock"))).toBe(false);
  });
});
