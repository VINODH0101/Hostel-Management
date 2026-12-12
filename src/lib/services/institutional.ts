import QRCode from "qrcode";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  attendanceMarks,
  attendanceSessions,
  guardianLinks,
  healthSafeguardingCases,
  leavePasses,
  messOptLogs,
  properties,
  residents,
  stays,
  visitorLogs,
} from "@/db/schema";
import { writeAuditLog, writeSensitiveAccessAudit } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { generateReferenceCode } from "@/lib/utils";

export async function linkGuardianToResident(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    guardianUserId: string;
    relationship: "PARENT" | "LEGAL_GUARDIAN";
    isVerified: boolean;
    adultConsentGranted?: boolean;
  }
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  requirePermission(ctx, "resident:write", {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
  });

  // Adult residents require explicit opt-in consent before guardians see records (PRD FR-22)
  const adultConsent = resident.isMinor ? true : Boolean(input.adultConsentGranted);

  const [link] = await dbClient
    .insert(guardianLinks)
    .values({
      organizationId: resident.organizationId,
      residentId: resident.id,
      guardianUserId: input.guardianUserId,
      relationship: input.relationship,
      isVerified: input.isVerified,
      adultConsentGranted: adultConsent,
    })
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "GUARDIAN_LINKED",
    entityType: "GuardianLink",
    entityId: link!.id,
    afterSafe: { isVerified: input.isVerified, adultConsent },
  });

  return link!;
}

export async function revokeGuardianLink(
  dbClient: AppDatabase,
  ctx: AuthContext,
  linkId: string,
  reason: string
) {
  const [link] = await dbClient
    .select()
    .from(guardianLinks)
    .where(eq(guardianLinks.id, linkId))
    .limit(1);
  if (!link) throw new NotFoundError("Guardian link not found");

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, link.residentId))
    .limit(1);

  const isResidentSelf =
    ctx.activeRole === "RESIDENT" && resident?.userId === ctx.userId;
  if (!isResidentSelf) {
    requirePermission(ctx, "resident:write", {
      organizationId: link.organizationId,
    });
  }

  const [revoked] = await dbClient
    .update(guardianLinks)
    .set({ revokedAt: new Date(), canApproveLeave: false })
    .where(eq(guardianLinks.id, link.id))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: link.organizationId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "GUARDIAN_LINK_REVOKED",
    entityType: "GuardianLink",
    entityId: link.id,
    reason,
  });

  return revoked!;
}

export async function applyForLeavePass(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    destination: string;
    reason: string;
    plannedExitAt: Date;
    expectedReturnAt: Date;
    requiresGuardianApproval?: boolean;
  }
) {
  if (input.expectedReturnAt <= input.plannedExitAt) {
    throw new AppError("Expected return time must be after planned exit time", 422);
  }

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  if (ctx.activeRole === "RESIDENT") {
    if (resident.userId !== ctx.userId) {
      throw new ForbiddenError("Cannot submit leave for another resident");
    }
  } else {
    requirePermission(ctx, "leave:approve_warden", {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
    });
  }

  const [activeStay] = await dbClient
    .select()
    .from(stays)
    .where(and(eq(stays.residentId, resident.id), eq(stays.status, "ACTIVE")))
    .limit(1);
  if (!activeStay) {
    throw new ConflictError("Only residents with an active stay can request a gate pass");
  }

  const needsGuardian = resident.isMinor || Boolean(input.requiresGuardianApproval);
  const validUntil = new Date(input.plannedExitAt.getTime() + 12 * 3600 * 1000);

  const [pass] = await dbClient
    .insert(leavePasses)
    .values({
      organizationId: activeStay.organizationId,
      propertyId: activeStay.propertyId,
      residentId: resident.id,
      stayId: activeStay.id,
      passCode: generateReferenceCode("PASS"),
      destination: input.destination,
      reason: input.reason,
      plannedExitAt: input.plannedExitAt,
      expectedReturnAt: input.expectedReturnAt,
      validUntil,
      requiresGuardianApproval: needsGuardian,
      status: needsGuardian ? "PENDING_GUARDIAN" : "PENDING_WARDEN",
    })
    .returning();

  return pass!;
}

export async function guardianDecideLeavePass(
  dbClient: AppDatabase,
  ctx: AuthContext,
  passId: string,
  decision: "APPROVE" | "REJECT",
  reason?: string
) {
  requirePermission(ctx, "leave:approve_guardian");

  const [pass] = await dbClient
    .select()
    .from(leavePasses)
    .where(eq(leavePasses.id, passId))
    .limit(1);
  if (!pass) throw new NotFoundError("Leave pass not found");

  const [link] = await dbClient
    .select()
    .from(guardianLinks)
    .where(
      and(
        eq(guardianLinks.guardianUserId, ctx.userId),
        eq(guardianLinks.residentId, pass.residentId),
        eq(guardianLinks.isVerified, true),
        isNull(guardianLinks.revokedAt)
      )
    )
    .limit(1);

  if (!link || !link.canApproveLeave) {
    throw new ForbiddenError(
      "Active, verified guardian authorization is required for this resident"
    );
  }

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, pass.residentId))
    .limit(1);

  if (!resident?.isMinor && !link.adultConsentGranted) {
    throw new ForbiddenError(
      "Adult resident has not consented to guardian leave approval"
    );
  }

  if (pass.status !== "PENDING_GUARDIAN") {
    throw new ConflictError(`Leave pass is currently ${pass.status}`);
  }

  const [updated] = await dbClient
    .update(leavePasses)
    .set({
      guardianApprovedByUserId: ctx.userId,
      guardianApprovedAt: new Date(),
      status: decision === "APPROVE" ? "PENDING_WARDEN" : "REJECTED",
      rejectionOrRevokeReason: decision === "REJECT" ? reason ?? "Declined by guardian" : null,
    })
    .where(eq(leavePasses.id, pass.id))
    .returning();

  return updated!;
}

export async function wardenDecideLeavePass(
  dbClient: AppDatabase,
  ctx: AuthContext,
  passId: string,
  decision: "APPROVE" | "REJECT" | "REVOKE",
  reason?: string
) {
  const [pass] = await dbClient
    .select()
    .from(leavePasses)
    .where(eq(leavePasses.id, passId))
    .limit(1);
  if (!pass) throw new NotFoundError("Leave pass not found");

  requirePermission(ctx, "leave:approve_warden", {
    organizationId: pass.organizationId,
    propertyId: pass.propertyId,
  });

  if (decision === "APPROVE") {
    if (pass.requiresGuardianApproval && !pass.guardianApprovedAt) {
      throw new ConflictError("Guardian approval must complete before warden approval");
    }
    if (pass.status !== "PENDING_WARDEN") {
      throw new ConflictError(`Leave pass is ${pass.status}`);
    }
  }

  const nextStatus =
    decision === "APPROVE"
      ? "APPROVED"
      : decision === "REVOKE"
        ? "REVOKED"
        : "REJECTED";

  const [updated] = await dbClient
    .update(leavePasses)
    .set({
      wardenApprovedByUserId: ctx.userId,
      wardenApprovedAt: decision === "APPROVE" ? new Date() : pass.wardenApprovedAt,
      status: nextStatus,
      rejectionOrRevokeReason:
        decision === "APPROVE" ? null : reason ?? `${decision} by warden`,
    })
    .where(eq(leavePasses.id, pass.id))
    .returning();

  const qrSvgDataUrl =
    nextStatus === "APPROVED"
      ? await QRCode.toDataURL(
          JSON.stringify({ passCode: updated!.passCode, id: updated!.id })
        )
      : null;

  await writeAuditLog(dbClient, {
    organizationId: pass.organizationId,
    propertyId: pass.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: `LEAVE_PASS_${nextStatus}`,
    entityType: "LeavePass",
    entityId: pass.id,
    reason: reason ?? null,
  });

  return { pass: updated!, qrSvgDataUrl };
}

export async function verifyAndScanGatePass(
  dbClient: AppDatabase,
  ctx: AuthContext,
  passCode: string,
  action: "EXIT" | "RETURN"
) {
  const [pass] = await dbClient
    .select()
    .from(leavePasses)
    .where(eq(leavePasses.passCode, passCode.trim().toUpperCase()))
    .limit(1);
  if (!pass) throw new NotFoundError("Gate pass code not found");

  requirePermission(ctx, "gate:verify", {
    organizationId: pass.organizationId,
    propertyId: pass.propertyId,
  });

  const now = new Date();

  if (action === "EXIT") {
    if (pass.status === "REVOKED" || pass.status === "REJECTED") {
      throw new ForbiddenError(`Pass was ${pass.status}`);
    }
    if (pass.status === "EXITED" || pass.status === "RETURNED") {
      throw new ConflictError(
        `Single-use exit violation: pass ${pass.passCode} was already used for exit`
      );
    }
    if (pass.status !== "APPROVED") {
      throw new ConflictError(`Pass is ${pass.status}, not APPROVED`);
    }
    if (pass.validUntil < now) {
      await dbClient
        .update(leavePasses)
        .set({ status: "EXPIRED" })
        .where(eq(leavePasses.id, pass.id));
      throw new ForbiddenError(`Pass ${pass.passCode} has expired`);
    }

    const [exited] = await dbClient
      .update(leavePasses)
      .set({
        status: "EXITED",
        actualExitAt: now,
        exitVerifiedByUserId: ctx.userId,
      })
      .where(and(eq(leavePasses.id, pass.id), eq(leavePasses.status, "APPROVED")))
      .returning();

    if (!exited) {
      throw new ConflictError("Pass exit processed concurrently");
    }

    return exited;
  }

  // RETURN scan
  if (pass.status !== "EXITED") {
    throw new ConflictError(`Cannot log return when pass status is ${pass.status}`);
  }

  const [returned] = await dbClient
    .update(leavePasses)
    .set({
      status: "RETURNED",
      actualReturnAt: now,
      returnVerifiedByUserId: ctx.userId,
    })
    .where(and(eq(leavePasses.id, pass.id), eq(leavePasses.status, "EXITED")))
    .returning();

  return returned!;
}

export async function recordRollCallAttendance(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    sessionDate: string; // YYYY-MM-DD
    sessionSlot: "MORNING" | "EVENING";
    marks: Array<{
      residentId: string;
      status: "PRESENT" | "ABSENT" | "APPROVED_LEAVE";
      correctionReason?: string;
    }>;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "attendance:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  // Residents on active approved/exited leave cannot be marked unexplained ABSENT
  const activeLeaves = await dbClient
    .select()
    .from(leavePasses)
    .where(
      and(
        eq(leavePasses.propertyId, property.id),
        inArray(leavePasses.status, ["APPROVED", "EXITED"])
      )
    );
  const leaveResidentIds = new Set(activeLeaves.map((l) => l.residentId));

  return dbClient.transaction(async (tx) => {
    let [session] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.propertyId, property.id),
          eq(attendanceSessions.sessionDate, input.sessionDate),
          eq(attendanceSessions.sessionSlot, input.sessionSlot)
        )
      )
      .limit(1);

    if (!session) {
      [session] = await tx
        .insert(attendanceSessions)
        .values({
          organizationId: property.organizationId,
          propertyId: property.id,
          sessionDate: input.sessionDate,
          sessionSlot: input.sessionSlot,
          conductedByUserId: ctx.userId,
        })
        .returning();
    }

    const savedMarks = [];
    for (const m of input.marks) {
      const effectiveStatus =
        m.status === "ABSENT" && leaveResidentIds.has(m.residentId)
          ? "APPROVED_LEAVE"
          : m.status;

      const [existingMark] = await tx
        .select()
        .from(attendanceMarks)
        .where(
          and(
            eq(attendanceMarks.sessionId, session!.id),
            eq(attendanceMarks.residentId, m.residentId)
          )
        )
        .limit(1);

      if (existingMark && existingMark.status !== effectiveStatus) {
        if (!m.correctionReason?.trim()) {
          throw new AppError(
            "Changing an existing attendance mark requires a correction reason",
            422
          );
        }
        const [updated] = await tx
          .update(attendanceMarks)
          .set({
            status: effectiveStatus,
            correctionReason: m.correctionReason,
            markedByUserId: ctx.userId,
            updatedAt: new Date(),
          })
          .where(eq(attendanceMarks.id, existingMark.id))
          .returning();

        await writeAuditLog(tx, {
          organizationId: property.organizationId,
          propertyId: property.id,
          actorUserId: ctx.userId,
          actorRole: ctx.activeRole,
          action: "ATTENDANCE_CORRECTED",
          entityType: "AttendanceMark",
          entityId: updated!.id,
          reason: m.correctionReason,
          beforeSafe: { status: existingMark.status },
          afterSafe: { status: effectiveStatus },
        });
        savedMarks.push(updated!);
      } else if (!existingMark) {
        const [inserted] = await tx
          .insert(attendanceMarks)
          .values({
            sessionId: session!.id,
            residentId: m.residentId,
            status: effectiveStatus,
            markedByUserId: ctx.userId,
          })
          .returning();
        savedMarks.push(inserted!);
      } else {
        savedMarks.push(existingMark);
      }
    }

    return {
      session: session!,
      marks: savedMarks,
      unexplainedMissingCount: savedMarks.filter((m) => m.status === "ABSENT")
        .length,
    };
  });
}

export async function logVisitorActivity(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    residentId?: string | null;
    visitorName: string;
    visitorPhone: string;
    purpose: string;
    idRefMasked?: string;
    action: "CHECK_IN" | "DENY" | "CHECK_OUT";
    visitorLogId?: string;
    denialReason?: string;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "visitor:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  if (input.action === "CHECK_OUT" && input.visitorLogId) {
    const [updated] = await dbClient
      .update(visitorLogs)
      .set({ status: "CHECKED_OUT", exitAt: new Date() })
      .where(
        and(
          eq(visitorLogs.id, input.visitorLogId),
          eq(visitorLogs.propertyId, property.id)
        )
      )
      .returning();
    if (!updated) throw new NotFoundError("Visitor log not found");
    return updated;
  }

  const [log] = await dbClient
    .insert(visitorLogs)
    .values({
      organizationId: property.organizationId,
      propertyId: property.id,
      residentId: input.residentId ?? null,
      visitorName: input.visitorName,
      visitorPhone: input.visitorPhone,
      purpose: input.purpose,
      idRefMasked: input.idRefMasked ?? null,
      status: input.action === "DENY" ? "DENIED" : "CHECKED_IN",
      denialReason: input.action === "DENY" ? input.denialReason ?? "Denied at gate" : null,
      entryAt: input.action === "CHECK_IN" ? new Date() : null,
      loggedByUserId: ctx.userId,
    })
    .returning();

  return log!;
}

export async function toggleMessMealOpt(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    residentId: string;
    mealDate: string;
    mealPeriod: "BREAKFAST" | "LUNCH" | "DINNER";
    optedIn: boolean;
    guestCount?: number;
  }
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  const isSelf = ctx.activeRole === "RESIDENT" && resident.userId === ctx.userId;
  if (!isSelf) {
    requirePermission(ctx, "mess:manage", {
      organizationId: resident.organizationId,
      propertyId: input.propertyId,
    });
  }

  const [existing] = await dbClient
    .select()
    .from(messOptLogs)
    .where(
      and(
        eq(messOptLogs.residentId, resident.id),
        eq(messOptLogs.mealDate, input.mealDate),
        eq(messOptLogs.mealPeriod, input.mealPeriod)
      )
    )
    .limit(1);

  if (existing) {
    const [updated] = await dbClient
      .update(messOptLogs)
      .set({
        optedIn: input.optedIn,
        guestCount: input.guestCount ?? existing.guestCount,
        updatedAt: new Date(),
      })
      .where(eq(messOptLogs.id, existing.id))
      .returning();
    return updated!;
  }

  const [created] = await dbClient
    .insert(messOptLogs)
    .values({
      organizationId: resident.organizationId,
      propertyId: input.propertyId,
      residentId: resident.id,
      mealDate: input.mealDate,
      mealPeriod: input.mealPeriod,
      optedIn: input.optedIn,
      guestCount: input.guestCount ?? 0,
    })
    .returning();

  return created!;
}

export async function createHealthSafeguardingRecord(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    residentId: string;
    caseType: "MEDICAL_ALERT" | "INCIDENT" | "SAFEGUARDING";
    severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    title: string;
    confidentialNotes: string;
    emergencyInstructions?: string;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  // Strictly enforces MEDICAL_SAFEGUARDING_OFFICER role (denies HOSTEL_OWNER automatically!)
  requirePermission(ctx, "health_safeguarding:write", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const [record] = await dbClient
    .insert(healthSafeguardingCases)
    .values({
      organizationId: property.organizationId,
      propertyId: property.id,
      residentId: input.residentId,
      caseType: input.caseType,
      severity: input.severity,
      title: input.title,
      confidentialNotes: input.confidentialNotes,
      emergencyInstructions: input.emergencyInstructions ?? null,
      createdByUserId: ctx.userId,
    })
    .returning();

  await writeSensitiveAccessAudit(dbClient, {
    organizationId: property.organizationId,
    propertyId: property.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    recordType: "HealthSafeguardingCase",
    recordId: record!.id,
    action: "CREATE",
    justification: `Logged ${input.caseType} case`,
  });

  return record!;
}

export async function listHealthSafeguardingRecords(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId: string,
  justification: string
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "health_safeguarding:read", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const cases = await dbClient
    .select()
    .from(healthSafeguardingCases)
    .where(eq(healthSafeguardingCases.propertyId, property.id))
    .orderBy(desc(healthSafeguardingCases.createdAt));

  await writeSensitiveAccessAudit(dbClient, {
    organizationId: property.organizationId,
    propertyId: property.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    recordType: "HealthSafeguardingCaseList",
    recordId: property.id,
    action: "READ",
    justification: justification || "Clinical roster review",
  });

  return cases;
}
