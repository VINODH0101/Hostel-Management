import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { reversePayment } from "@/lib/services/finance";

const reverseSchema = z.object({
  reason: z.string().min(3).max(300),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = reverseSchema.parse(await request.json());
    const payment = await reversePayment(db, ctx, id, body.reason);
    return NextResponse.json({ payment });
  } catch (error) {
    return handleApiError(error);
  }
}
