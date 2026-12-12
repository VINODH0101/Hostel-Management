import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { verifyOfflinePaymentProof } from "@/lib/services/finance";

const verifySchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = verifySchema.parse(await request.json());
    const payment = await verifyOfflinePaymentProof(
      db,
      ctx,
      id,
      body.decision,
      body.reason
    );
    return NextResponse.json({ payment });
  } catch (error) {
    return handleApiError(error);
  }
}
