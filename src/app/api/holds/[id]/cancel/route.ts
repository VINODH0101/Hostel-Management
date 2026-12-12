import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { cancelReservationHold } from "@/lib/services/beds";

const cancelSchema = z.object({
  reason: z.string().min(2).max(300),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = cancelSchema.parse(await request.json());
    const hold = await cancelReservationHold(db, ctx, id, body.reason);
    return NextResponse.json({ hold });
  } catch (error) {
    return handleApiError(error);
  }
}
