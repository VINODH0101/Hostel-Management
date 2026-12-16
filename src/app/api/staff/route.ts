import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  organizations,
  properties,
  roleAssignments,
  staffInvitations,
  users,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { sendStaffInviteEmail } from "@/lib/notifications/email";
import { resolveAppBaseUrl } from "@/lib/notifications/whatsapp";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { ROLE_LABELS } from "@/lib/rbac/policies";
import {
  inviteStaffMember,
  revokeStaffInvitation,
} from "@/lib/services/organization";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "staff:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const [[assignTotalRow], assignments, [inviteTotalRow], invites, recentAudit] =
      await Promise.all([
        db
          .select({ value: count() })
          .from(roleAssignments)
          .where(eq(roleAssignments.organizationId, ctx.organizationId)),
        db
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
          .orderBy(desc(roleAssignments.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select({ value: count() })
          .from(staffInvitations)
          .where(eq(staffInvitations.organizationId, ctx.organizationId)),
        db
          .select({
            id: staffInvitations.id,
            organizationId: staffInvitations.organizationId,
            propertyId: staffInvitations.propertyId,
            email: staffInvitations.email,
            fullName: staffInvitations.fullName,
            role: staffInvitations.role,
            invitedByUserId: staffInvitations.invitedByUserId,
            expiresAt: staffInvitations.expiresAt,
            acceptedAt: staffInvitations.acceptedAt,
            revokedAt: staffInvitations.revokedAt,
            createdAt: staffInvitations.createdAt,
          })
          .from(staffInvitations)
          .where(eq(staffInvitations.organizationId, ctx.organizationId))
          .orderBy(desc(staffInvitations.createdAt))
          .limit(limit)
          .offset(offset),
        db
          .select()
          .from(auditLogs)
          .where(and(eq(auditLogs.organizationId, ctx.organizationId)))
          .orderBy(desc(auditLogs.createdAt))
          .limit(100),
      ]);

    return NextResponse.json({
      assignments,
      invites,
      recentAudit,
      pagination: {
        assignments: buildPaginationMeta(page, limit, Number(assignTotalRow?.value ?? 0)),
        invites: buildPaginationMeta(page, limit, Number(inviteTotalRow?.value ?? 0)),
      },
    });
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
    const { token, ...safeInvite } = invite;
    const invitePath = `/invite/${token}`;
    const inviteUrl = `${resolveAppBaseUrl(request)}${invitePath}`;

    const [[orgRow], [propRow]] = await Promise.all([
      db
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, invite.organizationId))
        .limit(1),
      invite.propertyId
        ? db
            .select({ name: properties.name })
            .from(properties)
            .where(eq(properties.id, invite.propertyId))
            .limit(1)
        : Promise.resolve([null]),
    ]);

    const emailDispatch = await sendStaffInviteEmail({
      to: invite.email,
      fullName: invite.fullName,
      roleLabel: ROLE_LABELS[invite.role],
      organizationName: orgRow?.name ?? "HostelOps Organization",
      propertyName: propRow?.name ?? "All Properties",
      inviteUrl,
    });

    return NextResponse.json(
      {
        invite: safeInvite,
        invitePath,
        emailDispatch,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireAuth();
    const inviteId = new URL(request.url).searchParams.get("inviteId")?.trim();
    if (!inviteId) {
      throw new AppError("inviteId query parameter is required", 400);
    }
    await revokeStaffInvitation(db, ctx, inviteId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
