import fs from "node:fs";
import path from "node:path";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { getDbClient, type AppDatabase } from "./index";
import type { PgliteDatabase } from "drizzle-orm/pglite";

if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

export async function runMigrationsOnClient(
  client: { db: AppDatabase; isPglite: boolean },
  migrationsFolder = path.resolve(process.cwd(), "drizzle")
): Promise<void> {
  if (client.isPglite) {
    await migratePglite(client.db as unknown as PgliteDatabase<Record<string, unknown>>, {
      migrationsFolder,
    });
  } else {
    await migratePg(client.db, {
      migrationsFolder,
    });
  }
}

async function main() {
  const client = getDbClient();
  await runMigrationsOnClient(client);
  console.log(
    `[db:migrate] Migrations applied successfully (${client.isPglite ? "PGlite" : "PostgreSQL"})`
  );
  if (client.pool) {
    await client.pool.end();
  }
  if (client.pglite) {
    await client.pglite.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("[db:migrate] Failed:", error);
    process.exit(1);
  });
}
