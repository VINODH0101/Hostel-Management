import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { transferResidentBed } from "@/lib/services/beds";

const transferSchema = z.object({
  targetBedId: z.string().uuid(),
  effectiveDate: z.string().datetime().optional(),
  reason: z.string().min(3).max(300),
  newMonthlyRentPaise: z.number().int().min(0).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = transferSchema.parse(await request.json());
    const result = await transferResidentBed(db, ctx, {
      stayId: id,
      targetBedId: body.targetBedId,
      effectiveDate: body.effectiveDate
        ? new Date(body.effectiveDate)
        : new Date(),
      reason: body.reason,
      newMonthlyRentPaise: body.newMonthlyRentPaise,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
