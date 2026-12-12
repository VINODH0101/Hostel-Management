import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { updateBedStatus } from "@/lib/services/beds";

const patchBedSchema = z.object({
  status: z.enum(["VACANT", "CLEANING", "MAINTENANCE"]),
  reason: z.string().min(2).max(250),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = patchBedSchema.parse(await request.json());
    const bed = await updateBedStatus(db, ctx, id, body.status, body.reason);
    return NextResponse.json({ bed });
  } catch (error) {
    return handleApiError(error);
  }
}
