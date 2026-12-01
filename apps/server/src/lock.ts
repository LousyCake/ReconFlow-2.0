import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

/**
 * Exclusive lock on the embedded data directory. Two processes opening the same PGlite
 * directory would corrupt it, so the server, backup and restore all take this lock.
 */
export function acquireDataLock(dataDir: string, owner: string): () => void {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, "reconflow.lock");
  if (existsSync(path)) {
    const [pidStr, who] = readFileSync(path, "utf8").split(" ");
    const pid = Number(pidStr);
    if (pid && pid !== process.pid && isAlive(pid)) {
      throw new Error(`Data directory ${dataDir} is in use by ${who ?? "another process"} (pid ${pid}). Stop it first.`);
    }
    unlinkSync(path); // stale lock from a crashed process
  }
  const fd = openSync(path, "wx");
  writeSync(fd, `${process.pid} ${owner}`);
  closeSync(fd);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      unlinkSync(path);
    } catch {
      /* already gone */
    }
  };
}
