import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  beds,
  buildings,
  floors,
  invoices,
  refundTransactions,
  residents,
  roleAssignments,
  users,
} from "@/db/schema";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { registerOrganizationWithOwner } from "@/lib/services/organization";
import { checkInResident, createRoomWithBeds } from "@/lib/services/beds";
import {
  createOrResumeResidentOnboarding,
  resumeOnboardingByToken,
} from "@/lib/services/residents";
import {
  commitMigrationBatch,
  dryRunMigration,
  parseCsvText,
} from "@/lib/services/migration";
import {
  createOnlineGatewayOrder,
  generateBillingCycleForProperty,
  getFinancialReport,
  getResidentLedgerSummary,
  processSignedGatewayWebhook,
  recordConfirmedPayment,
  signGatewayWebhookPayload,
  verifyOfflinePaymentProof,
} from "@/lib/services/finance";
import {
  addDepositDeduction,
  approveOrRejectMakerChecker,
  completeHousekeepingTurnover,
  confirmPhysicalExitAndSettleRefund,
  disputeDepositDeduction,
  resolveDeductionDispute,
  submitCheckoutNotice,
} from "@/lib/services/checkout";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Phases 3, 4 & 5: Onboarding, CSV Migration, Billing, Webhooks & Deposit Settlement", () => {
  let db: AppDatabase;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const setup = await createMigratedTestDb();
    db = setup.db;
    cleanup = setup.cleanup;
  });

  afterEach(async () => {
    await cleanup();
  });

  async function setupHostel() {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Harmony Stays",
      contactEmail: "owner@harmony.in",
      contactPhone: "9888811111",
      ownerName: "Harmony Owner",
      password: "Password@123",
      propertyName: "Harmony Block A",
      propertyCode: "HRM1",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Kalyani Nagar",
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, org.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, org.property.id));

    const room = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "201",
      roomTypeName: "Twin",
      capacity: 4,
      monthlyRentPaise: 1_000_000, // ₹10,000
      depositPaise: 1_000_000, // ₹10,000
    });

    return { org, ownerCtx, beds: room.beds };
  }

  it("resumes interrupted onboarding without creating duplicate resident", async () => {
    const { org, ownerCtx } = await setupHostel();

    const first = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Ananya Iyer",
      phone: "9777711111",
      emergencyContactName: "Ramesh Iyer",
      emergencyContactPhone: "9777722222",
    });
    expect(first.resumed).toBe(false);

    // Resumed by staff
    const second = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Ananya R. Iyer",
      phone: "9777711111",
      email: "ananya@example.com",
      emergencyContactName: "Ramesh Iyer",
      emergencyContactPhone: "9777722222",
    });
    expect(second.resumed).toBe(true);
    expect(second.resident.id).toBe(first.resident.id);

    // Self-service resume by token
    const submitted = await resumeOnboardingByToken(
      db,
      second.resident.onboardingToken,
      { acceptAgreement: true, submitForVerification: true }
    );
    expect(submitted.onboardingStatus).toBe("SUBMITTED");
  });

  it("dry-runs CSV without writes and commits idempotently with provenance", async () => {
    const { org, ownerCtx } = await setupHostel();

    const csv = [
      "fullName,phone,email,emergencyContactName,emergencyContactPhone,bedCode,monthlyRentRupees,depositHeldRupees,openingDueRupees,checkInDate",
      "Riya Patel,9810000001,riya@test.in,Parent,9810000002,201-A,10000,10000,2500,2026-10-01",
      "Bad Row,badphone,bad@test.in,Parent,9810000003,NO-BED,-500,10000,0,2026-10-01",
    ].join("\n");

    const rows = parseCsvText(csv);
    const preview = await dryRunMigration(db, ownerCtx, {
      propertyId: org.property.id,
      rows,
    });

    expect(preview.validRows).toHaveLength(1);
    expect(preview.invalidRows).toHaveLength(1);
    expect(preview.totals.depositHeldPaise).toBe(1_000_000);
    expect(preview.totals.openingDuePaise).toBe(250_000);

    // Dry run must write ZERO residents
    const residentsAfterDryRun = await db
      .select()
      .from(residents)
      .where(eq(residents.organizationId, org.org.id));
    expect(residentsAfterDryRun).toHaveLength(0);

    // Commit skipping invalid rows
    const commit1 = await commitMigrationBatch(db, ownerCtx, {
      propertyId: org.property.id,
      idempotencyKey: "batch-nov-2026",
      sourceRegisterName: "Legacy Excel Oct 2026",
      asOfDate: new Date("2026-11-01T00:00:00Z"),
      rows,
      skipInvalidRows: true,
    });
    expect(commit1.idempotentReplay).toBe(false);

    // Repeat batch with same idempotencyKey creates zero duplicates
    const commit2 = await commitMigrationBatch(db, ownerCtx, {
      propertyId: org.property.id,
      idempotencyKey: "batch-nov-2026",
      sourceRegisterName: "Legacy Excel Oct 2026",
      asOfDate: new Date("2026-11-01T00:00:00Z"),
      rows,
      skipInvalidRows: true,
    });
    expect(commit2.idempotentReplay).toBe(true);

    const importedResidents = await db
      .select()
      .from(residents)
      .where(eq(residents.organizationId, org.org.id));
    expect(importedResidents).toHaveLength(1);
  });

  it("handles billing proration, signed webhooks, reversal, and separates deposits from revenue", async () => {
    const { org, ownerCtx, beds: roomBeds } = await setupHostel();

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Kabir Malhotra",
      phone: "9820000001",
      email: "kabir@test.in",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9820000002",
      createPortalAccount: true,
    });

    // Mid-month check-in on Nov 16 (15/30 days on ₹10,000 = ₹5,000)
    const stay = await checkInResident(db, ownerCtx, {
      bedId: roomBeds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-11-16T00:00:00Z"),
      billingStartDate: new Date("2026-11-16T00:00:00Z"),
      backdateAuthorizationReason: "Test historical billing cycle",
    });

    // Collect ₹10,000 Security Deposit
    await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 1_000_000,
      method: "UPI",
      category: "SECURITY_DEPOSIT",
      idempotencyKey: "dep-kabir-1",
    });

    // Generate Nov 2026 billing cycle twice (must be idempotent)
    const run1 = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-20T00:00:00Z"),
    });
    const run2 = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-20T00:00:00Z"),
    });
    expect(run1.createdCount).toBe(1);
    expect(run2.createdCount).toBe(0);
    expect(run2.skippedCount).toBe(1);

    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.residentId, resident.id));
    expect(inv!.totalPaise).toBe(500_000); // ₹5,000 prorated

    // Financial report must NOT count ₹10,000 deposit as operating revenue
    const reportBeforePay = await getFinancialReport(
      db,
      ownerCtx,
      org.property.id
    );
    expect(reportBeforePay.accrualBilledRevenuePaise).toBe(500_000);
    expect(reportBeforePay.cashOperatingCollectedPaise).toBe(0);
    expect(reportBeforePay.depositLiabilityPaise).toBe(1_000_000);

    // Resident submitting proof stays PENDING_VERIFICATION (cannot self-mark paid)
    const residentCtx = makeTestCtx(resident.userId!, "RESIDENT", org.org.id);
    const proof = await recordConfirmedPayment(db, residentCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 200_000, // ₹2,000 partial
      method: "UPI",
      idempotencyKey: "proof-kabir-1",
      utrReference: "UTR123456",
    });
    expect(proof.payment.status).toBe("PENDING_VERIFICATION");

    await verifyOfflinePaymentProof(db, ownerCtx, proof.payment.id, "APPROVE");

    // Online payment for remaining ₹3,000 via HMAC-signed webhook + duplicate replay
    const order = await createOnlineGatewayOrder(db, residentCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 300_000,
      method: "UPI",
      idempotencyKey: "gw-kabir-1",
    });

    const rawWebhook = JSON.stringify({
      event: "payment.captured",
      gatewayOrderId: order.gatewayOrderId,
      gatewayPaymentId: "pay_live_999",
      gatewayFeePaise: 4_500,
    });

    // Tampered signature rejected
    await expect(
      processSignedGatewayWebhook(db, rawWebhook, "bad-sig")
    ).rejects.toThrow(ForbiddenError);

    const sig = signGatewayWebhookPayload(rawWebhook);
    const wh1 = await processSignedGatewayWebhook(db, rawWebhook, sig);
    const wh2 = await processSignedGatewayWebhook(db, rawWebhook, sig);
    expect(wh1.idempotentReplay).toBe(false);
    expect(wh2.idempotentReplay).toBe(true);

    const ledger = await getResidentLedgerSummary(db, org.org.id, resident.id);
    expect(ledger.outstandingBalancePaise).toBe(0);
    expect(ledger.depositHeldPaise).toBe(1_000_000);

    // Reversal brings due back to ₹3,000
    const reversalBody = JSON.stringify({
      event: "payment.reversed",
      gatewayOrderId: order.gatewayOrderId,
      gatewayPaymentId: "pay_live_999",
    });
    await processSignedGatewayWebhook(
      db,
      reversalBody,
      signGatewayWebhookPayload(reversalBody)
    );
    const ledgerAfterRev = await getResidentLedgerSummary(
      db,
      org.org.id,
      resident.id
    );
    expect(ledgerAfterRev.outstandingBalancePaise).toBe(300_000);
  });

  it("enforces checkout dispute block, ₹10k - ₹2k = ₹8k settlement, maker-checker & housekeeping turnover", async () => {
    const { org, ownerCtx, beds: roomBeds } = await setupHostel();

    // Add an Accountant so maker != checker can be verified
    const [accUser] = await db
      .insert(users)
      .values({
        email: "acc@harmony.in",
        fullName: "Accountant Rao",
        passwordHash: "hash",
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: accUser!.id,
      organizationId: org.org.id,
      propertyId: org.property.id,
      role: "ACCOUNTANT",
    });
    const accCtx = makeTestCtx(
      accUser!.id,
      "ACCOUNTANT",
      org.org.id,
      org.property.id
    );

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Siddharth Menon",
      phone: "9830000001",
      email: "sid@test.in",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9830000002",
      createPortalAccount: true,
    });
    const residentCtx = makeTestCtx(resident.userId!, "RESIDENT", org.org.id);

    const stay = await checkInResident(db, ownerCtx, {
      bedId: roomBeds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
    });

    await recordConfirmedPayment(db, accCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 1_000_000, // ₹10,000
      method: "UPI",
      category: "SECURITY_DEPOSIT",
      idempotencyKey: "dep-sid-1",
    });

    const notice = await submitCheckoutNotice(db, residentCtx, {
      stayId: stay.id,
      reason: "Relocating for internship",
    });

    const { deduction } = await addDepositDeduction(db, accCtx, {
      checkoutNoticeId: notice.id,
      category: "DAMAGE",
      description: "Cupboard hinge repair",
      amountPaise: 200_000, // ₹2,000
    });

    // Resident disputes deduction -> blocks settlement
    await disputeDepositDeduction(
      db,
      residentCtx,
      deduction.id,
      "Hinge was loose on move-in"
    );

    await expect(
      confirmPhysicalExitAndSettleRefund(db, accCtx, {
        checkoutNoticeId: notice.id,
        refundAmountPaise: 800_000,
        refundMethod: "UPI",
        idempotencyKey: "rfnd-sid-1",
      })
    ).rejects.toThrow(ConflictError);

    // Owner resolves deduction at ₹2,000 approved -> refundable ₹8,000
    const resolvedNotice = await resolveDeductionDispute(
      db,
      ownerCtx,
      deduction.id,
      "APPROVED",
      "Verified against move-in baseline checklist"
    );
    expect(resolvedNotice.refundablePaise).toBe(800_000);

    // Refund ₹8,000 exceeds ₹1,000 maker-checker threshold -> returns PENDING approval
    const firstAttempt = await confirmPhysicalExitAndSettleRefund(db, accCtx, {
      checkoutNoticeId: notice.id,
      refundAmountPaise: 800_000,
      refundMethod: "UPI",
      idempotencyKey: "rfnd-sid-1",
    });
    expect(firstAttempt.pendingApproval).toBe(true);

    // Accountant cannot self-approve own request
    await expect(
      approveOrRejectMakerChecker(
        db,
        accCtx,
        firstAttempt.approvalRequest!.id,
        "APPROVED",
        "Self"
      )
    ).rejects.toThrow(ForbiddenError);

    // Owner approves maker-checker request
    await approveOrRejectMakerChecker(
      db,
      ownerCtx,
      firstAttempt.approvalRequest!.id,
      "APPROVED",
      "Approved refund ₹8,000"
    );

    const settled = await confirmPhysicalExitAndSettleRefund(db, accCtx, {
      checkoutNoticeId: notice.id,
      refundAmountPaise: 800_000,
      refundMethod: "UPI",
      idempotencyKey: "rfnd-sid-1",
      approvalRequestId: firstAttempt.approvalRequest!.id,
    });
    expect(settled.pendingApproval).toBe(false);
    expect(settled.refund?.amountPaise).toBe(800_000);

    // Duplicate refund call returns idempotent replay with 1 refund row in DB
    const replay = await confirmPhysicalExitAndSettleRefund(db, accCtx, {
      checkoutNoticeId: notice.id,
      refundAmountPaise: 800_000,
      refundMethod: "UPI",
      idempotencyKey: "rfnd-sid-1",
      approvalRequestId: firstAttempt.approvalRequest!.id,
    });
    expect(replay.idempotentReplay).toBe(true);

    const allRefunds = await db
      .select()
      .from(refundTransactions)
      .where(eq(refundTransactions.checkoutNoticeId, notice.id));
    expect(allRefunds).toHaveLength(1);

    // Bed must be CLEANING until housekeeping completes turnover
    const [bedCleaning] = await db
      .select()
      .from(beds)
      .where(eq(beds.id, roomBeds[0]!.id));
    expect(bedCleaning?.status).toBe("CLEANING");

    const ledgerAfter = await getResidentLedgerSummary(
      db,
      org.org.id,
      resident.id
    );
    expect(ledgerAfter.depositHeldPaise).toBe(0);

    // Complete housekeeping task -> bed becomes VACANT again
    const { housekeepingTasks } = await import("@/db/schema");
    const [task] = await db
      .select()
      .from(housekeepingTasks)
      .where(eq(housekeepingTasks.checkoutNoticeId, notice.id));
    await completeHousekeepingTurnover(db, ownerCtx, task!.id);

    const [bedVacant] = await db
      .select()
      .from(beds)
      .where(eq(beds.id, roomBeds[0]!.id));
    expect(bedVacant?.status).toBe("VACANT");
  });
});
