import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { verifyResidentOnboarding } from "@/lib/services/residents";

const verifySchema = z.object({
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
    const body = verifySchema.parse(await request.json());
    const updated = await verifyResidentOnboarding(
      db,
      ctx,
      id,
      body.decision,
      body.reason
    );
    const { onboardingToken: _hidden, ...safeResident } = updated;
    void _hidden;

    return NextResponse.json({
      resident: {
        ...safeResident,
        hasPortalAccount: Boolean(safeResident.userId),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
