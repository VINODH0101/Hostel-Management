import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendanceMarks, attendanceSessions } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { recordRollCallAttendance } from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "attendance:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 20, 100);

    const whereClause = propertyId
      ? and(
          eq(attendanceSessions.organizationId, ctx.organizationId),
          eq(attendanceSessions.propertyId, propertyId)
        )
      : eq(attendanceSessions.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(attendanceSessions)
      .where(whereClause);

    const sessions = await db
      .select()
      .from(attendanceSessions)
      .where(whereClause)
      .orderBy(desc(attendanceSessions.sessionDate))
      .limit(limit)
      .offset(offset);

    const sessionIds = sessions.map((s) => s.id);
    const marks =
      sessionIds.length > 0
        ? await db
            .select()
            .from(attendanceMarks)
            .where(inArray(attendanceMarks.sessionId, sessionIds))
        : [];

    return NextResponse.json({
      sessions,
      marks,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const rollCallSchema = z.object({
  propertyId: z.string().uuid(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionSlot: z.enum(["MORNING", "EVENING"]),
  marks: z.array(
    z.object({
      residentId: z.string().uuid(),
      status: z.enum(["PRESENT", "ABSENT", "APPROVED_LEAVE"]),
      correctionReason: z.string().max(300).optional(),
    })
  ),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = rollCallSchema.parse(await request.json());
    const result = await recordRollCallAttendance(db, ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
