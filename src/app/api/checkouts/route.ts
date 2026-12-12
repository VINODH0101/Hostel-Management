import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  checkoutNotices,
  depositDeductions,
  refundTransactions,
  residents,
  roomInspections,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { submitCheckoutNotice } from "@/lib/services/checkout";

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
      if (!resident) return NextResponse.json({ checkouts: [], deductions: [], refunds: [] });
      const notices = await db
        .select()
        .from(checkoutNotices)
        .where(eq(checkoutNotices.residentId, resident.id))
        .orderBy(desc(checkoutNotices.createdAt));
      const deductions = await db
        .select()
        .from(depositDeductions)
        .where(eq(depositDeductions.organizationId, resident.organizationId));
      const refunds = await db
        .select()
        .from(refundTransactions)
        .where(eq(refundTransactions.residentId, resident.id));
      return NextResponse.json({ checkouts: notices, deductions, refunds });
    }

    requirePermission(ctx, "resident:read", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const notices = await db
      .select({
        id: checkoutNotices.id,
        stayId: checkoutNotices.stayId,
        residentId: checkoutNotices.residentId,
        residentName: residents.fullName,
        propertyId: checkoutNotices.propertyId,
        noticeSubmittedAt: checkoutNotices.noticeSubmittedAt,
        expectedDepartureDate: checkoutNotices.expectedDepartureDate,
        actualExitAt: checkoutNotices.actualExitAt,
        status: checkoutNotices.status,
        reason: checkoutNotices.reason,
        depositHeldPaise: checkoutNotices.depositHeldPaise,
        outstandingDuesPaise: checkoutNotices.outstandingDuesPaise,
        approvedDeductionsPaise: checkoutNotices.approvedDeductionsPaise,
        refundablePaise: checkoutNotices.refundablePaise,
      })
      .from(checkoutNotices)
      .innerJoin(residents, eq(checkoutNotices.residentId, residents.id))
      .where(
        propertyId
          ? and(
              eq(checkoutNotices.organizationId, ctx.organizationId),
              eq(checkoutNotices.propertyId, propertyId)
            )
          : eq(checkoutNotices.organizationId, ctx.organizationId)
      )
      .orderBy(desc(checkoutNotices.createdAt));

    const deductions = await db
      .select()
      .from(depositDeductions)
      .where(eq(depositDeductions.organizationId, ctx.organizationId));

    const inspections = await db
      .select()
      .from(roomInspections)
      .where(eq(roomInspections.organizationId, ctx.organizationId));

    const refunds = await db
      .select()
      .from(refundTransactions)
      .where(eq(refundTransactions.organizationId, ctx.organizationId));

    return NextResponse.json({
      checkouts: notices,
      deductions,
      inspections,
      refunds,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const noticeSchema = z.object({
  stayId: z.string().uuid(),
  reason: z.string().min(3).max(400),
  requestedDepartureDate: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = noticeSchema.parse(await request.json());
    const notice = await submitCheckoutNotice(db, ctx, {
      stayId: body.stayId,
      reason: body.reason,
      requestedDepartureDate: body.requestedDepartureDate
        ? new Date(body.requestedDepartureDate)
        : undefined,
    });
    return NextResponse.json({ checkoutNotice: notice }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
