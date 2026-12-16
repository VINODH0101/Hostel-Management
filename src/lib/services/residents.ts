import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  residentDocuments,
  residents,
  roleAssignments,
  users,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { hashPassword, requirePermission, type AuthContext } from "@/lib/auth/session";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { savePrivateUpload } from "@/lib/storage";

export { savePrivateUpload };

async function ensureResidentPortalUser(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  input: {
    organizationId: string;
    propertyId: string;
    grantedByUserId?: string;
    existingUserId?: string | null;
    fullName: string;
    email: string;
    phone: string;
    password?: string;
  }
): Promise<string> {
  const normalizedEmail = input.email.trim().toLowerCase();

  if (input.existingUserId) {
    if (input.password) {
      const passwordHash = await hashPassword(input.password);
      await tx
        .update(users)
        .set({
          passwordHash,
          fullName: input.fullName,
          phone: input.phone,
          emailVerifiedAt: new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
        })
        .where(eq(users.id, input.existingUserId));
    }
    return input.existingUserId;
  }

  const [existingUser] = await tx
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  let portalUserId: string;
  if (existingUser) {
    portalUserId = existingUser.id;
    const updates: Record<string, unknown> = {};
    if (!existingUser.emailVerifiedAt) {
      updates.emailVerifiedAt = new Date();
    }
    if (input.password) {
      updates.passwordHash = await hashPassword(input.password);
    }
    if (Object.keys(updates).length > 0) {
      await tx.update(users).set(updates).where(eq(users.id, existingUser.id));
    }
  } else {
    const passwordHash = await hashPassword(input.password ?? "Resident@123");
    const [newUser] = await tx
      .insert(users)
      .values({
        email: normalizedEmail,
        phone: input.phone,
        fullName: input.fullName,
        passwordHash,
        emailVerifiedAt: new Date(),
      })
      .returning();
    portalUserId = newUser!.id;
  }

  const [existingRole] = await tx
    .select({ id: roleAssignments.id })
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, portalUserId),
        eq(roleAssignments.organizationId, input.organizationId),
        eq(roleAssignments.role, "RESIDENT")
      )
    )
    .limit(1);

  if (!existingRole) {
    await tx.insert(roleAssignments).values({
      userId: portalUserId,
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      role: "RESIDENT",
      grantedByUserId: input.grantedByUserId ?? portalUserId,
    });
  }

  return portalUserId;
}

export async function createOrResumeResidentOnboarding(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    fullName: string;
    phone: string;
    email?: string | null;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    isMinor?: boolean;
    createPortalAccount?: boolean;
    portalPassword?: string;
  }
) {
  requirePermission(ctx, "resident:write", {
    organizationId: ctx.organizationId,
    propertyId: input.propertyId,
  });
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  const normalizedPhone = input.phone.trim();
  const normalizedEmail = input.email?.trim().toLowerCase() || null;
  const cleanEcName = input.emergencyContactName?.trim() ?? "";
  const cleanEcPhone = input.emergencyContactPhone?.trim() ?? "";

  const [existing] = await dbClient
    .select()
    .from(residents)
    .where(
      and(
        eq(residents.organizationId, ctx.organizationId),
        eq(residents.phone, normalizedPhone)
      )
    )
    .limit(1);

  if (existing) {
    if (
      existing.onboardingStatus === "INVITED" ||
      existing.onboardingStatus === "IN_PROGRESS" ||
      existing.onboardingStatus === "REJECTED"
    ) {
      // Resume interrupted onboarding without creating a duplicate resident record
      return dbClient.transaction(async (tx) => {
        const effectiveEmail = normalizedEmail ?? existing.email;
        let userId = existing.userId;
        if (input.createPortalAccount && effectiveEmail && !userId) {
          userId = await ensureResidentPortalUser(tx, {
            organizationId: ctx.organizationId!,
            propertyId: existing.primaryPropertyId,
            grantedByUserId: ctx.userId,
            fullName: input.fullName,
            email: effectiveEmail,
            phone: normalizedPhone,
            password: input.portalPassword,
          });
        }
        const [updated] = await tx
          .update(residents)
          .set({
            userId,
            fullName: input.fullName,
            email: effectiveEmail,
            emergencyContactName: cleanEcName || existing.emergencyContactName,
            emergencyContactPhone: cleanEcPhone || existing.emergencyContactPhone,
            updatedAt: new Date(),
          })
          .where(eq(residents.id, existing.id))
          .returning();

        return { resident: updated!, resumed: true };
      });
    }

    throw new ConflictError(
      `Resident with phone ${normalizedPhone} already exists (${existing.fullName})`,
      { existingResidentId: existing.id }
    );
  }

  return dbClient.transaction(async (tx) => {
    let portalUserId: string | null = null;
    if (input.createPortalAccount && normalizedEmail) {
      portalUserId = await ensureResidentPortalUser(tx, {
        organizationId: ctx.organizationId!,
        propertyId: input.propertyId,
        grantedByUserId: ctx.userId,
        fullName: input.fullName,
        email: normalizedEmail,
        phone: normalizedPhone,
        password: input.portalPassword,
      });
    }

    const onboardingToken = `ONB-${crypto.randomBytes(16).toString("hex")}`;
    const [resident] = await tx
      .insert(residents)
      .values({
        organizationId: ctx.organizationId!,
        primaryPropertyId: input.propertyId,
        userId: portalUserId,
        fullName: input.fullName,
        phone: normalizedPhone,
        email: normalizedEmail,
        emergencyContactName: cleanEcName,
        emergencyContactPhone: cleanEcPhone,
        isMinor: input.isMinor ?? false,
        onboardingStatus: "INVITED",
        onboardingToken,
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId: ctx.organizationId!,
      propertyId: input.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "RESIDENT_ONBOARDING_CREATED",
      entityType: "Resident",
      entityId: resident!.id,
      afterSafe: { fullName: resident!.fullName, status: resident!.onboardingStatus },
    });

    return { resident: resident!, resumed: false };
  });
}

export async function resumeOnboardingByToken(
  dbClient: AppDatabase,
  token: string,
  input: {
    fullName?: string;
    email?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    acceptAgreement?: boolean;
    submitForVerification?: boolean;
    portalPassword?: string;
  }
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.onboardingToken, token))
    .limit(1);

  if (!resident) throw new NotFoundError("Invalid onboarding invitation link");
  if (resident.onboardingStatus === "VERIFIED") {
    return resident;
  }

  const nextStatus = input.submitForVerification ? "SUBMITTED" : "IN_PROGRESS";
  const nextEmail = input.email?.trim().toLowerCase() || resident.email;
  const nextName = input.fullName?.trim() || resident.fullName;

  return dbClient.transaction(async (tx) => {
    let linkedUserId = resident.userId;
    if (nextEmail && (input.portalPassword || (input.submitForVerification && !linkedUserId))) {
      linkedUserId = await ensureResidentPortalUser(tx, {
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
        existingUserId: resident.userId,
        fullName: nextName,
        email: nextEmail,
        phone: resident.phone,
        password: input.portalPassword,
      });
    }

    const [updated] = await tx
      .update(residents)
      .set({
        userId: linkedUserId,
        fullName: nextName,
        email: nextEmail,
        emergencyContactName:
          input.emergencyContactName ?? resident.emergencyContactName,
        emergencyContactPhone:
          input.emergencyContactPhone ?? resident.emergencyContactPhone,
        agreementAcceptedAt: input.acceptAgreement
          ? resident.agreementAcceptedAt ?? new Date()
          : resident.agreementAcceptedAt,
        onboardingStatus: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(residents.id, resident.id))
      .returning();

    return updated!;
  });
}

export async function attachResidentDocument(
  dbClient: AppDatabase,
  input: {
    residentId: string;
    docType: string;
    docRefMasked?: string;
    originalFilename: string;
    mimeType: string;
    buffer: Buffer;
    actorCtx?: AuthContext | null;
    onboardingToken?: string;
  }
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  if (input.onboardingToken) {
    if (resident.onboardingToken !== input.onboardingToken) {
      throw new ForbiddenError("Onboarding token mismatch");
    }
    if (resident.onboardingStatus === "VERIFIED") {
      throw new ForbiddenError(
        "Onboarding is already verified; please sign in to upload additional documents"
      );
    }
  } else if (input.actorCtx) {
    const isSelf =
      input.actorCtx.activeRole === "RESIDENT" &&
      resident.userId === input.actorCtx.userId;
    if (!isSelf) {
      requirePermission(input.actorCtx, "resident:write", {
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
      });
    }
  } else {
    throw new ForbiddenError("Authorization required to upload document");
  }

  const saved = await savePrivateUpload(
    resident.organizationId,
    `residents/${resident.id}`,
    {
      name: input.originalFilename,
      type: input.mimeType,
      buffer: input.buffer,
    },
    dbClient
  );

  const [doc] = await dbClient
    .insert(residentDocuments)
    .values({
      organizationId: resident.organizationId,
      residentId: resident.id,
      docType: input.docType,
      docRefMasked: input.docRefMasked ?? null,
      storageKey: saved.storageKey,
      originalFilename: input.originalFilename,
      mimeType: saved.verifiedMimeType,
      sizeBytes: saved.sizeBytes,
      verificationStatus: "PENDING",
    })
    .returning();

  await dbClient
    .update(residents)
    .set({
      onboardingStatus:
        resident.onboardingStatus === "REJECTED" ||
        resident.onboardingStatus === "INVITED"
          ? "IN_PROGRESS"
          : resident.onboardingStatus,
      updatedAt: new Date(),
    })
    .where(eq(residents.id, resident.id));

  return doc!;
}

export async function reviewResidentDocument(
  dbClient: AppDatabase,
  ctx: AuthContext,
  documentId: string,
  decision: "VERIFIED" | "REJECTED",
  reason?: string
) {
  const [doc] = await dbClient
    .select()
    .from(residentDocuments)
    .where(eq(residentDocuments.id, documentId))
    .limit(1);
  if (!doc) throw new NotFoundError("Document not found");

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, doc.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  requirePermission(ctx, "resident:documents:verify", {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
  });

  if (decision === "REJECTED" && !reason?.trim()) {
    throw new AppError("Rejection reason is required so resident can retry", 422);
  }

  return dbClient.transaction(async (tx) => {
    const [updatedDoc] = await tx
      .update(residentDocuments)
      .set({
        verificationStatus: decision,
        rejectionReason: decision === "REJECTED" ? reason ?? null : null,
        reviewedByUserId: ctx.userId,
        reviewedAt: new Date(),
      })
      .where(eq(residentDocuments.id, doc.id))
      .returning();

    let linkedUserId = resident.userId;
    if (decision === "VERIFIED" && !linkedUserId && resident.email) {
      linkedUserId = await ensureResidentPortalUser(tx, {
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
        grantedByUserId: ctx.userId,
        fullName: resident.fullName,
        email: resident.email,
        phone: resident.phone,
      });
    }

    await tx
      .update(residents)
      .set({
        userId: linkedUserId,
        onboardingStatus: decision === "VERIFIED" ? "VERIFIED" : "REJECTED",
        verificationNotes: reason ?? null,
        updatedAt: new Date(),
      })
      .where(eq(residents.id, resident.id));

    await writeAuditLog(tx, {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: `DOCUMENT_${decision}`,
      entityType: "ResidentDocument",
      entityId: doc.id,
      reason: reason ?? null,
    });

    return updatedDoc!;
  });
}

export async function verifyResidentOnboarding(
  dbClient: AppDatabase,
  ctx: AuthContext,
  residentId: string,
  decision: "VERIFIED" | "REJECTED",
  reasonOrNotes?: string
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  requirePermission(ctx, "resident:documents:verify", {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
  });

  const cleanReason = reasonOrNotes?.trim() || "";
  if (decision === "REJECTED" && !cleanReason) {
    throw new AppError(
      "Please provide a reason so the resident knows what to update",
      422
    );
  }

  return dbClient.transaction(async (tx) => {
    let linkedUserId = resident.userId;
    if (decision === "VERIFIED") {
      if (!linkedUserId && resident.email) {
        linkedUserId = await ensureResidentPortalUser(tx, {
          organizationId: resident.organizationId,
          propertyId: resident.primaryPropertyId,
          grantedByUserId: ctx.userId,
          fullName: resident.fullName,
          email: resident.email,
          phone: resident.phone,
        });
      }

      await tx
        .update(residentDocuments)
        .set({
          verificationStatus: "VERIFIED",
          reviewedByUserId: ctx.userId,
          reviewedAt: new Date(),
        })
        .where(
          and(
            eq(residentDocuments.residentId, resident.id),
            eq(residentDocuments.verificationStatus, "PENDING")
          )
        );
    }

    const [updated] = await tx
      .update(residents)
      .set({
        userId: linkedUserId,
        onboardingStatus: decision,
        verificationNotes:
          cleanReason || (decision === "VERIFIED" ? "Verified by hostel desk" : null),
        updatedAt: new Date(),
      })
      .where(eq(residents.id, resident.id))
      .returning();

    await writeAuditLog(tx, {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action:
        decision === "VERIFIED"
          ? "RESIDENT_ONBOARDING_VERIFIED"
          : "RESIDENT_ONBOARDING_REJECTED",
      entityType: "Resident",
      entityId: resident.id,
      reason: cleanReason || null,
    });

    return updated!;
  });
}

export async function authorizeResidentDocumentRead(
  dbClient: AppDatabase,
  ctx: AuthContext,
  documentId: string
) {
  const [doc] = await dbClient
    .select()
    .from(residentDocuments)
    .where(eq(residentDocuments.id, documentId))
    .limit(1);
  if (!doc) throw new NotFoundError("Document not found");

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, doc.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  if (ctx.activeRole === "RESIDENT") {
    if (resident.userId !== ctx.userId) {
      throw new ForbiddenError("Cannot view another resident's document");
    }
    return doc;
  }

  requirePermission(ctx, "resident:documents:read", {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
  });

  return doc;
}

export async function regenerateResidentOnboardingLink(
  dbClient: AppDatabase,
  ctx: AuthContext,
  residentId: string
) {
  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  requirePermission(ctx, "resident:write", {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
  });

  if (resident.onboardingStatus === "VERIFIED") {
    throw new ConflictError(
      "Resident onboarding is already verified; onboarding link cannot be reissued"
    );
  }

  const onboardingToken = `ONB-${crypto.randomBytes(16).toString("hex")}`;
  await dbClient
    .update(residents)
    .set({
      onboardingToken,
      updatedAt: new Date(),
    })
    .where(eq(residents.id, resident.id));

  await writeAuditLog(dbClient, {
    organizationId: resident.organizationId,
    propertyId: resident.primaryPropertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "RESIDENT_ONBOARDING_LINK_ROTATED",
    entityType: "Resident",
    entityId: resident.id,
  });

  return {
    residentId: resident.id,
    onboardingPath: `/onboarding/${onboardingToken}`,
  };
}
