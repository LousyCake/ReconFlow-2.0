import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

/** A holder refreshes the lock this often... */
export const HEARTBEAT_MS = 10_000;
/** ...and a lock from another host/container is considered abandoned after this long without a heartbeat. */
export const STALE_MS = 30_000;

interface LockInfo {
  pid: number;
  host: string;
  owner: string;
  startedAt: string;
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

function readLock(path: string): LockInfo | null {
  try {
    const raw = readFileSync(path, "utf8").trim();
    if (raw.startsWith("{")) return JSON.parse(raw) as LockInfo;
    const [pid, owner] = raw.split(" "); // legacy "pid owner" format
    return { pid: Number(pid), host: hostname(), owner: owner ?? "unknown", startedAt: "" };
  } catch {
    return null;
  }
}

/**
 * Exclusive lock on the embedded data directory. Two processes opening the same PGlite
 * directory would corrupt it, so the server, backup and restore all take this lock.
 *
 * PIDs are only meaningful on the same host: containers sharing a volume each have their own
 * PID namespace (the server and a backup job can both be PID 1). Locks therefore record the
 * host name and are heartbeated; a lock from another host is honoured until it goes stale.
 */
export function acquireDataLock(dataDir: string, owner: string, now: () => number = Date.now): () => void {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, "reconflow.lock");
  const me = hostname();

  if (existsSync(path)) {
    const info = readLock(path);
    const age = now() - statSync(path).mtimeMs;
    if (info && info.host === me) {
      if (info.pid !== process.pid && isAlive(info.pid)) {
        throw new Error(`Data directory ${dataDir} is in use by ${info.owner} (pid ${info.pid}). Stop it first.`);
      }
    } else if (info && age < STALE_MS) {
      throw new Error(
        `Data directory ${dataDir} is in use by ${info.owner} on host ${info.host} (heartbeat ${Math.round(age / 1000)}s ago). Stop it first, or wait ${Math.ceil(STALE_MS / 1000)}s if it has crashed.`,
      );
    }
    unlinkSync(path); // stale: crashed process or abandoned container
  }

  const fd = openSync(path, "wx");
  const info: LockInfo = { pid: process.pid, host: me, owner, startedAt: new Date().toISOString() };
  writeSync(fd, JSON.stringify(info));
  closeSync(fd);

  const beat = setInterval(() => {
    try {
      const t = new Date();
      utimesSync(path, t, t);
    } catch {
      /* directory gone; release() will no-op */
    }
  }, HEARTBEAT_MS);
  beat.unref();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    clearInterval(beat);
    try {
      const cur = readLock(path);
      if (cur && cur.pid === process.pid && cur.host === me) unlinkSync(path);
    } catch {
      /* already gone */
    }
  };
}
