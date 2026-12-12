import path from "node:path";
import { createInMemoryPgliteDb, type AppDatabase } from "@/db";
import { runMigrationsOnClient } from "@/db/migrate";
import type { AuthContext } from "@/lib/auth/session";
import type { RoleType } from "@/lib/rbac/policies";

export async function createMigratedTestDb(): Promise<{
  db: AppDatabase;
  cleanup: () => Promise<void>;
}> {
  const { db, pglite } = createInMemoryPgliteDb();
  await runMigrationsOnClient(
    { db, isPglite: true },
    path.resolve(process.cwd(), "drizzle")
  );
  return {
    db,
    cleanup: async () => {
      await pglite.close();
    },
  };
}

export function makeTestCtx(
  userId: string,
  role: RoleType,
  organizationId: string | null,
  propertyId: string | null = null
): AuthContext {
  return {
    userId,
    email: `${role.toLowerCase()}@test.local`,
    fullName: `Test ${role}`,
    preferredLanguage: "en",
    sessionId: "00000000-0000-0000-0000-000000000001",
    activeAssignmentId: "00000000-0000-0000-0000-000000000002",
    activeRole: role,
    organizationId,
    propertyId,
    availableAssignments: [
      {
        id: "00000000-0000-0000-0000-000000000002",
        role,
        organizationId,
        propertyId,
      },
    ],
    supportGrantOrganizationId: null,
  };
}
