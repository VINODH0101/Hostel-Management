import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { checkInResident } from "@/lib/services/beds";

const checkInSchema = z.object({
  bedId: z.string().uuid(),
  residentId: z.string().uuid(),
  holdId: z.string().uuid().optional(),
  checkInDate: z.string().datetime().optional(),
  billingStartDate: z.string().datetime().optional(),
  keysIssued: z.boolean(),
  rulesAccepted: z.boolean(),
  monthlyRentPaise: z.number().int().min(0).optional(),
  depositPaise: z.number().int().min(0).optional(),
  backdateAuthorizationReason: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = checkInSchema.parse(await request.json());
    const stay = await checkInResident(db, ctx, {
      ...body,
      checkInDate: body.checkInDate ? new Date(body.checkInDate) : undefined,
      billingStartDate: body.billingStartDate
        ? new Date(body.billingStartDate)
        : undefined,
    });
    return NextResponse.json({ stay }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
