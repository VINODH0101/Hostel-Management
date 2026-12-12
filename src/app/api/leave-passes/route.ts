import { NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { guardianLinks, leavePasses, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { applyForLeavePass } from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) return NextResponse.json({ leavePasses: [] });
      const passes = await db
        .select()
        .from(leavePasses)
        .where(eq(leavePasses.residentId, resident.id))
        .orderBy(desc(leavePasses.createdAt));
      return NextResponse.json({ leavePasses: passes });
    }

    if (ctx.activeRole === "PARENT_GUARDIAN") {
      const links = await db
        .select()
        .from(guardianLinks)
        .where(
          and(
            eq(guardianLinks.guardianUserId, ctx.userId),
            eq(guardianLinks.isVerified, true),
            isNull(guardianLinks.revokedAt)
          )
        );
      const wardIds = links.map((l) => l.residentId);
      if (wardIds.length === 0) return NextResponse.json({ leavePasses: [] });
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
        .where(inArray(leavePasses.residentId, wardIds))
        .orderBy(desc(leavePasses.createdAt));
      return NextResponse.json({ leavePasses: passes });
    }

    requirePermission(ctx, "leave:approve_warden", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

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
      .where(
        propertyId
          ? and(
              eq(leavePasses.organizationId, ctx.organizationId),
              eq(leavePasses.propertyId, propertyId)
            )
          : eq(leavePasses.organizationId, ctx.organizationId)
      )
      .orderBy(desc(leavePasses.createdAt));

    return NextResponse.json({ leavePasses: passes });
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
