import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  approvalRequests,
  checkoutNotices,
  depositDeductions,
  refundTransactions,
  residents,
  roomInspections,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { submitCheckoutNotice } from "@/lib/services/checkout";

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
          checkouts: [],
          deductions: [],
          refunds: [],
          pagination: buildPaginationMeta(page, limit, 0),
        });
      }

      const [totalRow] = await db
        .select({ value: count() })
        .from(checkoutNotices)
        .where(eq(checkoutNotices.residentId, resident.id));

      const notices = await db
        .select()
        .from(checkoutNotices)
        .where(eq(checkoutNotices.residentId, resident.id))
        .orderBy(desc(checkoutNotices.createdAt))
        .limit(limit)
        .offset(offset);

      const noticeIds = notices.map((n) => n.id);
      const deductions =
        noticeIds.length > 0
          ? await db
              .select()
              .from(depositDeductions)
              .where(inArray(depositDeductions.checkoutNoticeId, noticeIds))
          : [];

      const refunds =
        noticeIds.length > 0
          ? await db
              .select()
              .from(refundTransactions)
              .where(
                and(
                  eq(refundTransactions.residentId, resident.id),
                  inArray(refundTransactions.checkoutNoticeId, noticeIds)
                )
              )
          : [];

      return NextResponse.json({
        checkouts: notices,
        deductions,
        refunds,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      });
    }

    requirePermission(ctx, "resident:read", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const whereClause = propertyId
      ? and(
          eq(checkoutNotices.organizationId, ctx.organizationId),
          eq(checkoutNotices.propertyId, propertyId)
        )
      : eq(checkoutNotices.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(checkoutNotices)
      .where(whereClause);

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
      .where(whereClause)
      .orderBy(desc(checkoutNotices.createdAt))
      .limit(limit)
      .offset(offset);

    const noticeIds = notices.map((n) => n.id);
    const stayIds = notices.map((n) => n.stayId);
    const [deductions, inspections, refunds, refundApprovals] =
      noticeIds.length > 0
        ? await Promise.all([
            db
              .select()
              .from(depositDeductions)
              .where(
                and(
                  eq(depositDeductions.organizationId, ctx.organizationId),
                  inArray(depositDeductions.checkoutNoticeId, noticeIds)
                )
              ),
            db
              .select()
              .from(roomInspections)
              .where(
                and(
                  eq(roomInspections.organizationId, ctx.organizationId),
                  inArray(roomInspections.stayId, stayIds)
                )
              ),
            db
              .select()
              .from(refundTransactions)
              .where(
                and(
                  eq(refundTransactions.organizationId, ctx.organizationId),
                  inArray(refundTransactions.checkoutNoticeId, noticeIds)
                )
              ),
            db
              .select({
                id: approvalRequests.id,
                targetEntityId: approvalRequests.targetEntityId,
                amountPaise: approvalRequests.amountPaise,
                status: approvalRequests.status,
              })
              .from(approvalRequests)
              .where(
                and(
                  eq(approvalRequests.organizationId, ctx.organizationId),
                  eq(approvalRequests.requestType, "REFUND"),
                  inArray(approvalRequests.targetEntityId, noticeIds),
                  isNull(approvalRequests.consumedAt)
                )
              )
              .orderBy(desc(approvalRequests.createdAt)),
          ])
        : [[], [], [], []];

    return NextResponse.json({
      checkouts: notices,
      deductions,
      inspections,
      refunds,
      refundApprovals,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const noticeSchema = z.object({
  stayId: z.string().uuid(),
  expectedDepartureDate: z.string().datetime().optional(),
  reason: z.string().min(3).max(300),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = noticeSchema.parse(await request.json());
    const notice = await submitCheckoutNotice(db, ctx, {
      stayId: body.stayId,
      requestedDepartureDate: body.expectedDepartureDate
        ? new Date(body.expectedDepartureDate)
        : undefined,
      reason: body.reason,
    });
    return NextResponse.json({ notice }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
