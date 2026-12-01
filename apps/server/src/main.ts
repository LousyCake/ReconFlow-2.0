import { resolve } from "node:path";
import { openDatabase } from "@reconflow/db";
import { buildApp, type AppContext } from "./app.js";
import { loadConfig } from "./config.js";
import { acquireDataLock } from "./lock.js";
import { ScanWorker } from "./worker.js";

const cfg = loadConfig();
let releaseLock: () => void = () => undefined;
if (!cfg.DATABASE_URL) {
  try {
    releaseLock = acquireDataLock(resolve(cfg.RECONFLOW_DATA_DIR), "server");
  } catch (err) {
    console.error(`ReconFlow cannot start: ${(err as Error).message}`);
    process.exit(1);
  }
}
process.on("exit", releaseLock);
const handle = await openDatabase(
  cfg.DATABASE_URL ? { databaseUrl: cfg.DATABASE_URL } : { dataDir: resolve(cfg.RECONFLOW_DATA_DIR, "pglite") },
);
const ctx: AppContext = { db: handle.db, cfg };
const app = await buildApp(ctx);
const worker = cfg.RECONFLOW_WORKER
  ? new ScanWorker(handle.db, app.log, cfg.RECONFLOW_DNS_SERVERS.length ? { dnsServers: cfg.RECONFLOW_DNS_SERVERS } : {})
  : undefined;
ctx.worker = worker; // routes read ctx.worker at request time (in-process cancellation)

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await worker?.stop();
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ host: cfg.RECONFLOW_HOST, port: cfg.RECONFLOW_PORT });
app.log.info({ db: handle.kind }, `ReconFlow listening on http://${cfg.RECONFLOW_HOST}:${cfg.RECONFLOW_PORT}`);
await worker?.start();
