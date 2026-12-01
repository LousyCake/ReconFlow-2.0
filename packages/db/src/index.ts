import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "./schema.js";

export * from "./schema.js";
export { schema };

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  kind: "embedded" | "postgres";
  close: () => Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));
// Source layout: packages/db/src -> ../migrations. Bundled server: dist/migrations.
const MIGRATIONS = [resolve(here, "../migrations"), resolve(here, "migrations")].find((p) => existsSync(p)) ?? resolve(here, "../migrations");

/**
 * Connect and run migrations.
 * - `databaseUrl` set: external PostgreSQL (Docker Compose deployment).
 * - otherwise: embedded PostgreSQL (PGlite) at `dataDir`, or in-memory when dataDir is "memory".
 */
export async function openDatabase(opts: { databaseUrl?: string; dataDir?: string; migrationsFolder?: string }): Promise<DbHandle> {
  const migrationsFolder = opts.migrationsFolder ?? MIGRATIONS;
  if (opts.databaseUrl) {
    const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 10 });
    const db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    return { db: db as unknown as Db, kind: "postgres", close: () => pool.end() };
  }
  let client: PGlite;
  if (!opts.dataDir || opts.dataDir === "memory") {
    client = new PGlite();
  } else {
    mkdirSync(opts.dataDir, { recursive: true });
    client = new PGlite(opts.dataDir);
  }
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  return { db: db as unknown as Db, kind: "embedded", close: () => client.close() };
}
