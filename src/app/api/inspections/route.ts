import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { recordRoomInspection } from "@/lib/services/checkout";

const inspectionSchema = z.object({
  stayId: z.string().uuid(),
  inspectionType: z.enum(["MOVE_IN", "MOVE_OUT"]),
  checklist: z.array(
    z.object({
      item: z.string().min(1),
      condition: z.enum(["GOOD", "DAMAGED", "MISSING"]),
      notes: z.string().optional(),
    })
  ),
  checkoutNoticeId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = inspectionSchema.parse(await request.json());
    const inspection = await recordRoomInspection(db, ctx, body);
    return NextResponse.json({ inspection }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
