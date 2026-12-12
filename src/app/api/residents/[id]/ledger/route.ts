import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { getResidentLedgerSummary } from "@/lib/services/finance";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;

    const [resident] = await db
      .select()
      .from(residents)
      .where(eq(residents.id, id))
      .limit(1);
    if (!resident) throw new NotFoundError("Resident not found");

    if (ctx.activeRole === "RESIDENT") {
      if (resident.userId !== ctx.userId) {
        throw new ForbiddenError("Cannot access another resident's ledger");
      }
    } else {
      requirePermission(ctx, "ledger:read", {
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
      });
    }

    const summary = await getResidentLedgerSummary(
      db,
      resident.organizationId,
      resident.id
    );
    return NextResponse.json({ resident, ...summary });
  } catch (error) {
    return handleApiError(error);
  }
}
