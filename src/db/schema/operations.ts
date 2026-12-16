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
  attendanceStatusEnum,
  leaveStatusEnum,
  ticketPriorityEnum,
  ticketStatusEnum,
  visitorStatusEnum,
} from "./enums";
import { organizations, properties, users } from "./tenancy";
import { residents, rooms, stays } from "./accommodation";

export const maintenanceTickets = pgTable(
  "maintenance_tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    roomId: uuid("room_id").references(() => rooms.id),
    residentId: uuid("resident_id").references(() => residents.id),
    ticketCode: text("ticket_code").notNull(),
    category: text("category").notNull(), // PLUMBING | ELECTRICAL | FURNITURE | INTERNET | SAFETY | OTHER
    priority: ticketPriorityEnum("priority").notNull().default("MEDIUM"),
    status: ticketStatusEnum("status").notNull().default("OPEN"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    photoKeys: jsonb("photo_keys").$type<string[]>().notNull().default([]),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    reopenedCount: integer("reopened_count").notNull().default(0),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_ticket_code_per_org").on(
      table.organizationId,
      table.ticketCode
    ),
    index("idx_tickets_prop_status").on(table.propertyId, table.status, table.priority),
  ]
);

export const ticketEvents = pgTable("ticket_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  ticketId: uuid("ticket_id")
    .notNull()
    .references(() => maintenanceTickets.id),
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => users.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  comment: text("comment").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const announcements = pgTable("announcements", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id").references(() => properties.id),
  targetRoles: jsonb("target_roles").$type<string[]>().notNull().default(["ALL"]),
  title: text("title").notNull(),
  body: text("body").notNull(),
  isUrgent: boolean("is_urgent").notNull().default(false),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  publishedAt: timestamp("published_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notificationOutbox = pgTable(
  "notification_outbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id),
    channel: text("channel").notNull(), // IN_APP | EMAIL | WHATSAPP
    dedupKey: text("dedup_key").notNull(),
    previewTitle: text("preview_title").notNull(),
    safeBody: text("safe_body").notNull(),
    status: text("status").notNull().default("SENT"), // QUEUED | SENT | FAILED | SKIPPED_NO_CONSENT | FALLBACK_IN_APP
    failureReason: text("failure_reason"),
    externalMessageId: text("external_message_id"),
    deliveryMetadata: jsonb("delivery_metadata").$type<Record<string, unknown> | null>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_notification_dedup").on(
      table.organizationId,
      table.dedupKey
    ),
  ]
);

export const utilityMeterReadings = pgTable("utility_meter_readings", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  roomId: uuid("room_id")
    .notNull()
    .references(() => rooms.id),
  utilityType: text("utility_type").notNull().default("ELECTRICITY"), // ELECTRICITY | WATER | GAS
  billingPeriodKey: text("billing_period_key").notNull(),
  previousReading: integer("previous_reading").notNull(),
  currentReading: integer("current_reading").notNull(),
  isMeterReset: boolean("is_meter_reset").notNull().default(false),
  resetNote: text("reset_note"),
  unitsConsumed: integer("units_consumed").notNull(),
  ratePerUnitPaise: integer("rate_per_unit_paise").notNull(),
  totalChargePaise: integer("total_charge_paise").notNull(),
  photoStorageKey: text("photo_storage_key"),
  billedAt: timestamp("billed_at", { withTimezone: true }),
  recordedByUserId: uuid("recorded_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const guardianLinks = pgTable(
  "guardian_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    guardianUserId: uuid("guardian_user_id")
      .notNull()
      .references(() => users.id),
    relationship: text("relationship").notNull(), // PARENT | LEGAL_GUARDIAN
    isVerified: boolean("is_verified").notNull().default(false),
    adultConsentGranted: boolean("adult_consent_granted").notNull().default(false),
    canApproveLeave: boolean("can_approve_leave").notNull().default(true),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_guardian_resident").on(
      table.guardianUserId,
      table.residentId
    ),
  ]
);

export const leavePasses = pgTable(
  "leave_passes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    stayId: uuid("stay_id")
      .notNull()
      .references(() => stays.id),
    passCode: text("pass_code").notNull().unique(),
    destination: text("destination").notNull(),
    reason: text("reason").notNull(),
    plannedExitAt: timestamp("planned_exit_at", { withTimezone: true }).notNull(),
    expectedReturnAt: timestamp("expected_return_at", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    requiresGuardianApproval: boolean("requires_guardian_approval")
      .notNull()
      .default(false),
    guardianApprovedByUserId: uuid("guardian_approved_by_user_id").references(
      () => users.id
    ),
    guardianApprovedAt: timestamp("guardian_approved_at", { withTimezone: true }),
    wardenApprovedByUserId: uuid("warden_approved_by_user_id").references(
      () => users.id
    ),
    wardenApprovedAt: timestamp("warden_approved_at", { withTimezone: true }),
    status: leaveStatusEnum("status").notNull().default("PENDING_WARDEN"),
    rejectionOrRevokeReason: text("rejection_or_revoke_reason"),
    actualExitAt: timestamp("actual_exit_at", { withTimezone: true }),
    exitVerifiedByUserId: uuid("exit_verified_by_user_id").references(() => users.id),
    actualReturnAt: timestamp("actual_return_at", { withTimezone: true }),
    returnVerifiedByUserId: uuid("return_verified_by_user_id").references(
      () => users.id
    ),
    emergencyOverrideReason: text("emergency_override_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_leave_prop_status").on(table.propertyId, table.status),
  ]
);

export const attendanceSessions = pgTable(
  "attendance_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    sessionDate: text("session_date").notNull(), // YYYY-MM-DD in property timezone
    sessionSlot: text("session_slot").notNull(), // MORNING | EVENING
    conductedByUserId: uuid("conducted_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_attendance_session").on(
      table.propertyId,
      table.sessionDate,
      table.sessionSlot
    ),
  ]
);

export const attendanceMarks = pgTable(
  "attendance_marks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => attendanceSessions.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    status: attendanceStatusEnum("status").notNull(),
    correctionReason: text("correction_reason"),
    markedByUserId: uuid("marked_by_user_id")
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_attendance_resident_session").on(
      table.sessionId,
      table.residentId
    ),
  ]
);

export const visitorLogs = pgTable("visitor_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  residentId: uuid("resident_id").references(() => residents.id),
  visitorName: text("visitor_name").notNull(),
  visitorPhone: text("visitor_phone").notNull(),
  purpose: text("purpose").notNull(),
  idRefMasked: text("id_ref_masked"),
  status: visitorStatusEnum("status").notNull().default("EXPECTED"),
  denialReason: text("denial_reason"),
  entryAt: timestamp("entry_at", { withTimezone: true }),
  exitAt: timestamp("exit_at", { withTimezone: true }),
  loggedByUserId: uuid("logged_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const messSubscriptions = pgTable(
  "mess_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    planName: text("plan_name").notNull().default("STANDARD_VEG"),
    monthlyFeePaise: integer("monthly_fee_paise").notNull().default(350_000),
    allergyInstructions: text("allergy_instructions"),
    isActive: boolean("is_active").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_mess_sub_resident").on(table.propertyId, table.residentId),
  ]
);

export const messOptLogs = pgTable(
  "mess_opt_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    mealDate: text("meal_date").notNull(), // YYYY-MM-DD
    mealPeriod: text("meal_period").notNull(), // BREAKFAST | LUNCH | DINNER
    optedIn: boolean("opted_in").notNull(),
    guestCount: integer("guest_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_mess_opt_slot").on(
      table.residentId,
      table.mealDate,
      table.mealPeriod
    ),
  ]
);

export const healthSafeguardingCases = pgTable("health_safeguarding_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  residentId: uuid("resident_id")
    .notNull()
    .references(() => residents.id),
  caseType: text("case_type").notNull(), // MEDICAL_ALERT | INCIDENT | SAFEGUARDING
  severity: text("severity").notNull().default("MEDIUM"), // LOW | MEDIUM | HIGH | CRITICAL
  title: text("title").notNull(),
  confidentialNotes: text("confidential_notes").notNull(),
  emergencyInstructions: text("emergency_instructions"),
  status: text("status").notNull().default("OPEN"), // OPEN | ESCALATED | RESOLVED
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const supportCases = pgTable("support_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull().default("OPEN"), // OPEN | IN_PROGRESS | RESOLVED
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
