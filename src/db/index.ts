import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { getEnv } from "@/lib/env";

export type AppDatabase = NodePgDatabase<typeof schema>;

type DbSingleton = {
  db: AppDatabase;
  pglite?: PGlite;
  pool?: Pool;
  isPglite: boolean;
};

const globalForDb = globalThis as unknown as {
  __hostelOpsDb?: DbSingleton;
};

function buildSingleton(): DbSingleton {
  const env = getEnv();
  const url = env.DATABASE_URL;

  if (!url || url.startsWith("pglite://")) {
    const dataDir = url.startsWith("pglite://")
      ? url.slice("pglite://".length) || "./.pglite"
      : "./.pglite";
    const pglite = new PGlite(dataDir);
    const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
    return { db, pglite, isPglite: true };
  }

  const pool = new Pool({
    connectionString: url,
    max: 10,
  });
  const db = drizzlePg(pool, { schema });
  return { db, pool, isPglite: false };
}

export function getDbClient(): DbSingleton {
  if (!globalForDb.__hostelOpsDb) {
    globalForDb.__hostelOpsDb = buildSingleton();
  }
  return globalForDb.__hostelOpsDb;
}

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop, receiver) {
    const client = getDbClient().db;
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export function createInMemoryPgliteDb(): {
  db: AppDatabase;
  pglite: PGlite;
} {
  const pglite = new PGlite();
  const memDb = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  return { db: memDb, pglite };
}
