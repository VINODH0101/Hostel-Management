import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  approvalRequests,
  buildings,
  floors,
  invoiceLineItems,
  invoices,
  payments,
  properties,
  roleAssignments,
  users,
} from "@/db/schema";
import { AppError, ConflictError, ForbiddenError } from "@/lib/errors";
import { getZonedMonthBounds, inclusiveDayCount } from "@/lib/date";
import { registerOrganizationWithOwner } from "@/lib/services/organization";
import { checkInResident, createRoomWithBeds, transferResidentBed } from "@/lib/services/beds";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";
import {
  createLedgerAdjustment,
  generateBillingCycleForProperty,
  getResidentLedgerSummary,
  recordConfirmedPayment,
  recordExpense,
  reversePayment,
} from "@/lib/services/finance";
import {
  acknowledgeDepositDeduction,
  addDepositDeduction,
  approveOrRejectMakerChecker,
  confirmPhysicalExitAndSettleRefund,
  submitCheckoutNotice,
} from "@/lib/services/checkout";
import {
  escapeCsvCell,
  generateCsvString,
  generateExcelBuffer,
} from "@/lib/services/exports";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { detectFileTypeFromBytes, validateUploadContent } from "@/lib/storage/validation";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Production Readiness: Billing, Money Safety, Storage Validation & Exports", () => {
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

  async function seedPropertyAndSecondApprover(lateFeePaise = 0) {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Sapphire Test Group",
      contactEmail: "owner@sapphiretest.in",
      contactPhone: "9876501000",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Main Wing",
      propertyCode: "SAP1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "Koramangala",
    });

    if (lateFeePaise > 0) {
      await db
        .update(properties)
        .set({ lateFeePaise })
        .where(eq(properties.id, org.property.id));
    }

    const [coApprover] = await db
      .insert(users)
      .values({
        email: "director@sapphiretest.in",
        fullName: "Second Approver",
        phone: "9876501099",
        passwordHash: "hash",
        emailVerifiedAt: new Date(),
      })
      .returning();

    await db.insert(roleAssignments).values({
      userId: coApprover!.id,
      organizationId: org.org.id,
      propertyId: null,
      role: "INSTITUTION_ADMIN",
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const directorCtx = makeTestCtx(coApprover!.id, "INSTITUTION_ADMIN", org.org.id);

    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, org.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, org.property.id));

    const roomStandard = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "101",
      roomTypeName: "Standard",
      capacity: 2,
      monthlyRentPaise: 800_000, // ₹8,000
      depositPaise: 1_000_000, // ₹10,000
    });

    const roomExecutive = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "102",
      roomTypeName: "Executive",
      capacity: 2,
      monthlyRentPaise: 1_200_000, // ₹12,000
      depositPaise: 1_000_000,
    });

    return {
      org,
      ownerCtx,
      directorCtx,
      stdBeds: roomStandard.beds,
      execBeds: roomExecutive.beds,
    };
  }

  it("1. prevents transfer double-billing whether billing runs before or after mid-month transfer", async () => {
    const { org, ownerCtx, stdBeds, execBeds } = await seedPropertyAndSecondApprover();

    // Resident A: invoice issued BEFORE transfer, then transferred Nov 16, then billing runs again
    const { resident: resA } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Resident Before",
      phone: "9811100001",
      emergencyContactName: "Guardian A",
      emergencyContactPhone: "9811100002",
    });
    const stayA = await checkInResident(db, ownerCtx, {
      bedId: stdBeds[0]!.id,
      residentId: resA.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-11-01T00:00:00Z"),
      backdateAuthorizationReason: "Nov 1 check-in",
    });

    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-01T06:00:00Z"),
    });

    await transferResidentBed(db, ownerCtx, {
      stayId: stayA.id,
      targetBedId: execBeds[0]!.id,
      effectiveDate: new Date("2026-11-16T06:00:00Z"),
      reason: "Mid-month upgrade",
    });

    // Re-running November billing MUST NOT create a second overlapping invoice for the new stay
    const secondRun = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-20T06:00:00Z"),
    });
    expect(secondRun.createdCount).toBe(0);

    const ledgerA = await getResidentLedgerSummary(db, org.org.id, resA.id);
    // ₹8,000 original invoice + ₹2,000 differential = ₹10,000 (1,000,000p), NOT ₹16,000!
    expect(ledgerA.outstandingBalancePaise).toBe(1_000_000);

    const invsA = await db
      .select()
      .from(invoices)
      .where(eq(invoices.residentId, resA.id));
    expect(invsA).toHaveLength(1);

    // Resident B: transferred Nov 16 BEFORE billing runs, then November billing runs
    const { resident: resB } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Resident After",
      phone: "9811100003",
      emergencyContactName: "Guardian B",
      emergencyContactPhone: "9811100004",
    });
    const stayB = await checkInResident(db, ownerCtx, {
      bedId: stdBeds[1]!.id,
      residentId: resB.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-11-01T00:00:00Z"),
      backdateAuthorizationReason: "Nov 1 check-in",
    });

    await transferResidentBed(db, ownerCtx, {
      stayId: stayB.id,
      targetBedId: execBeds[1]!.id,
      effectiveDate: new Date("2026-11-16T06:00:00Z"),
      reason: "Pre-billing upgrade",
    });

    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-25T06:00:00Z"),
    });

    const ledgerB = await getResidentLedgerSummary(db, org.org.id, resB.id);
    // Stay 1 billed Nov 1-15 (15/30 * 800,000 = 400,000) + Stay 2 billed Nov 16-30 (15/30 * 1,200,000 = 600,000) = 1,000,000p
    expect(ledgerB.outstandingBalancePaise).toBe(1_000_000);
  });

  it("2. enforces single-use, target-bound, exact-amount-bound maker-checker approvals", async () => {
    const { org, ownerCtx, directorCtx, stdBeds } = await seedPropertyAndSecondApprover();

    const { resident: res1 } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Credit Target 1",
      phone: "9811100010",
      emergencyContactName: "G1",
      emergencyContactPhone: "9811100011",
    });
    const stay1 = await checkInResident(db, ownerCtx, {
      bedId: stdBeds[0]!.id,
      residentId: res1.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      billingStartDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Backdated check-in for full-cycle test setup",
    });

    const { resident: res2 } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Credit Target 2",
      phone: "9811100012",
      emergencyContactName: "G2",
      emergencyContactPhone: "9811100013",
    });
    await checkInResident(db, ownerCtx, {
      bedId: stdBeds[1]!.id,
      residentId: res2.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      billingStartDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Backdated check-in for full-cycle test setup",
    });

    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-12-01T06:00:00Z"),
    });

    const [inv1] = await db.select().from(invoices).where(eq(invoices.residentId, res1.id));
    const [inv2] = await db.select().from(invoices).where(eq(invoices.residentId, res2.id));

    // Request ₹2,000 (200,000p) credit (> ₹1,000 threshold)
    const reqRes = await createLedgerAdjustment(db, ownerCtx, {
      invoiceId: inv1!.id,
      direction: "CREDIT",
      amountPaise: 200_000,
      reason: "Goodwill credit note",
    });
    expect(reqRes.pendingApproval).toBe(true);
    if (!("approvalRequest" in reqRes) || !reqRes.approvalRequest) {
      throw new Error("Expected maker-checker approvalRequest");
    }
    const approvalId = reqRes.approvalRequest.id;

    // Self-approval blocked
    await expect(
      approveOrRejectMakerChecker(db, ownerCtx, approvalId, "APPROVED", "Self approve")
    ).rejects.toThrow(ForbiddenError);

    // Director approves ₹2,000 credit for inv1
    await approveOrRejectMakerChecker(db, directorCtx, approvalId, "APPROVED", "Verified by director");

    // Cannot reuse ₹2,000 approval for a ₹3,500 credit on inv1
    await expect(
      createLedgerAdjustment(db, ownerCtx, {
        invoiceId: inv1!.id,
        direction: "CREDIT",
        amountPaise: 350_000,
        reason: "Inflated credit",
        approvalRequestId: approvalId,
      })
    ).rejects.toThrow(ForbiddenError);

    // Cannot apply inv1's approval to inv2
    await expect(
      createLedgerAdjustment(db, ownerCtx, {
        invoiceId: inv2!.id,
        direction: "CREDIT",
        amountPaise: 200_000,
        reason: "Cross-target reuse",
        approvalRequestId: approvalId,
      })
    ).rejects.toThrow(ForbiddenError);

    // Exact match succeeds once
    const applied = await createLedgerAdjustment(db, ownerCtx, {
      invoiceId: inv1!.id,
      direction: "CREDIT",
      amountPaise: 200_000,
      reason: "Goodwill credit note",
      approvalRequestId: approvalId,
    });
    expect(applied.pendingApproval).toBe(false);

    // Second reuse on same invoice is rejected (already consumed)
    await expect(
      createLedgerAdjustment(db, ownerCtx, {
        invoiceId: inv1!.id,
        direction: "CREDIT",
        amountPaise: 200_000,
        reason: "Double redeem",
        approvalRequestId: approvalId,
      })
    ).rejects.toThrow(ForbiddenError);

    // Even if remaining balance later drops below ₹2,000, replaying a consumed approval still throws ForbiddenError
    await recordConfirmedPayment(db, ownerCtx, {
      residentId: res1.id,
      stayId: stay1.id,
      amountPaise: 450_000,
      method: "CASH",
      category: "RENT_DUES",
      idempotencyKey: "pay-after-credit-1",
    });
    await expect(
      createLedgerAdjustment(db, ownerCtx, {
        invoiceId: inv1!.id,
        direction: "CREDIT",
        amountPaise: 200_000,
        reason: "Replay after balance drop",
        approvalRequestId: approvalId,
      })
    ).rejects.toThrow(ForbiddenError);

    const [consumedRow] = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, approvalId));
    expect(consumedRow?.consumedAt).not.toBeNull();
  });

  it("3 & 4. calculates IST midnight proration accurately and applies property late fee once per cycle", async () => {
    const { org, ownerCtx, stdBeds } = await seedPropertyAndSecondApprover(50_000); // ₹500 late fee

    // 2026-11-30T19:00:00Z is 2026-12-01 00:30 IST (full 31 days of Dec in IST!)
    const dec1IstMorning = new Date("2026-11-30T19:00:00Z");
    const decBounds = getZonedMonthBounds(2026, 12, "Asia/Kolkata");
    expect(inclusiveDayCount(dec1IstMorning, decBounds.periodEnd, "Asia/Kolkata")).toBe(31);

    // 2026-12-15T19:00:00Z is 2026-12-16 00:30 IST (Dec 16..31 = 16 days inclusive in IST)
    const dec16IstAfterMidnight = new Date("2026-12-15T19:00:00Z");
    expect(inclusiveDayCount(dec16IstAfterMidnight, decBounds.periodEnd, "Asia/Kolkata")).toBe(16);

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Late Fee Resident",
      phone: "9811100020",
      emergencyContactName: "G",
      emergencyContactPhone: "9811100021",
    });
    await checkInResident(db, ownerCtx, {
      bedId: stdBeds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-10-01T00:00:00Z"),
      backdateAuthorizationReason: "Oct 1 check-in",
    });

    // Generate October invoice (due Oct 5)
    const octRun = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-10-01T06:00:00Z"),
      dueInDays: 5,
    });
    const [octInv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, octRun.createdInvoiceIds[0]!));
    expect(octInv?.invoiceNumber).toBe("INV-202610-0001");

    // Generate November invoice (Oct is unpaid and overdue -> ₹500 late fee applied!)
    const novRun = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-10T06:00:00Z"),
    });
    const novInvId = novRun.createdInvoiceIds[0]!;
    const [novInv] = await db.select().from(invoices).where(eq(invoices.id, novInvId));
    expect(novInv?.invoiceNumber).toBe("INV-202611-0002");
    expect(novInv?.totalPaise).toBe(850_000); // ₹8,000 rent + ₹500 late fee

    const novLines = await db
      .select()
      .from(invoiceLineItems)
      .where(and(eq(invoiceLineItems.invoiceId, novInvId), eq(invoiceLineItems.category, "LATE_FEE")));
    expect(novLines).toHaveLength(1);
    expect(novLines[0]!.amountPaise).toBe(50_000);
  });

  it("5 & 6. enforces payment/deduction sanity limits, reverses payments, and blocks settlement while PROPOSED deductions await resident ack", async () => {
    const { org, ownerCtx, directorCtx, stdBeds } = await seedPropertyAndSecondApprover();

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Sanity Resident",
      phone: "9811100030",
      emergencyContactName: "G",
      emergencyContactPhone: "9811100031",
    });
    const stay = await checkInResident(db, ownerCtx, {
      bedId: stdBeds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Dec 1 check-in",
    });

    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-12-01T06:00:00Z"),
    });

    // Reject oversized ₹9,99,999 cash payment against ₹8,000 invoice
    await expect(
      recordConfirmedPayment(db, ownerCtx, {
        residentId: resident.id,
        stayId: stay.id,
        amountPaise: 99_999_900,
        method: "CASH",
        category: "RENT_DUES",
        idempotencyKey: "pay-oversize-1",
      })
    ).rejects.toThrow(AppError);

    // Record valid ₹8,000 rent payment + ₹10,000 security deposit
    const rentPay = await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 800_000,
      method: "CASH",
      category: "RENT_DUES",
      idempotencyKey: "pay-rent-valid",
    });
    expect(rentPay.payment.receiptNumber).toBe("RCPT-202612-0001");

    await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 1_000_000,
      method: "UPI",
      category: "SECURITY_DEPOSIT",
      idempotencyKey: "pay-dep-valid",
    });

    // Reverse the rent payment -> restores open dues and resets invoice status to ISSUED
    const rev = await reversePayment(
      db,
      ownerCtx,
      rentPay.payment.id,
      "Cash entry keyed on wrong resident"
    );
    expect(rev.status).toBe("REVERSED");
    const ledgerAfterReverse = await getResidentLedgerSummary(db, org.org.id, resident.id);
    expect(ledgerAfterReverse.outstandingBalancePaise).toBe(800_000);

    // Re-pay ₹8,000 so dues are ₹0 before checkout
    await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 800_000,
      method: "UPI",
      category: "RENT_DUES",
      idempotencyKey: "pay-rent-correct",
    });

    const notice = await submitCheckoutNotice(db, ownerCtx, {
      stayId: stay.id,
      reason: "Relocating",
    });

    // Deduction > ₹10,000 deposit held must fail
    await expect(
      addDepositDeduction(db, ownerCtx, {
        checkoutNoticeId: notice.id,
        category: "DAMAGE",
        description: "Absurd claim",
        amountPaise: 99_999_900,
      })
    ).rejects.toThrow(AppError);

    // Propose ₹2,000 deduction -> must NOT reduce refundablePaise yet!
    const proposalRes = await addDepositDeduction(db, ownerCtx, {
      checkoutNoticeId: notice.id,
      category: "DAMAGE",
      description: "Mirror replacement",
      amountPaise: 200_000,
    });
    expect(proposalRes.notice.approvedDeductionsPaise).toBe(0);
    expect(proposalRes.notice.refundablePaise).toBe(1_000_000);

    // Settling BEFORE resident acknowledges PROPOSED deduction is blocked!
    await expect(
      confirmPhysicalExitAndSettleRefund(db, ownerCtx, {
        checkoutNoticeId: notice.id,
        refundAmountPaise: 1_000_000,
        refundMethod: "UPI",
        idempotencyKey: "settle-blocked",
      })
    ).rejects.toThrow(ConflictError);

    // Link resident user to test resident acknowledgement
    const [resUser] = await db
      .insert(users)
      .values({
        email: "resack@sapphiretest.in",
        fullName: "Sanity Resident",
        phone: "9811100030",
        passwordHash: "hash",
        emailVerifiedAt: new Date(),
      })
      .returning();
    await db
      .update(payments)
      .set({ residentId: resident.id })
      .where(eq(payments.residentId, resident.id));
    const { residents, depositDeductions } = await import("@/db/schema");
    await db
      .update(residents)
      .set({ userId: resUser!.id })
      .where(eq(residents.id, resident.id));

    const [ded] = await db
      .select()
      .from(depositDeductions)
      .where(eq(depositDeductions.checkoutNoticeId, notice.id));

    const resCtx = makeTestCtx(resUser!.id, "RESIDENT", org.org.id);
    const noticeAfterAck = await acknowledgeDepositDeduction(db, resCtx, ded!.id);
    expect(noticeAfterAck.approvedDeductionsPaise).toBe(200_000);
    expect(noticeAfterAck.refundablePaise).toBe(800_000);

    // High-value refund > threshold (₹1,000) -> queues approval, approved by distinct Director, single-use
    const settleReq = await confirmPhysicalExitAndSettleRefund(db, ownerCtx, {
      checkoutNoticeId: notice.id,
      refundAmountPaise: 800_000,
      refundMethod: "UPI",
      idempotencyKey: "settle-final-1",
    });
    expect(settleReq.pendingApproval).toBe(true);

    await approveOrRejectMakerChecker(
      db,
      directorCtx,
      settleReq.approvalRequest!.id,
      "APPROVED",
      "Refund approved"
    );

    const settled = await confirmPhysicalExitAndSettleRefund(db, ownerCtx, {
      checkoutNoticeId: notice.id,
      refundAmountPaise: 800_000,
      refundMethod: "UPI",
      idempotencyKey: "settle-final-1",
      approvalRequestId: settleReq.approvalRequest!.id,
    });
    expect(settled.pendingApproval).toBe(false);
    expect(settled.notice?.status).toBe("COMPLETED");
  });

  it("16. validates upload magic bytes, escapes CSV formula injection, and builds pagination metadata", async () => {
    const validPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj");
    expect(detectFileTypeFromBytes(validPdf)?.mimeType).toBe("application/pdf");

    expect(() =>
      validateUploadContent({
        buffer: Buffer.from("<svg onload=alert(1)>"),
        claimedMimeType: "image/png",
        filename: "xss.png",
      })
    ).toThrow(AppError);

    expect(() =>
      validateUploadContent({
        buffer: validPdf,
        claimedMimeType: "image/jpeg",
        filename: "disguised.jpg",
      })
    ).toThrow(AppError);

    expect(escapeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(escapeCsvCell("  =SUM(A1)")).toBe("'  =SUM(A1)");
    expect(escapeCsvCell("Rent Collected")).toBe("Rent Collected");

    const csv = generateCsvString(["Metric", "Value"], [["=HYPERLINK()", "100"]]);
    expect(csv).toContain("'=HYPERLINK()");

    const xlsx = await generateExcelBuffer("Test", ["Col"], [["=1+1"], [42]]);
    expect(xlsx.byteLength).toBeGreaterThan(100);

    const pageParams = parsePagination(new URL("https://example.com/api/list?page=2&limit=25"));
    expect(pageParams).toEqual({ page: 2, limit: 25, offset: 25 });
    const meta = buildPaginationMeta(2, 25, 60);
    expect(meta).toEqual({
      page: 2,
      limit: 25,
      total: 60,
      totalPages: 3,
      hasMore: true,
    });
  });

  it("syncs open checkout deposit and refundable balance when a security deposit payment is reversed and re-collected", async () => {
    const { org, ownerCtx, stdBeds } = await seedPropertyAndSecondApprover();
    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Deposit Sync Resident",
      phone: "9811199900",
      emergencyContactName: "Parent Sync",
      emergencyContactPhone: "9811199901",
    });

    const stay = await checkInResident(db, ownerCtx, {
      residentId: resident.id,
      bedId: stdBeds[0]!.id,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      billingStartDate: new Date("2026-12-01T00:00:00Z"),
      keysIssued: true,
      rulesAccepted: true,
      backdateAuthorizationReason: "Test setup for deposit sync checkout",
    });

    const depPay = await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 1_000_000,
      method: "UPI",
      category: "SECURITY_DEPOSIT",
      idempotencyKey: "sync-dep-1",
    });

    const notice = await submitCheckoutNotice(db, ownerCtx, {
      stayId: stay.id,
      reason: "Checking out",
    });
    expect(notice.depositHeldPaise).toBe(1_000_000);
    expect(notice.refundablePaise).toBe(1_000_000);

    // Reverse the ₹10,000 deposit while checkout notice is open
    await reversePayment(db, ownerCtx, depPay.payment.id, "Duplicate deposit entry");

    const { checkoutNotices } = await import("@/db/schema");
    const [afterReverseNotice] = await db
      .select()
      .from(checkoutNotices)
      .where(eq(checkoutNotices.id, notice.id));
    expect(afterReverseNotice!.depositHeldPaise).toBe(0);
    expect(afterReverseNotice!.refundablePaise).toBe(0);

    // Collecting a replacement ₹10,000 deposit restores checkout refundable balance
    await recordConfirmedPayment(db, ownerCtx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: 1_000_000,
      method: "BANK_TRANSFER",
      category: "SECURITY_DEPOSIT",
      idempotencyKey: "sync-dep-2",
    });

    const [afterRecollectNotice] = await db
      .select()
      .from(checkoutNotices)
      .where(eq(checkoutNotices.id, notice.id));
    expect(afterRecollectNotice!.depositHeldPaise).toBe(1_000_000);
    expect(afterRecollectNotice!.refundablePaise).toBe(1_000_000);
  });

  it("enforces single-use, exact-amount maker-checker approvals for high-value property expenses", async () => {
    const { org, ownerCtx, directorCtx } = await seedPropertyAndSecondApprover();

    // Below default ₹1,000 threshold posts directly
    const smallExpense = await recordExpense(db, ownerCtx, {
      propertyId: org.property.id,
      category: "HOUSEKEEPING",
      vendorName: "CleanCo",
      amountPaise: 50_000,
      expenseDate: new Date("2026-12-10T10:00:00Z"),
      description: "Disinfectant refill",
    });
    expect(smallExpense.pendingApproval).toBe(false);
    if (smallExpense.pendingApproval) {
      throw new Error("Expected small expense to post directly");
    }
    expect(smallExpense.expense.amountPaise).toBe(50_000);

    // Above ₹1,000 threshold requires second approval
    const pending = await recordExpense(db, ownerCtx, {
      propertyId: org.property.id,
      category: "MAINTENANCE",
      vendorName: "PowerGrid Corp",
      amountPaise: 500_000,
      expenseDate: new Date("2026-12-10T10:00:00Z"),
      description: "Main generator overhaul",
    });
    expect(pending.pendingApproval).toBe(true);
    if (!pending.pendingApproval) {
      throw new Error("Expected pendingApproval for high-value expense");
    }
    expect(pending.approvalRequest.requestType).toBe("EXPENSE");

    // Requester cannot self-approve
    await expect(
      approveOrRejectMakerChecker(
        db,
        ownerCtx,
        pending.approvalRequest.id,
        "APPROVED",
        "Self attempt"
      )
    ).rejects.toThrow(ForbiddenError);

    // Second approver approves
    await approveOrRejectMakerChecker(
      db,
      directorCtx,
      pending.approvalRequest.id,
      "APPROVED",
      "Verified vendor quote"
    );

    // Mismatched amount cannot use the ₹5,000 approval
    await expect(
      recordExpense(db, ownerCtx, {
        propertyId: org.property.id,
        category: "MAINTENANCE",
        vendorName: "PowerGrid Corp",
        amountPaise: 700_000,
        expenseDate: new Date("2026-12-10T10:00:00Z"),
        description: "Inflated amount attempt",
        approvalRequestId: pending.approvalRequest.id,
      })
    ).rejects.toThrow(ForbiddenError);

    // Exact amount consumes the single-use approval and records the expense
    const posted = await recordExpense(db, ownerCtx, {
      propertyId: org.property.id,
      category: "MAINTENANCE",
      vendorName: "PowerGrid Corp",
      amountPaise: 500_000,
      expenseDate: new Date("2026-12-10T10:00:00Z"),
      description: "Main generator overhaul",
      approvalRequestId: pending.approvalRequest.id,
    });
    expect(posted.pendingApproval).toBe(false);
    if (posted.pendingApproval) {
      throw new Error("Expected approved expense to post");
    }
    expect(posted.expense.amountPaise).toBe(500_000);

    // Reusing the consumed approval is blocked
    await expect(
      recordExpense(db, ownerCtx, {
        propertyId: org.property.id,
        category: "MAINTENANCE",
        vendorName: "PowerGrid Corp",
        amountPaise: 500_000,
        expenseDate: new Date("2026-12-10T10:00:00Z"),
        description: "Duplicate replay",
        approvalRequestId: pending.approvalRequest.id,
      })
    ).rejects.toThrow(ForbiddenError);
  });
});
