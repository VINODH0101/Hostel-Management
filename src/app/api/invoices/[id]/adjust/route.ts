import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { createLedgerAdjustment } from "@/lib/services/finance";

const adjustSchema = z.object({
  direction: z.enum(["CREDIT", "DEBIT"]),
  amountPaise: z.number().int().positive(),
  reason: z.string().min(3).max(300),
  approvalRequestId: z.string().uuid().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = adjustSchema.parse(await request.json());
    const result = await createLedgerAdjustment(db, ctx, {
      invoiceId: id,
      ...body,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
