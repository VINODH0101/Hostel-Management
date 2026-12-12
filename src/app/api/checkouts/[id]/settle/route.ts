import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { confirmPhysicalExitAndSettleRefund } from "@/lib/services/checkout";

const settleSchema = z.object({
  refundAmountPaise: z.number().int().min(0),
  refundMethod: z.enum(["UPI", "BANK_TRANSFER", "CASH"]),
  idempotencyKey: z.string().min(4).max(120),
  approvalRequestId: z.string().uuid().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = settleSchema.parse(await request.json());
    const result = await confirmPhysicalExitAndSettleRefund(db, ctx, {
      checkoutNoticeId: id,
      ...body,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
