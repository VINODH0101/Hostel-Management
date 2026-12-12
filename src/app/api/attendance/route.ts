import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attendanceMarks, attendanceSessions } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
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

    const sessions = await db
      .select()
      .from(attendanceSessions)
      .where(
        propertyId
          ? and(
              eq(attendanceSessions.organizationId, ctx.organizationId),
              eq(attendanceSessions.propertyId, propertyId)
            )
          : eq(attendanceSessions.organizationId, ctx.organizationId)
      )
      .orderBy(desc(attendanceSessions.sessionDate))
      .limit(20);

    const marks = await db.select().from(attendanceMarks);
    return NextResponse.json({ sessions, marks });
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
