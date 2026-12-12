import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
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
import { getEnv } from "@/lib/env";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export async function createOrResumeResidentOnboarding(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    fullName: string;
    phone: string;
    email?: string | null;
    emergencyContactName: string;
    emergencyContactPhone: string;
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
      const [updated] = await dbClient
        .update(residents)
        .set({
          fullName: input.fullName,
          email: normalizedEmail ?? existing.email,
          emergencyContactName: input.emergencyContactName,
          emergencyContactPhone: input.emergencyContactPhone,
          updatedAt: new Date(),
        })
        .where(eq(residents.id, existing.id))
        .returning();

      return { resident: updated!, resumed: true };
    }

    throw new ConflictError(
      `Resident with phone ${normalizedPhone} already exists (${existing.fullName})`,
      { existingResidentId: existing.id }
    );
  }

  return dbClient.transaction(async (tx) => {
    let portalUserId: string | null = null;
    if (input.createPortalAccount && normalizedEmail) {
      const [existingUser] = await tx
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (existingUser) {
        portalUserId = existingUser.id;
      } else {
        const passwordHash = await hashPassword(
          input.portalPassword ?? "Resident@123"
        );
        const [newUser] = await tx
          .insert(users)
          .values({
            email: normalizedEmail,
            phone: normalizedPhone,
            fullName: input.fullName,
            passwordHash,
          })
          .returning();
        portalUserId = newUser!.id;
      }

      await tx.insert(roleAssignments).values({
        userId: portalUserId,
        organizationId: ctx.organizationId!,
        propertyId: input.propertyId,
        role: "RESIDENT",
        grantedByUserId: ctx.userId,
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
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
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
  const [updated] = await dbClient
    .update(residents)
    .set({
      fullName: input.fullName ?? resident.fullName,
      email: input.email?.toLowerCase() ?? resident.email,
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
}

export async function savePrivateUpload(
  organizationId: string,
  subFolder: string,
  file: { name: string; type: string; buffer: Buffer }
): Promise<{ storageKey: string; sizeBytes: number }> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new AppError(
      `Unsupported file type "${file.type}". Allowed: JPEG, PNG, WebP, PDF.`,
      415
    );
  }
  if (file.buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new AppError("File exceeds 5 MB maximum upload limit", 413);
  }

  const ext = path.extname(file.name).replace(/[^a-zA-Z0-9.]/g, "") || ".bin";
  const storageKey = `${organizationId}/${subFolder}/${crypto.randomUUID()}${ext}`;
  const fullPath = path.resolve(getEnv().UPLOAD_DIR, storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, file.buffer);

  return { storageKey, sizeBytes: file.buffer.byteLength };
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

  const saved = await savePrivateUpload(resident.organizationId, `residents/${resident.id}`, {
    name: input.originalFilename,
    type: input.mimeType,
    buffer: input.buffer,
  });

  const [doc] = await dbClient
    .insert(residentDocuments)
    .values({
      organizationId: resident.organizationId,
      residentId: resident.id,
      docType: input.docType,
      docRefMasked: input.docRefMasked ?? null,
      storageKey: saved.storageKey,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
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

    await tx
      .update(residents)
      .set({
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
