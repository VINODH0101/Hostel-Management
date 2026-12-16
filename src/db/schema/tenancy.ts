import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import {
  propertyModeEnum,
  roleTypeEnum,
  subscriptionStatusEnum,
  subscriptionTierEnum,
} from "./enums";

export type EnabledModules = {
  attendance: boolean;
  leavePasses: boolean;
  visitors: boolean;
  guardianPortal: boolean;
  mess: boolean;
  utilities: boolean;
  housekeeping: boolean;
  inspections: boolean;
  safeguarding: boolean;
};

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone").notNull(),
  gstin: text("gstin"),
  invoiceSeq: integer("invoice_seq").notNull().default(0),
  receiptSeq: integer("receipt_seq").notNull().default(0),
  whatsappEnabled: boolean("whatsapp_enabled").notNull().default(false),
  whatsappPhoneNumberId: text("whatsapp_phone_number_id"),
  whatsappBusinessNumber: text("whatsapp_business_number"),
  isDemoData: boolean("is_demo_data").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const organizationSubscriptions = pgTable("organization_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id)
    .unique(),
  tier: subscriptionTierEnum("tier").notNull().default("FREE"),
  status: subscriptionStatusEnum("status").notNull().default("TRIALING"),
  maxBeds: integer("max_beds").notNull().default(10),
  maxProperties: integer("max_properties").notNull().default(1),
  monthlyPricePaise: integer("monthly_price_paise").notNull().default(0),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  graceEndsAt: timestamp("grace_ends_at", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const properties = pgTable(
  "properties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    code: text("code").notNull(),
    mode: propertyModeEnum("mode").notNull().default("PG"),
    addressLine: text("address_line").notNull(),
    city: text("city").notNull(),
    state: text("state").notNull(),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    noticePeriodDays: integer("notice_period_days").notNull().default(30),
    lateFeePaise: integer("late_fee_paise").notNull().default(0),
    makerCheckerThresholdPaise: integer("maker_checker_threshold_paise")
      .notNull()
      .default(100_000), // ₹1,000 default threshold for refund/discount dual approval
    retentionDaysAfterCheckout: integer("retention_days_after_checkout")
      .notNull()
      .default(365),
    enabledModules: jsonb("enabled_modules")
      .$type<EnabledModules>()
      .notNull()
      .default({
        attendance: false,
        leavePasses: false,
        visitors: false,
        guardianPortal: false,
        mess: false,
        utilities: true,
        housekeeping: true,
        inspections: true,
        safeguarding: false,
      }),
    amenities: jsonb("amenities").$type<string[]>().notNull().default([]),
    rulesText: text("rules_text")
      .notNull()
      .default("Maintain quiet hours after 10:30 PM. Visitors allowed at desk hours."),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uniq_property_code_per_org").on(table.organizationId, table.code),
    index("idx_properties_org").on(table.organizationId),
  ]
);

export const buildings = pgTable("buildings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const floors = pgTable("floors", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  buildingId: uuid("building_id")
    .notNull()
    .references(() => buildings.id),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  fullName: text("full_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  preferredLanguage: text("preferred_language").notNull().default("en"),
  isActive: boolean("is_active").notNull().default(true),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  emailVerificationTokenHash: text("email_verification_token_hash"),
  emailVerificationExpiresAt: timestamp("email_verification_expires_at", {
    withTimezone: true,
  }),
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  tokenVersion: integer("token_version").notNull().default(1),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    tokenVersion: integer("token_version").notNull(),
    activeRoleAssignmentId: uuid("active_role_assignment_id"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("idx_sessions_user").on(table.userId)]
);

export const roleAssignments = pgTable(
  "role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    organizationId: uuid("organization_id").references(() => organizations.id),
    propertyId: uuid("property_id").references(() => properties.id),
    role: roleTypeEnum("role").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    grantedByUserId: uuid("granted_by_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_roles_user_org").on(table.userId, table.organizationId),
  ]
);

export const staffInvitations = pgTable(
  "staff_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id").references(() => properties.id),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    role: roleTypeEnum("role").notNull(),
    token: text("token").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("idx_staff_invite_org").on(table.organizationId)]
);

export const supportAccessGrants = pgTable("support_access_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  supportUserId: uuid("support_user_id")
    .notNull()
    .references(() => users.id),
  grantedByUserId: uuid("granted_by_user_id")
    .notNull()
    .references(() => users.id),
  reason: text("reason").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id),
    propertyId: uuid("property_id").references(() => properties.id),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorRole: text("actor_role").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeSafe: jsonb("before_safe").$type<Record<string, unknown> | null>(),
    afterSafe: jsonb("after_safe").$type<Record<string, unknown> | null>(),
    reason: text("reason"),
    requestId: text("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_audit_org_created").on(table.organizationId, table.createdAt),
    index("idx_audit_entity").on(table.entityType, table.entityId),
  ]
);

export const sensitiveAccessAuditLogs = pgTable(
  "sensitive_access_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id").references(() => properties.id),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id),
    actorRole: text("actor_role").notNull(),
    recordType: text("record_type").notNull(),
    recordId: text("record_id").notNull(),
    action: text("action").notNull(),
    justification: text("justification").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_sensitive_audit_org").on(table.organizationId, table.createdAt),
  ]
);

export const authRateLimits = pgTable("auth_rate_limits", {
  id: uuid("id").defaultRandom().primaryKey(),
  bucketKey: text("bucket_key").notNull().unique(),
  count: integer("count").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
