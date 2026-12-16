import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  acknowledgeDepositDeduction,
  disputeDepositDeduction,
  resolveDeductionDispute,
} from "@/lib/services/checkout";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ACKNOWLEDGE"),
  }),
  z.object({
    action: z.literal("DISPUTE"),
    reason: z.string().min(3).max(400),
  }),
  z.object({
    action: z.literal("RESOLVE"),
    decision: z.enum(["APPROVED", "WAIVED"]),
    resolutionNotes: z.string().min(3).max(400),
    revisedAmountPaise: z.number().int().min(0).optional(),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = actionSchema.parse(await request.json());

    if (body.action === "ACKNOWLEDGE") {
      const notice = await acknowledgeDepositDeduction(db, ctx, id);
      return NextResponse.json({ checkoutNotice: notice });
    }

    if (body.action === "DISPUTE") {
      const notice = await disputeDepositDeduction(db, ctx, id, body.reason);
      return NextResponse.json({ checkoutNotice: notice });
    }

    const notice = await resolveDeductionDispute(
      db,
      ctx,
      id,
      body.decision,
      body.resolutionNotes,
      body.revisedAmountPaise
    );
    return NextResponse.json({ checkoutNotice: notice });
  } catch (error) {
    return handleApiError(error);
  }
}
