import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  roleAssignments,
  staffInvitations,
  users,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { inviteStaffMember } from "@/lib/services/organization";

export async function GET() {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "staff:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const assignments = await db
      .select({
        assignmentId: roleAssignments.id,
        userId: users.id,
        fullName: users.fullName,
        email: users.email,
        phone: users.phone,
        role: roleAssignments.role,
        propertyId: roleAssignments.propertyId,
        isActive: roleAssignments.isActive,
        revokedAt: roleAssignments.revokedAt,
        createdAt: roleAssignments.createdAt,
      })
      .from(roleAssignments)
      .innerJoin(users, eq(roleAssignments.userId, users.id))
      .where(eq(roleAssignments.organizationId, ctx.organizationId))
      .orderBy(desc(roleAssignments.createdAt));

    const invites = await db
      .select()
      .from(staffInvitations)
      .where(eq(staffInvitations.organizationId, ctx.organizationId))
      .orderBy(desc(staffInvitations.createdAt));

    const recentAudit = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, ctx.organizationId)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(30);

    return NextResponse.json({ assignments, invites, recentAudit });
  } catch (error) {
    return handleApiError(error);
  }
}

const inviteSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(100),
  role: z.enum([
    "HOSTEL_OWNER",
    "INSTITUTION_ADMIN",
    "HOSTEL_ADMIN",
    "WARDEN",
    "ACCOUNTANT",
    "SECURITY_STAFF",
    "MESS_STAFF",
    "MAINTENANCE_STAFF",
    "HOUSEKEEPING_STAFF",
    "ADMISSIONS_OFFICER",
    "MEDICAL_SAFEGUARDING_OFFICER",
  ]),
  propertyId: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = inviteSchema.parse(await request.json());
    const invite = await inviteStaffMember(db, ctx, body);
    return NextResponse.json({ invite }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
