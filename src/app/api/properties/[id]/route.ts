import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { properties, type EnabledModules } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { handleApiError, NotFoundError } from "@/lib/errors";
import { archiveProperty } from "@/lib/services/organization";

const patchSchema = z.object({
  noticePeriodDays: z.number().int().min(0).max(180).optional(),
  makerCheckerThresholdPaise: z.number().int().min(0).optional(),
  lateFeePaise: z.number().int().min(0).optional(),
  enabledModules: z
    .object({
      attendance: z.boolean(),
      leavePasses: z.boolean(),
      visitors: z.boolean(),
      guardianPortal: z.boolean(),
      mess: z.boolean(),
      utilities: z.boolean(),
      housekeeping: z.boolean(),
      inspections: z.boolean(),
      safeguarding: z.boolean(),
    })
    .partial()
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const [property] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, id))
      .limit(1);
    if (!property) throw new NotFoundError("Property not found");

    requirePermission(ctx, "property:manage", {
      organizationId: property.organizationId,
      propertyId: property.id,
    });

    const body = patchSchema.parse(await request.json());
    const mergedModules: EnabledModules = {
      ...property.enabledModules,
      ...(body.enabledModules ?? {}),
    };

    const [updated] = await db
      .update(properties)
      .set({
        noticePeriodDays: body.noticePeriodDays ?? property.noticePeriodDays,
        makerCheckerThresholdPaise:
          body.makerCheckerThresholdPaise ?? property.makerCheckerThresholdPaise,
        lateFeePaise: body.lateFeePaise ?? property.lateFeePaise,
        enabledModules: mergedModules,
      })
      .where(eq(properties.id, property.id))
      .returning();

    await writeAuditLog(db, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "PROPERTY_SETTINGS_UPDATED",
      entityType: "Property",
      entityId: property.id,
      afterSafe: { enabledModules: mergedModules },
    });

    return NextResponse.json({ property: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

const archiveSchema = z.object({
  reason: z.string().min(3).max(300),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = archiveSchema.parse(await request.json());
    const archived = await archiveProperty(db, ctx, id, body.reason);
    return NextResponse.json({ property: archived });
  } catch (error) {
    return handleApiError(error);
  }
}
