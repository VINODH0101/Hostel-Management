import { pgEnum } from "drizzle-orm/pg-core";

export const propertyModeEnum = pgEnum("property_mode", [
  "PG",
  "PRIVATE_HOSTEL",
  "CO_LIVING",
  "COLLEGE_HOSTEL",
  "SCHOOL_BOARDING",
]);

export const roleTypeEnum = pgEnum("role_type", [
  "PLATFORM_SUPER_ADMIN",
  "SUPPORT_OPERATOR",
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
  "RESIDENT",
  "PARENT_GUARDIAN",
]);

export const bedStatusEnum = pgEnum("bed_status", [
  "VACANT",
  "RESERVED",
  "OCCUPIED",
  "CLEANING",
  "MAINTENANCE",
  "ARCHIVED",
]);

export const stayStatusEnum = pgEnum("stay_status", [
  "ACTIVE",
  "TRANSFERRED",
  "CHECKED_OUT",
  "CANCELLED",
]);

export const holdStatusEnum = pgEnum("hold_status", [
  "ACTIVE",
  "CONVERTED",
  "EXPIRED",
  "CANCELLED",
]);

export const onboardingStatusEnum = pgEnum("onboarding_status", [
  "INVITED",
  "IN_PROGRESS",
  "SUBMITTED",
  "VERIFIED",
  "REJECTED",
]);

export const billingCycleTypeEnum = pgEnum("billing_cycle_type", [
  "MONTHLY",
  "QUARTERLY",
  "SEMESTER",
  "ANNUAL",
]);

export const invoiceStatusEnum = pgEnum("invoice_status", [
  "DRAFT",
  "ISSUED",
  "PARTIAL",
  "PAID",
  "VOID",
]);

export const ledgerAccountTypeEnum = pgEnum("ledger_account_type", [
  "RECEIVABLE",
  "DEPOSIT_LIABILITY",
  "OPERATING_REVENUE",
  "EXPENSE",
]);

export const ledgerDirectionEnum = pgEnum("ledger_direction", [
  "DEBIT",
  "CREDIT",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "UPI",
  "CARD",
  "NETBANKING",
  "CASH",
  "BANK_TRANSFER",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "PENDING",
  "PENDING_VERIFICATION",
  "SUCCEEDED",
  "FAILED",
  "REVERSED",
  "REJECTED",
]);

export const checkoutStatusEnum = pgEnum("checkout_status", [
  "NOTICE_SUBMITTED",
  "INSPECTION_PENDING",
  "SETTLEMENT_REVIEW",
  "DISPUTED",
  "APPROVED",
  "COMPLETED",
]);

export const deductionStatusEnum = pgEnum("deduction_status", [
  "PROPOSED",
  "DISPUTED",
  "APPROVED",
  "WAIVED",
]);

export const approvalStatusEnum = pgEnum("approval_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

export const ticketPriorityEnum = pgEnum("ticket_priority", [
  "LOW",
  "MEDIUM",
  "HIGH",
  "EMERGENCY",
]);

export const ticketStatusEnum = pgEnum("ticket_status", [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "RESOLVED",
  "CLOSED",
  "REOPENED",
]);

export const leaveStatusEnum = pgEnum("leave_status", [
  "PENDING_GUARDIAN",
  "PENDING_WARDEN",
  "APPROVED",
  "REJECTED",
  "EXITED",
  "RETURNED",
  "EXPIRED",
  "REVOKED",
]);

export const attendanceStatusEnum = pgEnum("attendance_status", [
  "PRESENT",
  "ABSENT",
  "APPROVED_LEAVE",
]);

export const visitorStatusEnum = pgEnum("visitor_status", [
  "EXPECTED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "DENIED",
]);

export const subscriptionTierEnum = pgEnum("subscription_tier", [
  "FREE",
  "STARTER",
  "PROFESSIONAL",
  "BUSINESS",
  "INSTITUTIONAL",
]);

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "TRIALING",
  "ACTIVE",
  "PAST_DUE_GRACE",
  "SUSPENDED_READ_ONLY",
  "CANCELLED",
]);
