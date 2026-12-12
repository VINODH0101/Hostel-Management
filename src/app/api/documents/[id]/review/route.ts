import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { reviewResidentDocument } from "@/lib/services/residents";

const reviewSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED"]),
  reason: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = reviewSchema.parse(await request.json());
    const document = await reviewResidentDocument(
      db,
      ctx,
      id,
      body.decision,
      body.reason
    );
    return NextResponse.json({ document });
  } catch (error) {
    return handleApiError(error);
  }
}
