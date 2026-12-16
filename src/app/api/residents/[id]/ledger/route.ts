import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { getResidentLedgerSummary } from "@/lib/services/finance";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const { page, limit, offset } = parsePagination(new URL(request.url), 50, 100);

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
    const { onboardingToken: _hiddenToken, ...safeResident } = resident;
    void _hiddenToken;
    const pagedEntries = summary.entries.slice(offset, offset + limit);

    return NextResponse.json({
      resident: safeResident,
      ...summary,
      entries: pagedEntries,
      pagination: buildPaginationMeta(page, limit, summary.entries.length),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
