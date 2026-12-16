import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { guardianLinks, leavePasses, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { applyForLeavePass } from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) {
        return NextResponse.json({
          leavePasses: [],
          pagination: buildPaginationMeta(page, limit, 0),
        });
      }
      const whereClause = eq(leavePasses.residentId, resident.id);
      const [totalRow] = await db
        .select({ value: count() })
        .from(leavePasses)
        .where(whereClause);
      const passes = await db
        .select()
        .from(leavePasses)
        .where(whereClause)
        .orderBy(desc(leavePasses.createdAt))
        .limit(limit)
        .offset(offset);
      return NextResponse.json({
        leavePasses: passes,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      });
    }

    if (ctx.activeRole === "PARENT_GUARDIAN") {
      const links = await db
        .select({ residentId: guardianLinks.residentId })
        .from(guardianLinks)
        .innerJoin(residents, eq(guardianLinks.residentId, residents.id))
        .where(
          and(
            eq(guardianLinks.guardianUserId, ctx.userId),
            eq(guardianLinks.isVerified, true),
            isNull(guardianLinks.revokedAt),
            or(
              eq(residents.isMinor, true),
              eq(guardianLinks.adultConsentGranted, true)
            )
          )
        );
      const wardIds = links.map((l) => l.residentId);
      if (wardIds.length === 0) {
        return NextResponse.json({
          leavePasses: [],
          pagination: buildPaginationMeta(page, limit, 0),
        });
      }
      const whereClause = inArray(leavePasses.residentId, wardIds);
      const [totalRow] = await db
        .select({ value: count() })
        .from(leavePasses)
        .where(whereClause);
      const passes = await db
        .select({
          id: leavePasses.id,
          passCode: leavePasses.passCode,
          residentId: leavePasses.residentId,
          residentName: residents.fullName,
          destination: leavePasses.destination,
          reason: leavePasses.reason,
          plannedExitAt: leavePasses.plannedExitAt,
          expectedReturnAt: leavePasses.expectedReturnAt,
          status: leavePasses.status,
        })
        .from(leavePasses)
        .innerJoin(residents, eq(leavePasses.residentId, residents.id))
        .where(whereClause)
        .orderBy(desc(leavePasses.createdAt))
        .limit(limit)
        .offset(offset);
      return NextResponse.json({
        leavePasses: passes,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      });
    }

    requirePermission(ctx, "leave:approve_warden", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const whereClause = propertyId
      ? and(
          eq(leavePasses.organizationId, ctx.organizationId),
          eq(leavePasses.propertyId, propertyId)
        )
      : eq(leavePasses.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(leavePasses)
      .where(whereClause);

    const passes = await db
      .select({
        id: leavePasses.id,
        passCode: leavePasses.passCode,
        residentId: leavePasses.residentId,
        residentName: residents.fullName,
        propertyId: leavePasses.propertyId,
        destination: leavePasses.destination,
        reason: leavePasses.reason,
        plannedExitAt: leavePasses.plannedExitAt,
        expectedReturnAt: leavePasses.expectedReturnAt,
        validUntil: leavePasses.validUntil,
        requiresGuardianApproval: leavePasses.requiresGuardianApproval,
        guardianApprovedAt: leavePasses.guardianApprovedAt,
        status: leavePasses.status,
        actualExitAt: leavePasses.actualExitAt,
        actualReturnAt: leavePasses.actualReturnAt,
      })
      .from(leavePasses)
      .innerJoin(residents, eq(leavePasses.residentId, residents.id))
      .where(whereClause)
      .orderBy(desc(leavePasses.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      leavePasses: passes,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const applyLeaveSchema = z.object({
  residentId: z.string().uuid(),
  destination: z.string().min(2).max(160),
  reason: z.string().min(3).max(400),
  plannedExitAt: z.string().datetime(),
  expectedReturnAt: z.string().datetime(),
  requiresGuardianApproval: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = applyLeaveSchema.parse(await request.json());
    const pass = await applyForLeavePass(db, ctx, {
      ...body,
      plannedExitAt: new Date(body.plannedExitAt),
      expectedReturnAt: new Date(body.expectedReturnAt),
    });
    return NextResponse.json({ leavePass: pass }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
