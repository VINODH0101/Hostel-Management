import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { approvalRequests, properties, type EnabledModules } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ConflictError, ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { archiveProperty } from "@/lib/services/organization";

const MAX_MAKER_CHECKER_THRESHOLD_PAISE = 5_000_000;

const patchSchema = z.object({
  noticePeriodDays: z.number().int().min(0).max(180).optional(),
  makerCheckerThresholdPaise: z
    .number()
    .int()
    .min(0)
    .max(MAX_MAKER_CHECKER_THRESHOLD_PAISE)
    .optional(),
  lateFeePaise: z.number().int().min(0).max(1_000_000).optional(),
  reason: z.string().min(3).max(300).optional(),
  approvalRequestId: z.string().uuid().optional(),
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

    const beforeSafe = {
      noticePeriodDays: property.noticePeriodDays,
      makerCheckerThresholdPaise: property.makerCheckerThresholdPaise,
      lateFeePaise: property.lateFeePaise,
      enabledModules: property.enabledModules,
    };

    const nextNoticePeriodDays = body.noticePeriodDays ?? property.noticePeriodDays;
    const nextThresholdPaise =
      body.makerCheckerThresholdPaise ?? property.makerCheckerThresholdPaise;
    const nextLateFeePaise = body.lateFeePaise ?? property.lateFeePaise;

    const isRaisingThreshold = nextThresholdPaise > property.makerCheckerThresholdPaise;

    const outcome = await db.transaction(async (tx) => {
      if (isRaisingThreshold) {
        if (!body.approvalRequestId) {
          const [req] = await tx
            .insert(approvalRequests)
            .values({
              organizationId: property.organizationId,
              propertyId: property.id,
              requestType: "THRESHOLD_CHANGE",
              targetEntityId: property.id,
              amountPaise: nextThresholdPaise,
              reason:
                body.reason ??
                `Raise maker-checker threshold for ${property.name} from INR ${(
                  property.makerCheckerThresholdPaise / 100
                ).toLocaleString("en-IN")} to INR ${(nextThresholdPaise / 100).toLocaleString("en-IN")}`,
              requestedByUserId: ctx.userId,
            })
            .returning();

          await writeAuditLog(tx, {
            organizationId: property.organizationId,
            propertyId: property.id,
            actorUserId: ctx.userId,
            actorRole: ctx.activeRole,
            action: "PROPERTY_THRESHOLD_CHANGE_REQUESTED",
            entityType: "ApprovalRequest",
            entityId: req!.id,
            reason: body.reason ?? "Threshold increase awaiting secondary approval",
            beforeSafe: {
              makerCheckerThresholdPaise: property.makerCheckerThresholdPaise,
            },
            afterSafe: {
              requestedThresholdPaise: nextThresholdPaise,
            },
          });

          return { pendingApproval: true as const, approvalRequest: req! };
        }

        const [consumed] = await tx
          .update(approvalRequests)
          .set({
            consumedAt: new Date(),
            consumedByUserId: ctx.userId,
          })
          .where(
            and(
              eq(approvalRequests.id, body.approvalRequestId),
              eq(approvalRequests.organizationId, property.organizationId),
              eq(approvalRequests.propertyId, property.id),
              eq(approvalRequests.requestType, "THRESHOLD_CHANGE"),
              eq(approvalRequests.targetEntityId, property.id),
              eq(approvalRequests.amountPaise, nextThresholdPaise),
              eq(approvalRequests.status, "APPROVED"),
              isNull(approvalRequests.consumedAt)
            )
          )
          .returning();

        if (!consumed) {
          throw new ConflictError(
            "Valid, unconsumed THRESHOLD_CHANGE maker-checker approval matching this property and threshold amount is required"
          );
        }

        if (
          !consumed.reviewedByUserId ||
          consumed.reviewedByUserId === consumed.requestedByUserId
        ) {
          throw new ForbiddenError(
            "Maker-checker violation: requester and approver must be distinct users"
          );
        }
      }

      const [updated] = await tx
        .update(properties)
        .set({
          noticePeriodDays: nextNoticePeriodDays,
          makerCheckerThresholdPaise: nextThresholdPaise,
          lateFeePaise: nextLateFeePaise,
          enabledModules: mergedModules,
        })
        .where(eq(properties.id, property.id))
        .returning();

      await writeAuditLog(tx, {
        organizationId: property.organizationId,
        propertyId: property.id,
        actorUserId: ctx.userId,
        actorRole: ctx.activeRole,
        action: "PROPERTY_SETTINGS_UPDATED",
        entityType: "Property",
        entityId: property.id,
        reason: body.reason ?? null,
        beforeSafe,
        afterSafe: {
          noticePeriodDays: updated!.noticePeriodDays,
          makerCheckerThresholdPaise: updated!.makerCheckerThresholdPaise,
          lateFeePaise: updated!.lateFeePaise,
          enabledModules: updated!.enabledModules,
          approvalRequestId: body.approvalRequestId ?? null,
        },
      });

      return { pendingApproval: false as const, property: updated! };
    });

    if (outcome.pendingApproval) {
      return NextResponse.json(outcome, { status: 202 });
    }

    return NextResponse.json({ property: outcome.property });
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
