import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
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
  const lockFile = (dir: string, info: object, ageMs = 0) => {
    const p = join(dir, "reconflow.lock");
    writeFileSync(p, JSON.stringify(info));
    const t = new Date(Date.now() - ageMs);
    utimesSync(p, t, t);
  };

  it("is exclusive while held and released afterwards", () => {
    const dir = mkdtempSync(join(tmpdir(), "rf-lock-"));
    const release = acquireDataLock(dir, "test");
    expect(JSON.parse(readFileSync(join(dir, "reconflow.lock"), "utf8"))).toMatchObject({ pid: process.pid, host: hostname(), owner: "test" });
    release();
    expect(existsSync(join(dir, "reconflow.lock"))).toBe(false);
  });

  it("refuses while another live process on this host holds it, and clears a dead one", () => {
    const dir = mkdtempSync(join(tmpdir(), "rf-lock-"));
    lockFile(dir, { pid: process.ppid, host: hostname(), owner: "server" });
    expect(() => acquireDataLock(dir, "second")).toThrow(/in use by server/);
    lockFile(dir, { pid: 999999, host: hostname(), owner: "crashed-server" });
    acquireDataLock(dir, "after-crash")();
  });

  it("honours a lock from another container even when the pid matches ours (PID namespaces)", () => {
    const dir = mkdtempSync(join(tmpdir(), "rf-lock-"));
    // A server in another container is also "pid 1"-style: same number as ours, different host.
    lockFile(dir, { pid: process.pid, host: "other-container", owner: "server" }, 2_000);
    expect(() => acquireDataLock(dir, "backup")).toThrow(/on host other-container/);
    // Once its heartbeat is older than the stale window, the lock is considered abandoned.
    lockFile(dir, { pid: process.pid, host: "other-container", owner: "server" }, 60_000);
    acquireDataLock(dir, "backup")();
  });

  it("still understands the legacy 'pid owner' format", () => {
    const dir = mkdtempSync(join(tmpdir(), "rf-lock-"));
    writeFileSync(join(dir, "reconflow.lock"), `${process.ppid} server`);
    expect(() => acquireDataLock(dir, "second")).toThrow(/in use by server/);
  });
});
