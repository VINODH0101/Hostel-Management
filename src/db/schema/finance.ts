import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import {
  approvalStatusEnum,
  billingCycleTypeEnum,
  checkoutStatusEnum,
  deductionStatusEnum,
  invoiceStatusEnum,
  ledgerAccountTypeEnum,
  ledgerDirectionEnum,
  paymentMethodEnum,
  paymentStatusEnum,
} from "./enums";
import { organizations, properties, users } from "./tenancy";
import { beds, residents, rooms, stays } from "./accommodation";

export const invoices = pgTable(
  "invoices",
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
    invoiceNumber: text("invoice_number").notNull(),
    cycleKey: text("cycle_key").notNull(), // e.g. "2026-12" or "OPENING-2026-12"
    cycleType: billingCycleTypeEnum("cycle_type").notNull().default("MONTHLY"),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    status: invoiceStatusEnum("status").notNull().default("ISSUED"),
    subtotalPaise: integer("subtotal_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    taxPaise: integer("tax_paise").notNull().default(0),
    totalPaise: integer("total_paise").notNull(),
    paidPaise: integer("paid_paise").notNull().default(0),
    notes: text("notes"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).defaultNow().notNull(),
    issuedByUserId: uuid("issued_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_invoice_number_per_org").on(
      table.organizationId,
      table.invoiceNumber
    ),
    uniqueIndex("uniq_invoice_per_stay_cycle")
      .on(table.stayId, table.cycleKey)
      .where(sql`${table.status} != 'VOID'`),
    index("idx_invoices_org_status").on(table.organizationId, table.status),
  ]
);

export const invoiceLineItems = pgTable("invoice_line_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  category: text("category").notNull(), // RENT | PRORATION | EXTRA | UTILITY | MESS | LATE_FEE | CONCESSION | OPENING_BALANCE | ADJUSTMENT
  description: text("description").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
});

export const ledgerEntries = pgTable(
  "ledger_entries",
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
    stayId: uuid("stay_id").references(() => stays.id),
    accountType: ledgerAccountTypeEnum("account_type").notNull(),
    direction: ledgerDirectionEnum("direction").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    referenceType: text("reference_type").notNull(), // INVOICE | PAYMENT | DEPOSIT_RECEIPT | DEDUCTION | REFUND | ADJUSTMENT | OPENING_BALANCE
    referenceId: text("reference_id").notNull(),
    description: text("description").notNull(),
    provenance: text("provenance"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_ledger_resident").on(table.organizationId, table.residentId, table.createdAt),
  ]
);

export const payments = pgTable(
  "payments",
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
    stayId: uuid("stay_id").references(() => stays.id),
    receiptNumber: text("receipt_number").notNull(),
    method: paymentMethodEnum("method").notNull(),
    status: paymentStatusEnum("status").notNull().default("PENDING"),
    category: text("category").notNull().default("RENT_DUES"), // RENT_DUES | SECURITY_DEPOSIT | ADVANCE
    amountPaise: integer("amount_paise").notNull(),
    gatewayFeePaise: integer("gateway_fee_paise").notNull().default(0),
    netAmountPaise: integer("net_amount_paise").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    gatewayOrderId: text("gateway_order_id"),
    gatewayPaymentId: text("gateway_payment_id"),
    utrReference: text("utr_reference"),
    proofStorageKey: text("proof_storage_key"),
    verifiedByUserId: uuid("verified_by_user_id").references(() => users.id),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    reversedByUserId: uuid("reversed_by_user_id").references(() => users.id),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason"),
    settlementBatchId: uuid("settlement_batch_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_payment_idempotency").on(
      table.organizationId,
      table.idempotencyKey
    ),
    uniqueIndex("uniq_gateway_payment_id")
      .on(table.gatewayPaymentId)
      .where(sql`${table.gatewayPaymentId} IS NOT NULL`),
    uniqueIndex("uniq_receipt_number_per_org").on(
      table.organizationId,
      table.receiptNumber
    ),
  ]
);

export const paymentAllocations = pgTable("payment_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  paymentId: uuid("payment_id")
    .notNull()
    .references(() => payments.id),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  amountPaise: integer("amount_paise").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const gatewaySettlements = pgTable("gateway_settlements", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  settlementRef: text("settlement_ref").notNull(),
  grossPaise: integer("gross_paise").notNull(),
  feePaise: integer("fee_paise").notNull(),
  netPaise: integer("net_paise").notNull(),
  status: text("status").notNull().default("UNMATCHED"), // MATCHED | UNMATCHED | DISCREPANCY
  notes: text("notes"),
  settledAt: timestamp("settled_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const expenses = pgTable("expenses", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  category: text("category").notNull(), // ELECTRICITY | WATER | MAINTENANCE | STAFF | HOUSEKEEPING | MESS | OTHER
  vendorName: text("vendor_name").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  expenseDate: timestamp("expense_date", { withTimezone: true }).notNull(),
  description: text("description").notNull(),
  receiptStorageKey: text("receipt_storage_key"),
  recordedByUserId: uuid("recorded_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const approvalRequests = pgTable("approval_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  requestType: text("request_type").notNull(), // REFUND | DISCOUNT | LEDGER_ADJUSTMENT
  targetEntityId: text("target_entity_id").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  reason: text("reason").notNull(),
  status: approvalStatusEnum("status").notNull().default("PENDING"),
  requestedByUserId: uuid("requested_by_user_id")
    .notNull()
    .references(() => users.id),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNotes: text("review_notes"),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  consumedByUserId: uuid("consumed_by_user_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const checkoutNotices = pgTable("checkout_notices", {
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
    .references(() => stays.id)
    .unique(),
  noticeSubmittedAt: timestamp("notice_submitted_at", { withTimezone: true }).notNull(),
  policyNoticeDays: integer("policy_notice_days").notNull(),
  expectedDepartureDate: timestamp("expected_departure_date", { withTimezone: true }).notNull(),
  actualExitAt: timestamp("actual_exit_at", { withTimezone: true }),
  status: checkoutStatusEnum("status").notNull().default("NOTICE_SUBMITTED"),
  reason: text("reason").notNull(),
  depositHeldPaise: integer("deposit_held_paise").notNull(),
  outstandingDuesPaise: integer("outstanding_dues_paise").notNull().default(0),
  approvedDeductionsPaise: integer("approved_deductions_paise").notNull().default(0),
  refundablePaise: integer("refundable_paise").notNull().default(0),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const roomInspections = pgTable("room_inspections", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id),
  stayId: uuid("stay_id")
    .notNull()
    .references(() => stays.id),
  roomId: uuid("room_id")
    .notNull()
    .references(() => rooms.id),
  bedId: uuid("bed_id")
    .notNull()
    .references(() => beds.id),
  inspectionType: text("inspection_type").notNull(), // MOVE_IN | MOVE_OUT
  checklist: jsonb("checklist")
    .$type<Array<{ item: string; condition: "GOOD" | "DAMAGED" | "MISSING"; notes?: string }>>()
    .notNull(),
  photoKeys: jsonb("photo_keys").$type<string[]>().notNull().default([]),
  residentAcknowledgedAt: timestamp("resident_acknowledged_at", { withTimezone: true }),
  inspectedByUserId: uuid("inspected_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const depositDeductions = pgTable("deposit_deductions", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  checkoutNoticeId: uuid("checkout_notice_id")
    .notNull()
    .references(() => checkoutNotices.id),
  category: text("category").notNull(), // DAMAGE | UNPAID_RENT | CLEANING | KEY_LOSS | NOTICE_SHORTFALL
  description: text("description").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  status: deductionStatusEnum("status").notNull().default("PROPOSED"),
  evidenceInspectionId: uuid("evidence_inspection_id").references(
    () => roomInspections.id
  ),
  disputeReason: text("dispute_reason"),
  disputedAt: timestamp("disputed_at", { withTimezone: true }),
  resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolutionNotes: text("resolution_notes"),
  residentAcknowledgedAt: timestamp("resident_acknowledged_at", {
    withTimezone: true,
  }),
  residentAcknowledgedByUserId: uuid("resident_acknowledged_by_user_id").references(
    () => users.id
  ),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const refundTransactions = pgTable(
  "refund_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    checkoutNoticeId: uuid("checkout_notice_id")
      .notNull()
      .references(() => checkoutNotices.id)
      .unique(),
    residentId: uuid("resident_id")
      .notNull()
      .references(() => residents.id),
    amountPaise: integer("amount_paise").notNull(),
    method: paymentMethodEnum("method").notNull(),
    referenceCode: text("reference_code").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    approvalRequestId: uuid("approval_request_id").references(
      () => approvalRequests.id
    ),
    refundedByUserId: uuid("refunded_by_user_id")
      .notNull()
      .references(() => users.id),
    refundedAt: timestamp("refunded_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uniq_refund_idempotency").on(
      table.organizationId,
      table.idempotencyKey
    ),
  ]
);

export const housekeepingTasks = pgTable("housekeeping_tasks", {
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
  bedId: uuid("bed_id").references(() => beds.id),
  checkoutNoticeId: uuid("checkout_notice_id").references(
    () => checkoutNotices.id
  ),
  assignedToUserId: uuid("assigned_to_user_id").references(() => users.id),
  taskType: text("task_type").notNull().default("TURNOVER"), // TURNOVER | ROUTINE | LAUNDRY
  status: text("status").notNull().default("OPEN"), // OPEN | IN_PROGRESS | COMPLETED
  checklist: jsonb("checklist")
    .$type<Array<{ item: string; done: boolean }>>()
    .notNull()
    .default([]),
  lostItemsNote: text("lost_items_note"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
