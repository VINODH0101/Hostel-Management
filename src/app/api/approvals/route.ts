import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { approvalRequests } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { approveOrRejectMakerChecker } from "@/lib/services/checkout";

export async function GET() {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "finance:report", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const rows = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.organizationId, ctx.organizationId))
      .orderBy(desc(approvalRequests.createdAt));

    return NextResponse.json({ approvals: rows });
  } catch (error) {
    return handleApiError(error);
  }
}

const decideSchema = z.object({
  approvalRequestId: z.string().uuid(),
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNotes: z.string().min(2).max(300),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = decideSchema.parse(await request.json());
    const updated = await approveOrRejectMakerChecker(
      db,
      ctx,
      body.approvalRequestId,
      body.decision,
      body.reviewNotes
    );
    return NextResponse.json({ approval: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
