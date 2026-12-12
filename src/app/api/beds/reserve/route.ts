import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { reserveBed } from "@/lib/services/beds";

const reserveSchema = z.object({
  bedId: z.string().uuid(),
  residentId: z.string().uuid(),
  expiresInHours: z.number().int().min(1).max(720).optional(),
  monthlyRentPaise: z.number().int().min(0).optional(),
  depositPaise: z.number().int().min(0).optional(),
  notes: z.string().max(400).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = reserveSchema.parse(await request.json());
    const hold = await reserveBed(db, ctx, body);
    return NextResponse.json({ hold }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
