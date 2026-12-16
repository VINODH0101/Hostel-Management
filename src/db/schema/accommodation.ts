import { sql } from "drizzle-orm";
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
  bedStatusEnum,
  holdStatusEnum,
  onboardingStatusEnum,
  stayStatusEnum,
} from "./enums";
import { buildings, floors, organizations, properties, users } from "./tenancy";

export const roomTypes = pgTable("room_types", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  name: text("name").notNull(),
  capacity: integer("capacity").notNull(),
  defaultMonthlyRentPaise: integer("default_monthly_rent_paise").notNull(),
  defaultDepositPaise: integer("default_deposit_paise").notNull(),
  amenities: jsonb("amenities").$type<string[]>().notNull().default([]),
});

export const rooms = pgTable(
  "rooms",
  {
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
    floorId: uuid("floor_id")
      .notNull()
      .references(() => floors.id),
    roomTypeId: uuid("room_type_id")
      .notNull()
      .references(() => roomTypes.id),
    roomNumber: text("room_number").notNull(),
    genderPolicy: text("gender_policy").notNull().default("ANY"),
    isAccessible: boolean("is_accessible").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uniq_room_number_per_property").on(
      table.propertyId,
      table.roomNumber
    ),
  ]
);

export const beds = pgTable(
  "beds",
  {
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
    bedCode: text("bed_code").notNull(),
    status: bedStatusEnum("status").notNull().default("VACANT"),
    monthlyRentPaise: integer("monthly_rent_paise").notNull(),
    depositPaise: integer("deposit_paise").notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uniq_bed_code_per_property").on(table.propertyId, table.bedCode),
    index("idx_beds_property_status").on(table.propertyId, table.status),
  ]
);

export const residents = pgTable(
  "residents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    primaryPropertyId: uuid("primary_property_id")
      .notNull()
      .references(() => properties.id),
    userId: uuid("user_id").references(() => users.id),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    emergencyContactName: text("emergency_contact_name").notNull(),
    emergencyContactPhone: text("emergency_contact_phone").notNull(),
    isMinor: boolean("is_minor").notNull().default(false),
    guardianConsentVerified: boolean("guardian_consent_verified")
      .notNull()
      .default(false),
    whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(true),
    onboardingStatus: onboardingStatusEnum("onboarding_status")
      .notNull()
      .default("INVITED"),
    onboardingToken: text("onboarding_token").notNull().unique(),
    verificationNotes: text("verification_notes"),
    agreementAcceptedAt: timestamp("agreement_accepted_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_residents_org_phone").on(table.organizationId, table.phone),
  ]
);

export const residentDocuments = pgTable(
  "resident_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    docType: text("doc_type").notNull(), // COLLEGE_ID, PASSPORT, DRIVING_LICENSE, VOTER_ID, MASKED_ID, AGREEMENT
    docRefMasked: text("doc_ref_masked"), // e.g. last 4 chars only, minimized identity
    storageKey: text("storage_key").notNull(),
    originalFilename: text("original_filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    verificationStatus: text("verification_status").notNull().default("PENDING"), // PENDING | VERIFIED | REJECTED
    rejectionReason: text("rejection_reason"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("idx_res_docs_resident").on(table.residentId)]
);

export const storedFileBlobs = pgTable("stored_file_blobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  storageKey: text("storage_key").notNull().unique(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  dataBase64: text("data_base64").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reservationHolds = pgTable(
  "reservation_holds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    bedId: uuid("bed_id")
      .notNull()
      .references(() => beds.id),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    status: holdStatusEnum("status").notNull().default("ACTIVE"),
    monthlyRentPaise: integer("monthly_rent_paise").notNull(),
    depositPaise: integer("deposit_paise").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    notes: text("notes"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_active_hold_per_bed")
      .on(table.bedId)
      .where(sql`${table.status} = 'ACTIVE'`),
  ]
);

export const stays = pgTable(
  "stays",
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
    bedId: uuid("bed_id")
      .notNull()
      .references(() => beds.id),
    status: stayStatusEnum("status").notNull().default("ACTIVE"),
    checkInDate: timestamp("check_in_date", { withTimezone: true }).notNull(),
    billingStartDate: timestamp("billing_start_date", { withTimezone: true }).notNull(),
    plannedExitDate: timestamp("planned_exit_date", { withTimezone: true }),
    actualExitDate: timestamp("actual_exit_date", { withTimezone: true }),
    monthlyRentPaise: integer("monthly_rent_paise").notNull(),
    depositPaise: integer("deposit_paise").notNull(),
    keysIssued: boolean("keys_issued").notNull().default(false),
    rulesAcceptedAt: timestamp("rules_accepted_at", { withTimezone: true }),
    transferFromStayId: uuid("transfer_from_stay_id"),
    transferReason: text("transfer_reason"),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_active_stay_per_bed")
      .on(table.bedId)
      .where(sql`${table.status} = 'ACTIVE'`),
    uniqueIndex("uniq_active_stay_per_resident")
      .on(table.residentId)
      .where(sql`${table.status} = 'ACTIVE'`),
    index("idx_stays_org_prop").on(table.organizationId, table.propertyId, table.status),
  ]
);

export const migrationBatches = pgTable(
  "migration_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id),
    idempotencyKey: text("idempotency_key").notNull(),
    sourceRegisterName: text("source_register_name").notNull(),
    asOfDate: timestamp("as_of_date", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("DRY_RUN"), // DRY_RUN | COMMITTED | FAILED
    totalRows: integer("total_rows").notNull(),
    validRows: integer("valid_rows").notNull(),
    invalidRows: integer("invalid_rows").notNull(),
    totalOpeningRentPaise: integer("total_opening_rent_paise").notNull().default(0),
    totalOpeningDepositPaise: integer("total_opening_deposit_paise").notNull().default(0),
    reportJson: jsonb("report_json").$type<Record<string, unknown>>().notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_migration_batch_idempotency").on(
      table.organizationId,
      table.idempotencyKey
    ),
  ]
);
