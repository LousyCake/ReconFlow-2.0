/**
 * Backup / restore for the embedded database.
 *   npm run backup  -w @reconflow/server -- <output.tar.gz>
 *   npm run restore -w @reconflow/server -- <input.tar.gz>
 * For external PostgreSQL use pg_dump / pg_restore (see docs/operations.md).
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { loadConfig } from "../config.js";
import { acquireDataLock } from "../lock.js";

const [, , command, file] = process.argv;
const cfg = loadConfig();
if (cfg.DATABASE_URL) {
  console.error("DATABASE_URL is set: use pg_dump/pg_restore for external PostgreSQL.");
  process.exit(2);
}
if (!file || (command !== "backup" && command !== "restore")) {
  console.error("Usage: backup.ts <backup|restore> <file.tar.gz>");
  process.exit(2);
}

const dataRoot = resolve(cfg.RECONFLOW_DATA_DIR);
const pgDir = resolve(dataRoot, "pglite");
let release: () => void;
try {
  release = acquireDataLock(dataRoot, `cli-${command}`);
} catch (err) {
  console.error(`${command} refused: ${(err as Error).message}`);
  process.exit(1);
}

try {
  if (command === "backup") {
    if (!existsSync(pgDir)) throw new Error(`No database at ${pgDir}`);
    const db = new PGlite(pgDir);
    const dump = await db.dumpDataDir("gzip");
    await db.close();
    writeFileSync(resolve(file), Buffer.from(await dump.arrayBuffer()), { flag: "wx", mode: 0o600 });
    console.log(`Backup written to ${resolve(file)}`);
  } else {
    const input = readFileSync(resolve(file));
    // Validate the archive by loading it into a throwaway in-memory instance first.
    const probe = await PGlite.create({ loadDataDir: new Blob([input]) });
    const { rows } = await probe.query<{ n: number }>("select count(*)::int as n from users");
    await probe.close();
    if (existsSync(pgDir) && readdirSync(pgDir).length) {
      const aside = `${pgDir}.before-restore-${Date.now()}`;
      renameSync(pgDir, aside);
      console.log(`Existing database moved to ${aside}`);
    }
    const db = await PGlite.create({ dataDir: pgDir, loadDataDir: new Blob([input]) });
    await db.close();
    console.log(`Restored ${resolve(file)} (${rows[0]?.n ?? 0} user account(s)) into ${pgDir}`);
  }
} catch (err) {
  console.error(`${command} failed: ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  release();
}
