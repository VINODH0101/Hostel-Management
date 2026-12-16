import crypto from "node:crypto";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  beds,
  buildings,
  floors,
  organizations,
  organizationSubscriptions,
  properties,
  roleAssignments,
  staffInvitations,
  stays,
  supportAccessGrants,
  users,
  type EnabledModules,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import {
  hashPassword,
  requirePermission,
  revokeAllUserSessions,
  type AuthContext,
} from "@/lib/auth/session";
import {
  AppError,
  ConflictError,
  NotFoundError,
  QuotaExceededError,
} from "@/lib/errors";
import {
  getDefaultModulesForMode,
  ROLE_LABELS,
  type PropertyMode,
  type RoleType,
} from "@/lib/rbac/policies";
import { generateReferenceCode } from "@/lib/utils";

function hashVerificationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export const PLAN_CATALOG = {
  FREE: { maxBeds: 10, maxProperties: 1, monthlyPricePaise: 0, label: "Free" },
  STARTER: { maxBeds: 50, maxProperties: 1, monthlyPricePaise: 39_900, label: "Starter" },
  PROFESSIONAL: { maxBeds: 200, maxProperties: 3, monthlyPricePaise: 99_900, label: "Professional" },
  BUSINESS: { maxBeds: 750, maxProperties: 10, monthlyPricePaise: 249_900, label: "Business" },
  INSTITUTIONAL: {
    maxBeds: 100_000,
    maxProperties: 500,
    monthlyPricePaise: 0,
    label: "Institutional / Enterprise",
  },
} as const;

export type PlanTier = keyof typeof PLAN_CATALOG;

export async function registerOrganizationWithOwner(
  dbClient: AppDatabase,
  input: {
    orgName: string;
    contactEmail: string;
    contactPhone: string;
    ownerName: string;
    password: string;
    propertyName: string;
    propertyCode: string;
    mode: PropertyMode;
    city: string;
    state: string;
    addressLine: string;
    tier?: PlanTier;
  }
) {
  const tier = input.tier ?? "PROFESSIONAL";
  const plan = PLAN_CATALOG[tier];
  const slugBase = input.orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `${slugBase}-${generateReferenceCode("ORG").slice(-4).toLowerCase()}`;

  const passwordHash = await hashPassword(input.password);

  return dbClient.transaction(async (tx) => {
    const [existingUser] = await tx
      .select()
      .from(users)
      .where(eq(users.email, input.contactEmail.toLowerCase()))
      .limit(1);

    if (existingUser) {
      throw new ConflictError("An account with this email already exists");
    }

    const [org] = await tx
      .insert(organizations)
      .values({
        name: input.orgName,
        slug,
        contactEmail: input.contactEmail.toLowerCase(),
        contactPhone: input.contactPhone,
      })
      .returning();

    if (!org) throw new Error("Failed to create organization");

    const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    await tx.insert(organizationSubscriptions).values({
      organizationId: org.id,
      tier,
      status: tier === "FREE" ? "ACTIVE" : "TRIALING",
      maxBeds: plan.maxBeds,
      maxProperties: plan.maxProperties,
      monthlyPricePaise: plan.monthlyPricePaise,
      trialEndsAt: tier === "FREE" ? null : trialEndsAt,
    });

    const verificationToken = crypto.randomBytes(32).toString("hex");
    const verificationHash = hashVerificationToken(verificationToken);
    const verificationExpiry = new Date(Date.now() + 24 * 3600 * 1000);

    const [owner] = await tx
      .insert(users)
      .values({
        email: input.contactEmail.toLowerCase(),
        phone: input.contactPhone,
        fullName: input.ownerName,
        passwordHash,
        emailVerificationTokenHash: verificationHash,
        emailVerificationExpiresAt: verificationExpiry,
      })
      .returning();

    if (!owner) throw new Error("Failed to create owner user");

    const [property] = await tx
      .insert(properties)
      .values({
        organizationId: org.id,
        name: input.propertyName,
        code: input.propertyCode.toUpperCase(),
        mode: input.mode,
        addressLine: input.addressLine,
        city: input.city,
        state: input.state,
        enabledModules: getDefaultModulesForMode(input.mode),
      })
      .returning();

    if (!property) throw new Error("Failed to create property");

    const [building] = await tx
      .insert(buildings)
      .values({
        organizationId: org.id,
        propertyId: property.id,
        name: "Main Block",
      })
      .returning();

    if (!building) throw new Error("Failed to create building");

    await tx.insert(floors).values([
      {
        organizationId: org.id,
        propertyId: property.id,
        buildingId: building.id,
        label: "Ground Floor",
        sortOrder: 0,
      },
      {
        organizationId: org.id,
        propertyId: property.id,
        buildingId: building.id,
        label: "First Floor",
        sortOrder: 1,
      },
    ]);

    await tx.insert(roleAssignments).values({
      userId: owner.id,
      organizationId: org.id,
      propertyId: null,
      role: "HOSTEL_OWNER",
    });

    await writeAuditLog(tx, {
      organizationId: org.id,
      propertyId: property.id,
      actorUserId: owner.id,
      actorRole: "HOSTEL_OWNER",
      action: "ORGANIZATION_REGISTERED",
      entityType: "Organization",
      entityId: org.id,
      afterSafe: { orgName: org.name, tier, propertyCode: property.code },
    });

    return { org, owner, property, verificationToken };
  });
}

export async function verifyUserEmailByToken(
  dbClient: AppDatabase,
  rawToken: string
) {
  const token = rawToken.trim();
  if (!token) {
    throw new AppError("Invalid email verification token", 400, "INVALID_VERIFICATION_TOKEN");
  }

  const tokenHash = hashVerificationToken(token);
  const [user] = await dbClient
    .select()
    .from(users)
    .where(eq(users.emailVerificationTokenHash, tokenHash))
    .limit(1);

  if (!user) {
    throw new AppError(
      "Invalid or already used email verification link",
      400,
      "INVALID_VERIFICATION_TOKEN"
    );
  }

  if (user.emailVerificationExpiresAt && user.emailVerificationExpiresAt < new Date()) {
    throw new AppError(
      "Email verification link has expired. Please request a new link.",
      400,
      "VERIFICATION_EXPIRED"
    );
  }

  const verifiedAt = new Date();
  const [updated] = await dbClient
    .update(users)
    .set({
      emailVerifiedAt: verifiedAt,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
    })
    .where(eq(users.id, user.id))
    .returning();

  return {
    userId: updated!.id,
    email: updated!.email,
    fullName: updated!.fullName,
    emailVerifiedAt: updated!.emailVerifiedAt,
  };
}

export async function issueEmailVerificationToken(
  dbClient: AppDatabase,
  email: string
) {
  const normalized = email.trim().toLowerCase();
  const [user] = await dbClient
    .select()
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);

  if (!user || user.emailVerifiedAt) {
    return null;
  }

  const verificationToken = crypto.randomBytes(32).toString("hex");
  const verificationHash = hashVerificationToken(verificationToken);
  const verificationExpiry = new Date(Date.now() + 24 * 3600 * 1000);

  await dbClient
    .update(users)
    .set({
      emailVerificationTokenHash: verificationHash,
      emailVerificationExpiresAt: verificationExpiry,
    })
    .where(eq(users.id, user.id));

  return { user, verificationToken };
}

export async function assertBedQuotaAvailable(
  dbClient: AppDatabase,
  organizationId: string,
  additionalBeds: number
): Promise<void> {
  const [sub] = await dbClient
    .select()
    .from(organizationSubscriptions)
    .where(eq(organizationSubscriptions.organizationId, organizationId))
    .limit(1);

  if (!sub) return;
  if (sub.status === "SUSPENDED_READ_ONLY" || sub.status === "CANCELLED") {
    throw new QuotaExceededError(
      "Subscription is in read-only grace/suspended state. Exports remain available, but new beds cannot be added until renewed."
    );
  }

  const [bedCountRow] = await dbClient
    .select({ value: count() })
    .from(beds)
    .where(
      and(
        eq(beds.organizationId, organizationId),
        isNull(beds.archivedAt),
        ne(beds.status, "ARCHIVED")
      )
    );

  const currentBeds = Number(bedCountRow?.value ?? 0);
  if (currentBeds + additionalBeds > sub.maxBeds) {
    throw new QuotaExceededError(
      `Plan limit reached (${currentBeds}/${sub.maxBeds} beds). Upgrade your plan to add ${additionalBeds} more bed(s).`
    );
  }
}

export async function createPropertyWithHierarchy(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    code: string;
    mode: PropertyMode;
    addressLine: string;
    city: string;
    state: string;
    noticePeriodDays?: number;
    makerCheckerThresholdPaise?: number;
    enabledModules?: Partial<EnabledModules>;
  }
) {
  requirePermission(ctx, "property:manage", { organizationId: ctx.organizationId });
  if (!ctx.organizationId) {
    throw new AppError("Organization context required", 400);
  }
  const organizationId = ctx.organizationId;

  return dbClient.transaction(async (tx) => {
    const [sub] = await tx
      .select()
      .from(organizationSubscriptions)
      .where(eq(organizationSubscriptions.organizationId, organizationId))
      .limit(1);

    if (sub) {
      if (sub.status === "SUSPENDED_READ_ONLY" || sub.status === "CANCELLED") {
        throw new QuotaExceededError(
          "Subscription suspended: property exports are accessible, but new properties cannot be created."
        );
      }
      const [propCountRow] = await tx
        .select({ value: count() })
        .from(properties)
        .where(
          and(
            eq(properties.organizationId, organizationId),
            isNull(properties.archivedAt)
          )
        );
      const currentProps = Number(propCountRow?.value ?? 0);
      if (currentProps >= sub.maxProperties) {
        throw new QuotaExceededError(
          `Property quota exceeded (${currentProps}/${sub.maxProperties} on ${sub.tier} plan).`
        );
      }
    }

    const defaultModules = getDefaultModulesForMode(input.mode);
    const mergedModules: EnabledModules = {
      ...defaultModules,
      ...(input.enabledModules ?? {}),
    };

    const [property] = await tx
      .insert(properties)
      .values({
        organizationId,
        name: input.name,
        code: input.code.toUpperCase(),
        mode: input.mode,
        addressLine: input.addressLine,
        city: input.city,
        state: input.state,
        noticePeriodDays: input.noticePeriodDays ?? 30,
        makerCheckerThresholdPaise: input.makerCheckerThresholdPaise ?? 100_000,
        enabledModules: mergedModules,
      })
      .returning();

    if (!property) throw new Error("Property creation failed");

    const [building] = await tx
      .insert(buildings)
      .values({
        organizationId,
        propertyId: property.id,
        name: "Block A",
      })
      .returning();

    if (!building) throw new Error("Building creation failed");

    await tx.insert(floors).values([
      {
        organizationId,
        propertyId: property.id,
        buildingId: building.id,
        label: "Ground Floor",
        sortOrder: 0,
      },
      {
        organizationId,
        propertyId: property.id,
        buildingId: building.id,
        label: "First Floor",
        sortOrder: 1,
      },
    ]);

    await writeAuditLog(tx, {
      organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "PROPERTY_CREATED",
      entityType: "Property",
      entityId: property.id,
      afterSafe: { name: property.name, code: property.code, mode: property.mode },
    });

    return property;
  });
}

export async function archiveProperty(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId: string,
  reason: string
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);

  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "property:archive", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const [activeStayCount] = await dbClient
    .select({ value: count() })
    .from(stays)
    .where(and(eq(stays.propertyId, propertyId), eq(stays.status, "ACTIVE")));

  if (Number(activeStayCount?.value ?? 0) > 0) {
    throw new ConflictError(
      "Cannot archive a property with active resident stays. Transfer or check out residents first."
    );
  }

  const [updated] = await dbClient
    .update(properties)
    .set({ archivedAt: new Date() })
    .where(eq(properties.id, propertyId))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: property.organizationId,
    propertyId: property.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "PROPERTY_ARCHIVED",
    entityType: "Property",
    entityId: property.id,
    reason,
  });

  return updated;
}

export async function inviteStaffMember(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    email: string;
    fullName: string;
    role: RoleType;
    propertyId?: string | null;
  }
) {
  requirePermission(ctx, "staff:manage", {
    organizationId: ctx.organizationId,
    propertyId: input.propertyId ?? null,
  });
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  if (input.role === "PLATFORM_SUPER_ADMIN" || input.role === "SUPPORT_OPERATOR") {
    throw new AppError("Cannot invite platform-level roles inside a tenant org", 403);
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const token = `INV-${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const [existingPending] = await dbClient
    .select()
    .from(staffInvitations)
    .where(
      and(
        eq(staffInvitations.organizationId, ctx.organizationId),
        eq(staffInvitations.email, normalizedEmail),
        isNull(staffInvitations.acceptedAt),
        isNull(staffInvitations.revokedAt)
      )
    )
    .limit(1);

  const [invite] = existingPending
    ? await dbClient
        .update(staffInvitations)
        .set({
          fullName: input.fullName.trim(),
          role: input.role,
          propertyId: input.propertyId ?? null,
          token,
          expiresAt,
        })
        .where(eq(staffInvitations.id, existingPending.id))
        .returning()
    : await dbClient
        .insert(staffInvitations)
        .values({
          organizationId: ctx.organizationId,
          propertyId: input.propertyId ?? null,
          email: normalizedEmail,
          fullName: input.fullName.trim(),
          role: input.role,
          token,
          invitedByUserId: ctx.userId,
          expiresAt,
        })
        .returning();

  await writeAuditLog(dbClient, {
    organizationId: ctx.organizationId,
    propertyId: input.propertyId ?? null,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "STAFF_INVITED",
    entityType: "StaffInvitation",
    entityId: invite!.id,
    afterSafe: { email: normalizedEmail, role: input.role, refreshed: Boolean(existingPending) },
  });

  return invite!;
}

export async function getStaffInvitationPreview(
  dbClient: AppDatabase,
  token: string
) {
  const [invite] = await dbClient
    .select()
    .from(staffInvitations)
    .where(eq(staffInvitations.token, token))
    .limit(1);

  if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw new AppError("Invitation is invalid, expired, or revoked", 400);
  }

  const [org] = await dbClient
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, invite.organizationId))
    .limit(1);

  const [prop] = invite.propertyId
    ? await dbClient
        .select({ name: properties.name })
        .from(properties)
        .where(eq(properties.id, invite.propertyId))
        .limit(1)
    : [null];

  return {
    fullName: invite.fullName,
    email: invite.email,
    role: invite.role,
    roleLabel: ROLE_LABELS[invite.role],
    organizationName: org?.name ?? "HostelOps Organization",
    propertyName: prop?.name ?? "All Properties",
    expiresAt: invite.expiresAt,
  };
}

export async function revokeStaffInvitation(
  dbClient: AppDatabase,
  ctx: AuthContext,
  inviteId: string
) {
  const [invite] = await dbClient
    .select()
    .from(staffInvitations)
    .where(eq(staffInvitations.id, inviteId))
    .limit(1);
  if (!invite) throw new NotFoundError("Invitation not found");

  requirePermission(ctx, "staff:manage", {
    organizationId: invite.organizationId,
    propertyId: invite.propertyId,
  });

  if (invite.acceptedAt) {
    throw new ConflictError("Cannot revoke an invitation that has already been accepted");
  }

  const [updated] = await dbClient
    .update(staffInvitations)
    .set({ revokedAt: new Date() })
    .where(eq(staffInvitations.id, invite.id))
    .returning();

  return updated!;
}

export async function acceptStaffInvitation(
  dbClient: AppDatabase,
  token: string,
  password: string
) {
  return dbClient.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(staffInvitations)
      .where(eq(staffInvitations.token, token))
      .limit(1);

    if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new AppError("Invitation is invalid, expired, or revoked", 400);
    }

    let [user] = await tx
      .select()
      .from(users)
      .where(eq(users.email, invite.email))
      .limit(1);

    const passwordHash = await hashPassword(password);
    if (!user) {
      [user] = await tx
        .insert(users)
        .values({
          email: invite.email,
          fullName: invite.fullName,
          passwordHash,
          emailVerifiedAt: new Date(),
        })
        .returning();
    } else {
      [user] = await tx
        .update(users)
        .set({
          passwordHash,
          fullName: invite.fullName || user.fullName,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
          tokenVersion: user.tokenVersion + 1,
        })
        .where(eq(users.id, user.id))
        .returning();
    }

    const [assignment] = await tx
      .insert(roleAssignments)
      .values({
        userId: user!.id,
        organizationId: invite.organizationId,
        propertyId: invite.propertyId,
        role: invite.role,
        grantedByUserId: invite.invitedByUserId,
      })
      .returning();

    await tx
      .update(staffInvitations)
      .set({ acceptedAt: new Date() })
      .where(eq(staffInvitations.id, invite.id));

    await writeAuditLog(tx, {
      organizationId: invite.organizationId,
      propertyId: invite.propertyId,
      actorUserId: user!.id,
      actorRole: invite.role,
      action: "STAFF_INVITE_ACCEPTED",
      entityType: "RoleAssignment",
      entityId: assignment!.id,
    });

    return { user: user!, assignment: assignment! };
  });
}

export async function revokeStaffAccess(
  dbClient: AppDatabase,
  ctx: AuthContext,
  roleAssignmentId: string,
  reason: string
) {
  const [assignment] = await dbClient
    .select()
    .from(roleAssignments)
    .where(eq(roleAssignments.id, roleAssignmentId))
    .limit(1);

  if (!assignment) throw new NotFoundError("Role assignment not found");

  requirePermission(ctx, "staff:manage", {
    organizationId: assignment.organizationId,
    propertyId: assignment.propertyId,
  });

  if (assignment.userId === ctx.userId && assignment.role === "HOSTEL_OWNER") {
    throw new ConflictError("Owners cannot revoke their own primary ownership role");
  }

  await dbClient
    .update(roleAssignments)
    .set({ isActive: false, revokedAt: new Date() })
    .where(eq(roleAssignments.id, roleAssignmentId));

  await revokeAllUserSessions(assignment.userId, dbClient);

  await writeAuditLog(dbClient, {
    organizationId: assignment.organizationId,
    propertyId: assignment.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "STAFF_ACCESS_REVOKED",
    entityType: "RoleAssignment",
    entityId: assignment.id,
    reason,
    beforeSafe: { role: assignment.role, userId: assignment.userId, isActive: true },
    afterSafe: { isActive: false },
  });
}

export async function createSupportAccessGrant(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    organizationId: string;
    supportUserId: string;
    reason: string;
    durationHours: number;
  }
) {
  requirePermission(ctx, "support:grant_manage", {
    organizationId: ctx.activeRole === "PLATFORM_SUPER_ADMIN" ? null : input.organizationId,
  });

  if (input.durationHours < 1 || input.durationHours > 72) {
    throw new AppError("Support access duration must be between 1 and 72 hours", 400);
  }

  const expiresAt = new Date(Date.now() + input.durationHours * 3600 * 1000);
  const [grant] = await dbClient
    .insert(supportAccessGrants)
    .values({
      organizationId: input.organizationId,
      supportUserId: input.supportUserId,
      grantedByUserId: ctx.userId,
      reason: input.reason,
      expiresAt,
    })
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: input.organizationId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "SUPPORT_ACCESS_GRANTED",
    entityType: "SupportAccessGrant",
    entityId: grant!.id,
    reason: input.reason,
    afterSafe: {
      supportUserId: input.supportUserId,
      expiresAt: expiresAt.toISOString(),
    },
  });

  return grant!;
}

export async function updateOrganizationSubscription(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    organizationId: string;
    tier: PlanTier;
    status: "TRIALING" | "ACTIVE" | "PAST_DUE_GRACE" | "SUSPENDED_READ_ONLY" | "CANCELLED";
  }
) {
  requirePermission(ctx, "platform:admin");
  const plan = PLAN_CATALOG[input.tier];

  const [bedCountRow] = await dbClient
    .select({ value: count() })
    .from(beds)
    .where(
      and(
        eq(beds.organizationId, input.organizationId),
        isNull(beds.archivedAt),
        ne(beds.status, "ARCHIVED")
      )
    );

  const activeBeds = Number(bedCountRow?.value ?? 0);
  if (activeBeds > plan.maxBeds) {
    throw new ConflictError(
      `Cannot downgrade to ${plan.label} (${plan.maxBeds} beds max) while organization has ${activeBeds} active beds.`
    );
  }

  const [updated] = await dbClient
    .update(organizationSubscriptions)
    .set({
      tier: input.tier,
      status: input.status,
      maxBeds: plan.maxBeds,
      maxProperties: plan.maxProperties,
      monthlyPricePaise: plan.monthlyPricePaise,
      updatedAt: new Date(),
    })
    .where(eq(organizationSubscriptions.organizationId, input.organizationId))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: input.organizationId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "SUBSCRIPTION_UPDATED",
    entityType: "OrganizationSubscription",
    entityId: updated?.id ?? input.organizationId,
    afterSafe: { tier: input.tier, status: input.status },
  });

  return updated;
}

export async function updateOrganizationWhatsAppSettings(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    whatsappEnabled: boolean;
    whatsappPhoneNumberId?: string | null;
    whatsappBusinessNumber?: string | null;
  }
) {
  if (!ctx.organizationId) throw new AppError("Organization required", 400);
  requirePermission(ctx, "property:manage", {
    organizationId: ctx.organizationId,
  });

  const [existing] = await dbClient
    .select()
    .from(organizations)
    .where(eq(organizations.id, ctx.organizationId))
    .limit(1);
  if (!existing) throw new NotFoundError("Organization not found");

  const phoneNumberId = input.whatsappPhoneNumberId?.trim() || null;
  const businessNumber = input.whatsappBusinessNumber?.trim() || null;

  const [updated] = await dbClient
    .update(organizations)
    .set({
      whatsappEnabled: input.whatsappEnabled,
      whatsappPhoneNumberId: phoneNumberId,
      whatsappBusinessNumber: businessNumber,
    })
    .where(eq(organizations.id, existing.id))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: existing.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "WHATSAPP_SETTINGS_UPDATED",
    entityType: "Organization",
    entityId: existing.id,
    beforeSafe: {
      whatsappEnabled: existing.whatsappEnabled,
      whatsappPhoneNumberId: existing.whatsappPhoneNumberId,
      whatsappBusinessNumber: existing.whatsappBusinessNumber,
    },
    afterSafe: {
      whatsappEnabled: updated!.whatsappEnabled,
      whatsappPhoneNumberId: updated!.whatsappPhoneNumberId,
      whatsappBusinessNumber: updated!.whatsappBusinessNumber,
    },
  });

  return {
    whatsappEnabled: updated!.whatsappEnabled,
    whatsappPhoneNumberId: updated!.whatsappPhoneNumberId,
    whatsappBusinessNumber: updated!.whatsappBusinessNumber,
  };
}
