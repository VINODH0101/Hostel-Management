import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { expenses } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { recordExpense } from "@/lib/services/finance";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "expense:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const whereClause = propertyId
      ? and(
          eq(expenses.organizationId, ctx.organizationId),
          eq(expenses.propertyId, propertyId)
        )
      : eq(expenses.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(expenses)
      .where(whereClause);

    const rows = await db
      .select()
      .from(expenses)
      .where(whereClause)
      .orderBy(desc(expenses.expenseDate))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      expenses: rows,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createExpenseSchema = z.object({
  propertyId: z.string().uuid(),
  category: z.string().min(2).max(50),
  vendorName: z.string().min(2).max(120),
  amountPaise: z.number().int().positive(),
  expenseDate: z.string().optional(),
  description: z.string().min(2).max(400),
  approvalRequestId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createExpenseSchema.parse(await request.json());
    const result = await recordExpense(db, ctx, {
      ...body,
      expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
    });
    if (result.pendingApproval) {
      return NextResponse.json(
        {
          pendingApproval: true,
          approvalRequest: result.approvalRequest,
        },
        { status: 202 }
      );
    }
    return NextResponse.json(
      { pendingApproval: false, expense: result.expense },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
