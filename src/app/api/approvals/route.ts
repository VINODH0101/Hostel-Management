import { NextResponse } from "next/server";
import { count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { approvalRequests, users } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { hasPermission } from "@/lib/rbac/policies";
import { approveOrRejectMakerChecker } from "@/lib/services/checkout";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "finance:report", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const { page, limit, offset } = parsePagination(new URL(request.url), 50, 100);
    const whereClause = eq(approvalRequests.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(approvalRequests)
      .where(whereClause);

    const rows = await db
      .select({
        id: approvalRequests.id,
        organizationId: approvalRequests.organizationId,
        propertyId: approvalRequests.propertyId,
        requestType: approvalRequests.requestType,
        targetEntityId: approvalRequests.targetEntityId,
        amountPaise: approvalRequests.amountPaise,
        reason: approvalRequests.reason,
        requestedByUserId: approvalRequests.requestedByUserId,
        requestedByName: users.fullName,
        status: approvalRequests.status,
        reviewedByUserId: approvalRequests.reviewedByUserId,
        reviewedAt: approvalRequests.reviewedAt,
        reviewNotes: approvalRequests.reviewNotes,
        consumedAt: approvalRequests.consumedAt,
        consumedByUserId: approvalRequests.consumedByUserId,
        createdAt: approvalRequests.createdAt,
      })
      .from(approvalRequests)
      .leftJoin(users, eq(approvalRequests.requestedByUserId, users.id))
      .where(whereClause)
      .orderBy(desc(approvalRequests.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      approvals: rows,
      currentUserId: ctx.userId,
      canApproveCurrentRole: hasPermission(
        ctx.activeRole,
        "finance:approve_maker_checker"
      ),
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const decideSchema = z.object({
  approvalRequestId: z.string().uuid(),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNotes: z.string().min(2).max(300),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = decideSchema.parse(await request.json());
    const updated = await approveOrRejectMakerChecker(
      db,
      ctx,
      body.approvalRequestId,
      body.decision,
      body.reviewNotes
    );
    return NextResponse.json({ approval: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
