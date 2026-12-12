import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { addDepositDeduction } from "@/lib/services/checkout";

const deductionSchema = z.object({
  category: z.enum([
    "DAMAGE",
    "UNPAID_RENT",
    "CLEANING",
    "KEY_LOSS",
    "NOTICE_SHORTFALL",
  ]),
  description: z.string().min(2).max(300),
  amountPaise: z.number().int().positive(),
  evidenceInspectionId: z.string().uuid().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = deductionSchema.parse(await request.json());
    const result = await addDepositDeduction(db, ctx, {
      checkoutNoticeId: id,
      ...body,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
