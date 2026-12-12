import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth, switchSessionRole } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";

export async function GET() {
  try {
    const ctx = await requireAuth();
    return NextResponse.json({ user: ctx });
  } catch (error) {
    return handleApiError(error);
  }
}

const switchSchema = z.object({
  assignmentId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = switchSchema.parse(await request.json());
    await switchSessionRole(ctx, body.assignmentId, db);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
