import { auditLogs, sensitiveAccessAuditLogs } from "@/db/schema";
import { sanitizeAuditPayload } from "@/lib/utils";
import type { AppDatabase } from "@/db";

type DbOrTx = Pick<AppDatabase, "insert">;

export async function writeAuditLog(
  dbClient: DbOrTx,
  entry: {
    organizationId?: string | null;
    propertyId?: string | null;
    actorUserId?: string | null;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    beforeSafe?: Record<string, unknown> | null;
    afterSafe?: Record<string, unknown> | null;
    reason?: string | null;
    requestId?: string | null;
  }
): Promise<void> {
  await dbClient.insert(auditLogs).values({
    organizationId: entry.organizationId ?? null,
    propertyId: entry.propertyId ?? null,
    actorUserId: entry.actorUserId ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeSafe: sanitizeAuditPayload(entry.beforeSafe),
    afterSafe: sanitizeAuditPayload(entry.afterSafe),
    reason: entry.reason ?? null,
    requestId: entry.requestId ?? null,
  });
}

export async function writeSensitiveAccessAudit(
  dbClient: DbOrTx,
  entry: {
    organizationId: string;
    propertyId?: string | null;
    actorUserId: string;
    actorRole: string;
    recordType: string;
    recordId: string;
    action: "READ" | "CREATE" | "UPDATE";
    justification: string;
  }
): Promise<void> {
  await dbClient.insert(sensitiveAccessAuditLogs).values({
    organizationId: entry.organizationId,
    propertyId: entry.propertyId ?? null,
    actorUserId: entry.actorUserId,
    actorRole: entry.actorRole,
    recordType: entry.recordType,
    recordId: entry.recordId,
    action: entry.action,
    justification: entry.justification,
  });
}
