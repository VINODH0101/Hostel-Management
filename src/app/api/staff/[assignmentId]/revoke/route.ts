import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { revokeStaffAccess } from "@/lib/services/organization";

const revokeSchema = z.object({
  reason: z.string().min(3).max(300),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ assignmentId: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { assignmentId } = await context.params;
    const body = revokeSchema.parse(await request.json());
    await revokeStaffAccess(db, ctx, assignmentId, body.reason);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
