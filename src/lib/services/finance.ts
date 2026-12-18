import crypto from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lt, lte, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  approvalRequests,
  checkoutNotices,
  expenses,
  gatewaySettlements,
  invoiceLineItems,
  invoices,
  ledgerEntries,
  organizations,
  paymentAllocations,
  payments,
  properties,
  refundTransactions,
  residents,
  stays,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import {
  DEFAULT_TIMEZONE,
  getMonthCycleKey,
  getZonedDateParts,
  getZonedDayEnd,
  getZonedMonthBounds,
  inclusiveDayCount,
} from "@/lib/date";
import { getEnv } from "@/lib/env";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { formatINR, prorateAmountPaise } from "@/lib/money";
import {
  buildGatewayCheckoutSession,
  createProviderGatewayOrderId,
  normalizeRazorpayWebhook,
  verifyRazorpaySignature,
  type GatewayCheckoutSession,
  type NormalizedGatewayWebhookEvent,
} from "@/lib/payments/gateway";
import { nextSequentialDocumentNumber } from "./sequences";

export const MAX_SINGLE_TRANSACTION_PAISE = 50_000_000; // ₹5,00,000 per single payment sanity ceiling

async function assertPaymentWithinSanityLimits(
  dbClient: Pick<AppDatabase, "select">,
  input: {
    organizationId: string;
    residentId: string;
    stayId?: string | null;
    category: "RENT_DUES" | "SECURITY_DEPOSIT" | "ADVANCE";
    amountPaise: number;
    targetInvoiceId?: string;
  }
) {
  if (input.amountPaise <= 0) {
    throw new AppError("Payment amount must be greater than zero", 422);
  }
  if (input.amountPaise > MAX_SINGLE_TRANSACTION_PAISE) {
    throw new AppError(
      `Payment exceeds single-transaction sanity limit (₹${(MAX_SINGLE_TRANSACTION_PAISE / 100).toLocaleString("en-IN")})`,
      422,
      "AMOUNT_LIMIT_EXCEEDED"
    );
  }

  const ledgerSummary = await getResidentLedgerSummary(
    dbClient as AppDatabase,
    input.organizationId,
    input.residentId
  );

  if (input.category === "RENT_DUES") {
    if (input.targetInvoiceId) {
      const [inv] = await dbClient
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.id, input.targetInvoiceId),
            eq(invoices.residentId, input.residentId),
            ne(invoices.status, "VOID")
          )
        )
        .limit(1);
      if (!inv) throw new NotFoundError("Target invoice not found for resident");
      const invDue = Math.max(0, inv.totalPaise - inv.paidPaise);
      if (invDue <= 0 || input.amountPaise > invDue) {
        throw new AppError(
          `Payment amount (${formatINR(input.amountPaise)}) exceeds invoice balance due (${formatINR(invDue)})`,
          422,
          "AMOUNT_EXCEEDS_DUES"
        );
      }
      return;
    }

    const openInvs = await dbClient
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.residentId, input.residentId),
          inArray(invoices.status, ["ISSUED", "PARTIAL"])
        )
      );
    const openInvoiceDuesPaise = openInvs.reduce(
      (sum, inv) => sum + Math.max(0, inv.totalPaise - inv.paidPaise),
      0
    );
    const maxDue = Math.max(
      openInvoiceDuesPaise,
      ledgerSummary.outstandingBalancePaise,
      0
    );
    if (maxDue <= 0 || input.amountPaise > maxDue) {
      throw new AppError(
        `Payment amount (${formatINR(input.amountPaise)}) exceeds open dues balance (${formatINR(maxDue)}). Use Advance category for advance payments.`,
        422,
        "AMOUNT_EXCEEDS_DUES"
      );
    }
    return;
  }

  const [stay] = input.stayId
    ? await dbClient
        .select()
        .from(stays)
        .where(and(eq(stays.id, input.stayId), eq(stays.residentId, input.residentId)))
        .limit(1)
    : await dbClient
        .select()
        .from(stays)
        .where(and(eq(stays.residentId, input.residentId), eq(stays.status, "ACTIVE")))
        .limit(1);

  if (input.category === "SECURITY_DEPOSIT") {
    if (stay && stay.depositPaise > 0) {
      const remainingDeposit = Math.max(
        0,
        stay.depositPaise - ledgerSummary.depositHeldPaise
      );
      if (input.amountPaise > remainingDeposit) {
        throw new AppError(
          `Deposit payment (${formatINR(input.amountPaise)}) exceeds remaining deposit requirement (${formatINR(remainingDeposit)})`,
          422,
          "AMOUNT_EXCEEDS_DEPOSIT"
        );
      }
    } else if (input.amountPaise > 25_000_000) {
      throw new AppError(
        "Security deposit exceeds ₹2,50,000 limit without an active stay schedule",
        422,
        "AMOUNT_LIMIT_EXCEEDED"
      );
    }
    return;
  }

  // ADVANCE: cap at 12 months of stay rent (or ₹6,00,000 fallback)
  const maxAdvance = Math.min(
    MAX_SINGLE_TRANSACTION_PAISE,
    Math.max(1_200_000, (stay?.monthlyRentPaise ?? 500_000) * 12)
  );
  if (input.amountPaise > maxAdvance) {
    throw new AppError(
      `Advance payment exceeds 12-month rent ceiling (${formatINR(maxAdvance)})`,
      422,
      "AMOUNT_LIMIT_EXCEEDED"
    );
  }
}

export async function generateBillingCycleForProperty(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    cycleDate?: Date;
    cycleType?: "MONTHLY" | "QUARTERLY" | "SEMESTER" | "ANNUAL";
    dueInDays?: number;
    extraChargePaise?: number;
    extraChargeLabel?: string;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "invoice:generate", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const cycleDate = input.cycleDate ?? new Date();
  const cycleType = input.cycleType ?? "MONTHLY";
  const timezone = property.timezone || DEFAULT_TIMEZONE;
  const monthKey = getMonthCycleKey(cycleDate, timezone);
  const [yrStr, moStr] = monthKey.split("-");
  const year = Number(yrStr);
  const month = Number(moStr);
  const { periodStart, periodEnd, daysInMonth } = getZonedMonthBounds(
    year,
    month,
    timezone
  );
  const dueDate = getZonedDayEnd(
    year,
    month,
    Math.min(daysInMonth, input.dueInDays ?? 5),
    timezone
  );
  const cycleKey =
    cycleType === "MONTHLY" ? monthKey : `${cycleType}-${monthKey}`;

  // Include ACTIVE stays and mid-month TRANSFERRED stays whose segment falls in this period
  const candidateStays = await dbClient
    .select()
    .from(stays)
    .where(
      and(
        eq(stays.propertyId, property.id),
        inArray(stays.status, ["ACTIVE", "TRANSFERRED"])
      )
    );

  // Process earlier stays first so transfer chains bill chronologically without overlap
  candidateStays.sort(
    (a, b) => a.billingStartDate.getTime() - b.billingStartDate.getTime()
  );

  let createdCount = 0;
  let skippedCount = 0;
  const createdInvoiceIds: string[] = [];

  for (const stay of candidateStays) {
    if (stay.billingStartDate > periodEnd) {
      skippedCount++;
      continue;
    }

    if (stay.status === "TRANSFERRED") {
      if (!stay.actualExitDate || stay.actualExitDate <= periodStart) {
        skippedCount++;
        continue;
      }
    }

    const effectiveStart =
      stay.billingStartDate > periodStart ? stay.billingStartDate : periodStart;

    let effectiveEnd = periodEnd;
    if (stay.status === "TRANSFERRED" && stay.actualExitDate) {
      const exitParts = getZonedDateParts(stay.actualExitDate, timezone);
      // Use day before transfer date so transfer day itself belongs solely to the new stay
      const prevCal = new Date(Date.UTC(exitParts.year, exitParts.month - 1, exitParts.day - 1));
      const dayBeforeExit = getZonedDayEnd(
        prevCal.getUTCFullYear(),
        prevCal.getUTCMonth() + 1,
        prevCal.getUTCDate(),
        timezone
      );
      if (dayBeforeExit < effectiveEnd) {
        effectiveEnd = dayBeforeExit;
      }
    }

    if (effectiveStart > effectiveEnd) {
      skippedCount++;
      continue;
    }

    const [existingInv] = await dbClient
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.stayId, stay.id),
          eq(invoices.cycleKey, cycleKey),
          ne(invoices.status, "VOID")
        )
      )
      .limit(1);

    if (existingInv) {
      skippedCount++;
      continue;
    }

    // Prevent transfer double-billing: if the resident already has a non-VOID invoice
    // covering any overlapping day of [effectiveStart, effectiveEnd] in this cycle, skip.
    const [overlappingInv] = await dbClient
      .select({ id: invoices.id })
      .from(invoices)
      .where(
        and(
          eq(invoices.residentId, stay.residentId),
          eq(invoices.cycleKey, cycleKey),
          ne(invoices.status, "VOID"),
          lte(invoices.periodStart, effectiveEnd),
          gte(invoices.periodEnd, effectiveStart)
        )
      )
      .limit(1);

    if (overlappingInv) {
      skippedCount++;
      continue;
    }

    const activeDays = inclusiveDayCount(effectiveStart, effectiveEnd, timezone);
    if (activeDays <= 0) {
      skippedCount++;
      continue;
    }
    const multiplier =
      cycleType === "QUARTERLY"
        ? 3
        : cycleType === "SEMESTER"
          ? 6
          : cycleType === "ANNUAL"
            ? 12
            : 1;

    const baseRentPaise =
      cycleType === "MONTHLY"
        ? prorateAmountPaise(stay.monthlyRentPaise, activeDays, daysInMonth)
        : stay.monthlyRentPaise * multiplier;

    // Apply property late fee when resident has unpaid overdue invoice(s) from prior cycles
    let lateFeePaise = 0;
    let overdueInvoiceIds: string[] = [];
    if (property.lateFeePaise > 0) {
      const priorOverdue = await dbClient
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.residentId, stay.residentId),
            eq(invoices.propertyId, property.id),
            inArray(invoices.status, ["ISSUED", "PARTIAL"]),
            lt(invoices.dueDate, cycleDate),
            ne(invoices.cycleKey, cycleKey)
          )
        );
      const unpaidOverdue = priorOverdue.filter(
        (inv) => inv.totalPaise - inv.paidPaise > 0
      );
      if (unpaidOverdue.length > 0) {
        // Ensure late fee isn't already billed for this resident in this cycleKey
        const existingCycleInvs = await dbClient
          .select({ id: invoices.id })
          .from(invoices)
          .where(
            and(
              eq(invoices.residentId, stay.residentId),
              eq(invoices.cycleKey, cycleKey),
              ne(invoices.status, "VOID")
            )
          );
        const alreadyChargedLateFee =
          existingCycleInvs.length > 0
            ? (
                await dbClient
                  .select({ id: invoiceLineItems.id })
                  .from(invoiceLineItems)
                  .where(
                    and(
                      inArray(
                        invoiceLineItems.invoiceId,
                        existingCycleInvs.map((i) => i.id)
                      ),
                      eq(invoiceLineItems.category, "LATE_FEE")
                    )
                  )
                  .limit(1)
              ).length > 0
            : false;

        if (!alreadyChargedLateFee) {
          lateFeePaise = property.lateFeePaise;
          overdueInvoiceIds = unpaidOverdue.map((i) => i.id);
        }
      }
    }

    const extraPaise = input.extraChargePaise ?? 0;
    const totalPaise = baseRentPaise + extraPaise + lateFeePaise;
    if (totalPaise <= 0) {
      skippedCount++;
      continue;
    }

    const invoiceId = await dbClient.transaction(async (tx) => {
      const invoiceNumber = await nextSequentialDocumentNumber(
        tx,
        property.organizationId,
        "INV",
        monthKey,
        timezone
      );
      const [inv] = await tx
        .insert(invoices)
        .values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: stay.residentId,
          stayId: stay.id,
          invoiceNumber,
          cycleKey,
          cycleType,
          periodStart: effectiveStart,
          periodEnd: effectiveEnd,
          dueDate,
          status: "ISSUED",
          subtotalPaise: totalPaise,
          totalPaise,
          issuedByUserId: ctx.userId,
        })
        .returning();

      const lines: Array<{
        invoiceId: string;
        category: string;
        description: string;
        amountPaise: number;
        metadata?: Record<string, unknown>;
      }> = [
        {
          invoiceId: inv!.id,
          category: activeDays < daysInMonth && cycleType === "MONTHLY" ? "PRORATION" : "RENT",
          description:
            activeDays < daysInMonth && cycleType === "MONTHLY"
              ? `Prorated Accommodation Rent (${activeDays}/${daysInMonth} days, ${cycleKey})`
              : `Accommodation Rent (${cycleKey})`,
          amountPaise: baseRentPaise,
        },
      ];

      if (extraPaise > 0) {
        lines.push({
          invoiceId: inv!.id,
          category: "EXTRA",
          description: input.extraChargeLabel || "Recurring Facility Charge",
          amountPaise: extraPaise,
        });
      }

      if (lateFeePaise > 0) {
        lines.push({
          invoiceId: inv!.id,
          category: "LATE_FEE",
          description: `Late payment fee (${overdueInvoiceIds.length} overdue invoice(s))`,
          amountPaise: lateFeePaise,
          metadata: { overdueInvoiceIds },
        });
      }

      await tx.insert(invoiceLineItems).values(lines);

      await tx.insert(ledgerEntries).values([
        {
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: stay.residentId,
          stayId: stay.id,
          accountType: "RECEIVABLE",
          direction: "DEBIT",
          amountPaise: totalPaise,
          referenceType: "INVOICE",
          referenceId: inv!.id,
          description: `Invoice ${invoiceNumber} (${cycleKey})`,
          createdByUserId: ctx.userId,
        },
        {
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: stay.residentId,
          stayId: stay.id,
          accountType: "OPERATING_REVENUE",
          direction: "CREDIT",
          amountPaise: totalPaise,
          referenceType: "INVOICE",
          referenceId: inv!.id,
          description: `Accrual rent revenue ${invoiceNumber}`,
          createdByUserId: ctx.userId,
        },
      ]);

      return inv!.id;
    });

    createdCount++;
    createdInvoiceIds.push(invoiceId);
  }

  await writeAuditLog(dbClient, {
    organizationId: property.organizationId,
    propertyId: property.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "BILLING_CYCLE_GENERATED",
    entityType: "Property",
    entityId: property.id,
    afterSafe: { cycleKey, createdCount, skippedCount },
  });

  return { cycleKey, createdCount, skippedCount, createdInvoiceIds };
}

export async function createLedgerAdjustment(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    invoiceId: string;
    direction: "CREDIT" | "DEBIT";
    amountPaise: number;
    reason: string;
    approvalRequestId?: string;
  }
) {
  if (input.amountPaise <= 0 || input.amountPaise > MAX_SINGLE_TRANSACTION_PAISE) {
    throw new AppError(
      "Adjustment amount must be positive and within single-transaction limits",
      422
    );
  }
  const [invoice] = await dbClient
    .select()
    .from(invoices)
    .where(eq(invoices.id, input.invoiceId))
    .limit(1);
  if (!invoice) throw new NotFoundError("Invoice not found");
  if (invoice.status === "VOID") {
    throw new ConflictError("Cannot post adjustments against a VOID invoice");
  }

  requirePermission(ctx, "ledger:adjust", {
    organizationId: invoice.organizationId,
    propertyId: invoice.propertyId,
  });

  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, invoice.propertyId))
    .limit(1);

  const threshold = property?.makerCheckerThresholdPaise ?? 100_000;
  if (input.direction === "CREDIT" && input.amountPaise > threshold) {
    if (!input.approvalRequestId) {
      const remainingDue = Math.max(0, invoice.totalPaise - invoice.paidPaise);
      if (input.amountPaise > remainingDue) {
        throw new AppError(
          `Credit adjustment (${formatINR(input.amountPaise)}) cannot exceed invoice balance due (${formatINR(remainingDue)})`,
          422,
          "AMOUNT_EXCEEDS_DUES"
        );
      }

      const [existingPending] = await dbClient
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.organizationId, invoice.organizationId),
            eq(approvalRequests.requestType, "DISCOUNT"),
            eq(approvalRequests.targetEntityId, invoice.id),
            eq(approvalRequests.amountPaise, input.amountPaise),
            eq(approvalRequests.status, "PENDING")
          )
        )
        .limit(1);
      if (existingPending) {
        return { pendingApproval: true, approvalRequest: existingPending };
      }

      const [req] = await dbClient
        .insert(approvalRequests)
        .values({
          organizationId: invoice.organizationId,
          propertyId: invoice.propertyId,
          requestType: "DISCOUNT",
          targetEntityId: invoice.id,
          amountPaise: input.amountPaise,
          reason: input.reason,
          status: "PENDING",
          requestedByUserId: ctx.userId,
        })
        .returning();
      return { pendingApproval: true, approvalRequest: req! };
    }
  }

  return dbClient.transaction(async (tx) => {
    if (input.direction === "CREDIT" && input.amountPaise > threshold) {
      const [claimed] = await tx
        .update(approvalRequests)
        .set({ consumedAt: new Date(), consumedByUserId: ctx.userId })
        .where(
          and(
            eq(approvalRequests.id, input.approvalRequestId!),
            eq(approvalRequests.organizationId, invoice.organizationId),
            eq(approvalRequests.propertyId, invoice.propertyId),
            eq(approvalRequests.requestType, "DISCOUNT"),
            eq(approvalRequests.targetEntityId, invoice.id),
            eq(approvalRequests.amountPaise, input.amountPaise),
            eq(approvalRequests.status, "APPROVED"),
            isNull(approvalRequests.consumedAt)
          )
        )
        .returning();

      if (
        !claimed ||
        !claimed.reviewedByUserId ||
        claimed.reviewedByUserId === claimed.requestedByUserId
      ) {
        throw new ForbiddenError(
          "Valid, unused maker-checker approval matching this invoice and exact credit amount is required"
        );
      }
    }

    const [freshInvoice] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, invoice.id))
      .limit(1);
    if (!freshInvoice || freshInvoice.status === "VOID") {
      throw new ConflictError("Cannot post adjustments against a VOID invoice");
    }

    if (input.direction === "CREDIT") {
      const remainingDue = Math.max(
        0,
        freshInvoice.totalPaise - freshInvoice.paidPaise
      );
      if (input.amountPaise > remainingDue) {
        throw new AppError(
          `Credit adjustment (${formatINR(input.amountPaise)}) cannot exceed invoice balance due (${formatINR(remainingDue)})`,
          422,
          "AMOUNT_EXCEEDS_DUES"
        );
      }
    }

    await tx.insert(ledgerEntries).values({
      organizationId: freshInvoice.organizationId,
      propertyId: freshInvoice.propertyId,
      residentId: freshInvoice.residentId,
      stayId: freshInvoice.stayId,
      accountType: "RECEIVABLE",
      direction: input.direction,
      amountPaise: input.amountPaise,
      referenceType: "ADJUSTMENT",
      referenceId: freshInvoice.id,
      description: `${input.direction === "CREDIT" ? "Credit note" : "Debit adjustment"} on ${freshInvoice.invoiceNumber}: ${input.reason}`,
      createdByUserId: ctx.userId,
    });

    if (input.direction === "CREDIT") {
      const nextPaid = Math.min(
        freshInvoice.totalPaise,
        freshInvoice.paidPaise + input.amountPaise
      );
      const nextStatus =
        nextPaid >= freshInvoice.totalPaise ? "PAID" : "PARTIAL";
      await tx
        .update(invoices)
        .set({ paidPaise: nextPaid, status: nextStatus })
        .where(eq(invoices.id, freshInvoice.id));
    }

    await writeAuditLog(tx, {
      organizationId: invoice.organizationId,
      propertyId: invoice.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "INVOICE_ADJUSTMENT_POSTED",
      entityType: "Invoice",
      entityId: invoice.id,
      reason: input.reason,
      afterSafe: { direction: input.direction, amountPaise: input.amountPaise },
    });

    return { pendingApproval: false };
  });
}

async function allocatePaymentToOpenInvoices(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  paymentId: string,
  residentId: string,
  amountPaise: number,
  targetInvoiceId?: string
) {
  let remaining = amountPaise;
  const openInvoices = await tx
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.residentId, residentId),
        inArray(invoices.status, ["ISSUED", "PARTIAL"])
      )
    )
    .orderBy(invoices.dueDate);

  const prioritized = targetInvoiceId
    ? [
        ...openInvoices.filter((i) => i.id === targetInvoiceId),
        ...openInvoices.filter((i) => i.id !== targetInvoiceId),
      ]
    : openInvoices;

  for (const inv of prioritized) {
    if (remaining <= 0) break;
    const due = inv.totalPaise - inv.paidPaise;
    if (due <= 0) continue;
    const applyAmount = Math.min(due, remaining);
    const nextPaid = inv.paidPaise + applyAmount;
    const nextStatus = nextPaid >= inv.totalPaise ? "PAID" : "PARTIAL";

    await tx
      .update(invoices)
      .set({ paidPaise: nextPaid, status: nextStatus })
      .where(eq(invoices.id, inv.id));

    await tx.insert(paymentAllocations).values({
      paymentId,
      invoiceId: inv.id,
      amountPaise: applyAmount,
    });

    remaining -= applyAmount;
  }
}

export async function recordConfirmedPayment(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    stayId?: string | null;
    amountPaise: number;
    method: "UPI" | "CARD" | "NETBANKING" | "CASH" | "BANK_TRANSFER";
    category?: "RENT_DUES" | "SECURITY_DEPOSIT" | "ADVANCE";
    idempotencyKey: string;
    utrReference?: string;
    targetInvoiceId?: string;
    asProofPending?: boolean;
    proofStorageKey?: string;
  }
) {
  if (input.amountPaise <= 0) {
    throw new AppError("Payment amount must be greater than zero", 422);
  }

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  const isResidentSelf =
    ctx.activeRole === "RESIDENT" && resident.userId === ctx.userId;

  if (!isResidentSelf) {
    requirePermission(ctx, "payment:record", {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
    });
  }

  // Client-submitted offline proof cannot auto-succeed!
  const shouldWaitVerification = isResidentSelf || Boolean(input.asProofPending);

  const category = input.category ?? "RENT_DUES";

  const [existing] = await dbClient
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.organizationId, resident.organizationId),
        eq(payments.idempotencyKey, input.idempotencyKey)
      )
    )
    .limit(1);

  if (existing) {
    return { payment: existing, idempotentReplay: true };
  }

  await assertPaymentWithinSanityLimits(dbClient, {
    organizationId: resident.organizationId,
    residentId: resident.id,
    stayId: input.stayId,
    category,
    amountPaise: input.amountPaise,
    targetInvoiceId: input.targetInvoiceId,
  });

  return dbClient.transaction(async (tx) => {
    const status = shouldWaitVerification ? "PENDING_VERIFICATION" : "SUCCEEDED";
    const receiptNumber = await nextSequentialDocumentNumber(
      tx,
      resident.organizationId,
      "RCPT"
    );
    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
        residentId: resident.id,
        stayId: input.stayId ?? null,
        receiptNumber,
        method: input.method,
        status,
        category,
        amountPaise: input.amountPaise,
        gatewayFeePaise: 0,
        netAmountPaise: input.amountPaise,
        idempotencyKey: input.idempotencyKey,
        utrReference: input.utrReference ?? null,
        proofStorageKey: input.proofStorageKey ?? null,
        verifiedByUserId: shouldWaitVerification ? null : ctx.userId,
        verifiedAt: shouldWaitVerification ? null : new Date(),
        paidAt: shouldWaitVerification ? null : new Date(),
        createdByUserId: ctx.userId,
      })
      .returning();

    if (!shouldWaitVerification) {
      if (category === "SECURITY_DEPOSIT") {
        await tx.insert(ledgerEntries).values({
          organizationId: resident.organizationId,
          propertyId: resident.primaryPropertyId,
          residentId: resident.id,
          stayId: input.stayId ?? null,
          accountType: "DEPOSIT_LIABILITY",
          direction: "CREDIT",
          amountPaise: input.amountPaise,
          referenceType: "DEPOSIT_RECEIPT",
          referenceId: payment!.id,
          description: `Security deposit collected (${payment!.receiptNumber})`,
          createdByUserId: ctx.userId,
        });
        await syncOpenCheckoutDepositFromLedger(
          tx,
          resident.organizationId,
          resident.id
        );
      } else {
        await allocatePaymentToOpenInvoices(
          tx,
          payment!.id,
          resident.id,
          input.amountPaise,
          input.targetInvoiceId
        );
        await tx.insert(ledgerEntries).values({
          organizationId: resident.organizationId,
          propertyId: resident.primaryPropertyId,
          residentId: resident.id,
          stayId: input.stayId ?? null,
          accountType: "RECEIVABLE",
          direction: "CREDIT",
          amountPaise: input.amountPaise,
          referenceType: "PAYMENT",
          referenceId: payment!.id,
          description: `Payment ${payment!.receiptNumber} (${input.method})`,
          createdByUserId: ctx.userId,
        });
      }
    }

    await writeAuditLog(tx, {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: shouldWaitVerification ? "PAYMENT_PROOF_SUBMITTED" : "PAYMENT_RECORDED",
      entityType: "Payment",
      entityId: payment!.id,
      afterSafe: {
        amountPaise: input.amountPaise,
        method: input.method,
        category,
        status,
      },
    });

    return { payment: payment!, idempotentReplay: false };
  });
}

export async function verifyOfflinePaymentProof(
  dbClient: AppDatabase,
  ctx: AuthContext,
  paymentId: string,
  decision: "APPROVE" | "REJECT",
  reason?: string
) {
  const [payment] = await dbClient
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);
  if (!payment) throw new NotFoundError("Payment not found");

  requirePermission(ctx, "payment:verify", {
    organizationId: payment.organizationId,
    propertyId: payment.propertyId,
  });

  if (payment.status !== "PENDING_VERIFICATION") {
    throw new ConflictError(`Payment is already ${payment.status}`);
  }

  return dbClient.transaction(async (tx) => {
    if (decision === "REJECT") {
      if (!reason?.trim()) {
        throw new AppError("Rejection reason is required", 422);
      }
      const [rejected] = await tx
        .update(payments)
        .set({
          status: "REJECTED",
          rejectionReason: reason,
          verifiedByUserId: ctx.userId,
          verifiedAt: new Date(),
        })
        .where(
          and(
            eq(payments.id, payment.id),
            eq(payments.status, "PENDING_VERIFICATION")
          )
        )
        .returning();

      await writeAuditLog(tx, {
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
        actorUserId: ctx.userId,
        actorRole: ctx.activeRole,
        action: "PAYMENT_PROOF_REJECTED",
        entityType: "Payment",
        entityId: payment.id,
        reason,
      });
      return rejected!;
    }

    const [approved] = await tx
      .update(payments)
      .set({
        status: "SUCCEEDED",
        verifiedByUserId: ctx.userId,
        verifiedAt: new Date(),
        paidAt: new Date(),
      })
      .where(
        and(
          eq(payments.id, payment.id),
          eq(payments.status, "PENDING_VERIFICATION")
        )
      )
      .returning();

    if (!approved) {
      throw new ConflictError("Payment status changed concurrently");
    }

    await assertPaymentWithinSanityLimits(tx, {
      organizationId: payment.organizationId,
      residentId: payment.residentId,
      stayId: payment.stayId,
      category: payment.category as "RENT_DUES" | "SECURITY_DEPOSIT" | "ADVANCE",
      amountPaise: payment.amountPaise,
    });

    if (payment.category === "SECURITY_DEPOSIT") {
      await tx.insert(ledgerEntries).values({
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
        residentId: payment.residentId,
        stayId: payment.stayId,
        accountType: "DEPOSIT_LIABILITY",
        direction: "CREDIT",
        amountPaise: payment.amountPaise,
        referenceType: "DEPOSIT_RECEIPT",
        referenceId: payment.id,
        description: `Verified deposit proof (${payment.receiptNumber})`,
        createdByUserId: ctx.userId,
      });
      await syncOpenCheckoutDepositFromLedger(
        tx,
        payment.organizationId,
        payment.residentId
      );
    } else {
      await allocatePaymentToOpenInvoices(
        tx,
        payment.id,
        payment.residentId,
        payment.amountPaise
      );
      await tx.insert(ledgerEntries).values({
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
        residentId: payment.residentId,
        stayId: payment.stayId,
        accountType: "RECEIVABLE",
        direction: "CREDIT",
        amountPaise: payment.amountPaise,
        referenceType: "PAYMENT",
        referenceId: payment.id,
        description: `Verified payment ${payment.receiptNumber} (${payment.utrReference ?? payment.method})`,
        createdByUserId: ctx.userId,
      });
    }

    await writeAuditLog(tx, {
      organizationId: payment.organizationId,
      propertyId: payment.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "PAYMENT_PROOF_APPROVED",
      entityType: "Payment",
      entityId: payment.id,
    });

    return approved;
  });
}

export function signGatewayWebhookPayload(rawBody: string): string {
  return crypto
    .createHmac("sha256", getEnv().GATEWAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");
}

async function createOnlineGatewayOrderInternal(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    stayId?: string | null;
    amountPaise: number;
    method: "UPI" | "CARD" | "NETBANKING";
    idempotencyKey: string;
  }
) {
  if (input.amountPaise <= 0) throw new AppError("Amount must be positive", 422);

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, input.residentId))
    .limit(1);
  if (!resident) throw new NotFoundError("Resident not found");

  const isSelf = ctx.activeRole === "RESIDENT" && resident.userId === ctx.userId;
  if (!isSelf) {
    requirePermission(ctx, "payment:record", {
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
    });
  }

  const [org] = await dbClient
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, resident.organizationId))
    .limit(1);
  const organizationName = org?.name ?? "HostelOps";

  const [existing] = await dbClient
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.organizationId, resident.organizationId),
        eq(payments.idempotencyKey, input.idempotencyKey)
      )
    )
    .limit(1);
  if (existing) return { payment: existing, organizationName };

  await assertPaymentWithinSanityLimits(dbClient, {
    organizationId: resident.organizationId,
    residentId: resident.id,
    stayId: input.stayId,
    category: "RENT_DUES",
    amountPaise: input.amountPaise,
  });

  const { gatewayOrderId } = await createProviderGatewayOrderId({
    amountPaise: input.amountPaise,
    idempotencyKey: input.idempotencyKey,
    residentName: resident.fullName,
    organizationName,
  });

  const payment = await dbClient.transaction(async (tx) => {
    const receiptNumber = await nextSequentialDocumentNumber(
      tx,
      resident.organizationId,
      "RCPT"
    );
    const [created] = await tx
      .insert(payments)
      .values({
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
        residentId: resident.id,
        stayId: input.stayId ?? null,
        receiptNumber,
        method: input.method,
        status: "PENDING",
        category: "RENT_DUES",
        amountPaise: input.amountPaise,
        gatewayFeePaise: 0,
        netAmountPaise: input.amountPaise,
        idempotencyKey: input.idempotencyKey,
        gatewayOrderId,
        createdByUserId: ctx.userId,
      })
      .returning();

    return created!;
  });

  return { payment, organizationName };
}

export async function createOnlineGatewayOrder(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    stayId?: string | null;
    amountPaise: number;
    method: "UPI" | "CARD" | "NETBANKING";
    idempotencyKey: string;
  }
) {
  const { payment } = await createOnlineGatewayOrderInternal(dbClient, ctx, input);
  return payment;
}

export async function createOnlineGatewayCheckout(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    residentId: string;
    stayId?: string | null;
    amountPaise: number;
    method: "UPI" | "CARD" | "NETBANKING";
    idempotencyKey: string;
  }
): Promise<{
  payment: typeof payments.$inferSelect;
  gatewayCheckout: GatewayCheckoutSession;
}> {
  const { payment, organizationName } = await createOnlineGatewayOrderInternal(
    dbClient,
    ctx,
    input
  );
  const gatewayCheckout = buildGatewayCheckoutSession({
    gatewayOrderId: payment.gatewayOrderId ?? payment.receiptNumber,
    receiptNumber: payment.receiptNumber,
    amountPaise: payment.amountPaise,
    organizationName,
  });
  return { payment, gatewayCheckout };
}

async function applyGatewayEventToLedger(
  dbClient: AppDatabase,
  payload: NormalizedGatewayWebhookEvent
) {
  return dbClient.transaction(async (tx) => {
    const [existingByPayId] = await tx
      .select()
      .from(payments)
      .where(eq(payments.gatewayPaymentId, payload.gatewayPaymentId))
      .limit(1);

    if (
      existingByPayId &&
      payload.event === "payment.captured" &&
      existingByPayId.status === "SUCCEEDED"
    ) {
      return { payment: existingByPayId, idempotentReplay: true };
    }

    let payment = payload.gatewayOrderId
      ? (
          await tx
            .select()
            .from(payments)
            .where(eq(payments.gatewayOrderId, payload.gatewayOrderId))
            .limit(1)
        )[0]
      : undefined;

    if (!payment && payload.gatewayPaymentId) {
      payment = existingByPayId;
    }
    if (!payment) throw new NotFoundError("Gateway order not found");

    if (payload.event === "payment.captured") {
      if (payment.status === "SUCCEEDED") {
        return { payment, idempotentReplay: true };
      }

      const fee = payload.gatewayFeePaise ?? Math.round(payment.amountPaise * 0.015);
      const net = payment.amountPaise - fee;

      const [updated] = await tx
        .update(payments)
        .set({
          status: "SUCCEEDED",
          gatewayPaymentId: payload.gatewayPaymentId,
          gatewayFeePaise: fee,
          netAmountPaise: net,
          paidAt: new Date(),
        })
        .where(and(eq(payments.id, payment.id), ne(payments.status, "SUCCEEDED")))
        .returning();

      if (!updated) {
        return { payment, idempotentReplay: true };
      }

      await allocatePaymentToOpenInvoices(
        tx,
        payment.id,
        payment.residentId,
        payment.amountPaise
      );

      await tx.insert(ledgerEntries).values({
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
        residentId: payment.residentId,
        stayId: payment.stayId,
        accountType: "RECEIVABLE",
        direction: "CREDIT",
        amountPaise: payment.amountPaise,
        referenceType: "PAYMENT",
        referenceId: payment.id,
        description: `Online gateway payment ${payment.receiptNumber} (${payload.gatewayPaymentId})`,
        createdByUserId: payment.createdByUserId,
      });

      await tx.insert(gatewaySettlements).values({
        organizationId: payment.organizationId,
        settlementRef: `STL-${payload.gatewayPaymentId}`,
        grossPaise: payment.amountPaise,
        feePaise: fee,
        netPaise: net,
        status: "MATCHED",
        settledAt: new Date(),
      });

      return { payment: updated, idempotentReplay: false };
    }

    if (payload.event === "payment.failed") {
      const [failed] = await tx
        .update(payments)
        .set({ status: "FAILED", gatewayPaymentId: payload.gatewayPaymentId })
        .where(eq(payments.id, payment.id))
        .returning();
      return { payment: failed!, idempotentReplay: false };
    }

    // Reversal: only reverse if previously SUCCEEDED
    if (payment.status !== "SUCCEEDED") {
      return { payment, idempotentReplay: true };
    }

    const [reversed] = await tx
      .update(payments)
      .set({ status: "REVERSED" })
      .where(and(eq(payments.id, payment.id), eq(payments.status, "SUCCEEDED")))
      .returning();

    if (reversed) {
      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, payment.id));

      for (const alloc of allocs) {
        const [inv] = await tx
          .select()
          .from(invoices)
          .where(eq(invoices.id, alloc.invoiceId))
          .limit(1);
        if (inv) {
          const nextPaid = Math.max(0, inv.paidPaise - alloc.amountPaise);
          await tx
            .update(invoices)
            .set({
              paidPaise: nextPaid,
              status: nextPaid === 0 ? "ISSUED" : "PARTIAL",
            })
            .where(eq(invoices.id, inv.id));
        }
      }

      await tx.insert(ledgerEntries).values({
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
        residentId: payment.residentId,
        stayId: payment.stayId,
        accountType:
          payment.category === "SECURITY_DEPOSIT" ? "DEPOSIT_LIABILITY" : "RECEIVABLE",
        direction: "DEBIT",
        amountPaise: payment.amountPaise,
        referenceType: "PAYMENT_REVERSAL",
        referenceId: payment.id,
        description: `Gateway reversal for ${payment.receiptNumber}`,
        createdByUserId: payment.createdByUserId,
      });
    }

    return { payment: reversed ?? payment, idempotentReplay: false };
  });
}

export async function processSignedGatewayWebhook(
  dbClient: AppDatabase,
  rawBody: string,
  signatureHex: string
) {
  const expected = signGatewayWebhookPayload(rawBody);
  const sigBuf = Buffer.from(signatureHex, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new ForbiddenError("Invalid gateway webhook signature");
  }

  const payload = JSON.parse(rawBody) as NormalizedGatewayWebhookEvent;
  return applyGatewayEventToLedger(dbClient, payload);
}

export async function processRazorpayWebhook(
  dbClient: AppDatabase,
  rawBody: string,
  razorpaySignatureHex: string
) {
  verifyRazorpaySignature(rawBody, razorpaySignatureHex);
  const normalized = normalizeRazorpayWebhook(rawBody);
  if (!normalized) {
    return { ignored: true, idempotentReplay: true };
  }
  return applyGatewayEventToLedger(dbClient, normalized);
}

export async function reversePayment(
  dbClient: AppDatabase,
  ctx: AuthContext,
  paymentId: string,
  reason: string
) {
  if (!reason.trim() || reason.trim().length < 3) {
    throw new AppError("Reversal reason is required (min 3 characters)", 422);
  }

  const [payment] = await dbClient
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);
  if (!payment) throw new NotFoundError("Payment not found");

  requirePermission(ctx, "payment:reverse", {
    organizationId: payment.organizationId,
    propertyId: payment.propertyId,
  });

  if (payment.status !== "SUCCEEDED") {
    throw new ConflictError(`Only SUCCEEDED payments can be reversed (current status: ${payment.status})`);
  }

  return dbClient.transaction(async (tx) => {
    if (payment.category === "SECURITY_DEPOSIT") {
      const summary = await getResidentLedgerSummary(
        tx as unknown as AppDatabase,
        payment.organizationId,
        payment.residentId
      );
      if (summary.depositHeldPaise < payment.amountPaise) {
        throw new ConflictError(
          "Cannot reverse deposit payment because part or all of the deposit has already been settled/deducted"
        );
      }
      if (payment.stayId) {
        const [notice] = await tx
          .select()
          .from(checkoutNotices)
          .where(eq(checkoutNotices.stayId, payment.stayId))
          .limit(1);
        if (notice) {
          const [refund] = await tx
            .select()
            .from(refundTransactions)
            .where(eq(refundTransactions.checkoutNoticeId, notice.id))
            .limit(1);
          if (refund) {
            throw new ConflictError(
              "Cannot reverse security deposit after checkout refund has been recorded"
            );
          }
        }
      }
    }

    const [reversed] = await tx
      .update(payments)
      .set({
        status: "REVERSED",
        reversedByUserId: ctx.userId,
        reversedAt: new Date(),
        reversalReason: reason.trim(),
      })
      .where(and(eq(payments.id, payment.id), eq(payments.status, "SUCCEEDED")))
      .returning();

    if (!reversed) {
      throw new ConflictError("Payment status changed concurrently");
    }

    const allocs = await tx
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, payment.id));

    for (const alloc of allocs) {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, alloc.invoiceId))
        .limit(1);
      if (inv) {
        const nextPaid = Math.max(0, inv.paidPaise - alloc.amountPaise);
        const nextStatus =
          nextPaid === 0 ? "ISSUED" : nextPaid >= inv.totalPaise ? "PAID" : "PARTIAL";
        await tx
          .update(invoices)
          .set({ paidPaise: nextPaid, status: nextStatus })
          .where(eq(invoices.id, inv.id));
      }
    }

    await tx.insert(ledgerEntries).values({
      organizationId: payment.organizationId,
      propertyId: payment.propertyId,
      residentId: payment.residentId,
      stayId: payment.stayId,
      accountType:
        payment.category === "SECURITY_DEPOSIT" ? "DEPOSIT_LIABILITY" : "RECEIVABLE",
      direction: "DEBIT",
      amountPaise: payment.amountPaise,
      referenceType: "PAYMENT_REVERSAL",
      referenceId: payment.id,
      description: `Payment reversal ${payment.receiptNumber}: ${reason.trim()}`,
      createdByUserId: ctx.userId,
    });

    if (payment.category === "SECURITY_DEPOSIT") {
      await syncOpenCheckoutDepositFromLedger(
        tx,
        payment.organizationId,
        payment.residentId
      );
    }

    await writeAuditLog(tx, {
      organizationId: payment.organizationId,
      propertyId: payment.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "PAYMENT_REVERSED",
      entityType: "Payment",
      entityId: payment.id,
      reason: reason.trim(),
      beforeSafe: { status: "SUCCEEDED", amountPaise: payment.amountPaise },
      afterSafe: { status: "REVERSED" },
    });

    return reversed;
  });
}

export async function getResidentLedgerSummary(
  dbClient: AppDatabase,
  organizationId: string,
  residentId: string
) {
  const entries = await dbClient
    .select()
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.organizationId, organizationId),
        eq(ledgerEntries.residentId, residentId)
      )
    )
    .orderBy(desc(ledgerEntries.createdAt));

  let receivableDebitsPaise = 0;
  let receivableCreditsPaise = 0;
  let depositCreditsPaise = 0;
  let depositDebitsPaise = 0;

  for (const e of entries) {
    if (e.accountType === "RECEIVABLE") {
      if (e.direction === "DEBIT") receivableDebitsPaise += e.amountPaise;
      else receivableCreditsPaise += e.amountPaise;
    } else if (e.accountType === "DEPOSIT_LIABILITY") {
      if (e.direction === "CREDIT") depositCreditsPaise += e.amountPaise;
      else depositDebitsPaise += e.amountPaise;
    }
  }

  return {
    entries,
    receivableDebitsPaise,
    receivableCreditsPaise,
    outstandingBalancePaise: receivableDebitsPaise - receivableCreditsPaise,
    depositHeldPaise: depositCreditsPaise - depositDebitsPaise,
  };
}

async function syncOpenCheckoutDepositFromLedger(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  organizationId: string,
  residentId: string
) {
  const summary = await getResidentLedgerSummary(
    tx as unknown as AppDatabase,
    organizationId,
    residentId
  );
  const nextDepositHeld = Math.max(0, summary.depositHeldPaise);
  const openNotices = await tx
    .select()
    .from(checkoutNotices)
    .where(
      and(
        eq(checkoutNotices.organizationId, organizationId),
        eq(checkoutNotices.residentId, residentId),
        ne(checkoutNotices.status, "COMPLETED")
      )
    );

  for (const notice of openNotices) {
    const [existingRefund] = await tx
      .select({ id: refundTransactions.id })
      .from(refundTransactions)
      .where(eq(refundTransactions.checkoutNoticeId, notice.id))
      .limit(1);
    if (existingRefund) continue;

    const nextRefundable = Math.max(
      0,
      nextDepositHeld - notice.approvedDeductionsPaise - notice.outstandingDuesPaise
    );
    await tx
      .update(checkoutNotices)
      .set({
        depositHeldPaise: nextDepositHeld,
        refundablePaise: nextRefundable,
      })
      .where(eq(checkoutNotices.id, notice.id));
  }
}

export async function getFinancialReport(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId?: string
) {
  requirePermission(ctx, "finance:report", {
    organizationId: ctx.organizationId,
    propertyId: propertyId ?? null,
  });
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  const orgInvoices = await dbClient
    .select()
    .from(invoices)
    .where(
      propertyId
        ? and(
            eq(invoices.organizationId, ctx.organizationId),
            eq(invoices.propertyId, propertyId),
            ne(invoices.status, "VOID")
          )
        : and(
            eq(invoices.organizationId, ctx.organizationId),
            ne(invoices.status, "VOID")
          )
    );

  const orgPayments = await dbClient
    .select()
    .from(payments)
    .where(
      propertyId
        ? and(
            eq(payments.organizationId, ctx.organizationId),
            eq(payments.propertyId, propertyId)
          )
        : eq(payments.organizationId, ctx.organizationId)
    );

  const orgExpenses = await dbClient
    .select()
    .from(expenses)
    .where(
      propertyId
        ? and(
            eq(expenses.organizationId, ctx.organizationId),
            eq(expenses.propertyId, propertyId)
          )
        : eq(expenses.organizationId, ctx.organizationId)
    );

  const orgLedger = await dbClient
    .select()
    .from(ledgerEntries)
    .where(
      propertyId
        ? and(
            eq(ledgerEntries.organizationId, ctx.organizationId),
            eq(ledgerEntries.propertyId, propertyId)
          )
        : eq(ledgerEntries.organizationId, ctx.organizationId)
    );

  const settlements = await dbClient
    .select()
    .from(gatewaySettlements)
    .where(eq(gatewaySettlements.organizationId, ctx.organizationId));

  // Strictly separate operating revenue from security deposit liabilities
  const accrualBilledRevenuePaise = orgInvoices.reduce(
    (sum, i) => sum + i.totalPaise,
    0
  );
  const outstandingDuesPaise = orgInvoices.reduce(
    (sum, i) => sum + Math.max(0, i.totalPaise - i.paidPaise),
    0
  );

  const succeededRentPayments = orgPayments.filter(
    (p) => p.status === "SUCCEEDED" && p.category !== "SECURITY_DEPOSIT"
  );
  const cashOperatingCollectedPaise = succeededRentPayments.reduce(
    (sum, p) => sum + p.amountPaise,
    0
  );
  const gatewayFeesPaise = succeededRentPayments.reduce(
    (sum, p) => sum + p.gatewayFeePaise,
    0
  );

  const depositLiabilityPaise = orgLedger
    .filter((e) => e.accountType === "DEPOSIT_LIABILITY")
    .reduce(
      (sum, e) => (e.direction === "CREDIT" ? sum + e.amountPaise : sum - e.amountPaise),
      0
    );

  const totalExpensesPaise = orgExpenses.reduce((sum, e) => sum + e.amountPaise, 0);

  return {
    accrualBilledRevenuePaise,
    cashOperatingCollectedPaise,
    outstandingDuesPaise,
    depositLiabilityPaise,
    totalExpensesPaise,
    gatewayFeesPaise,
    netOperatingCashFlowPaise: cashOperatingCollectedPaise - totalExpensesPaise,
    netAccrualIncomePaise: accrualBilledRevenuePaise - totalExpensesPaise,
    pendingVerificationPayments: orgPayments.filter(
      (p) => p.status === "PENDING_VERIFICATION"
    ).length,
    unmatchedSettlements: settlements.filter((s) => s.status !== "MATCHED").length,
  };
}

export async function recordExpense(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    category: string;
    vendorName: string;
    amountPaise: number;
    expenseDate: Date;
    description: string;
    approvalRequestId?: string;
  }
) {
  if (input.amountPaise <= 0 || input.amountPaise > MAX_SINGLE_TRANSACTION_PAISE) {
    throw new AppError(
      "Expense amount must be positive and within single-transaction limits",
      422
    );
  }
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "expense:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const threshold = property.makerCheckerThresholdPaise ?? 100_000;
  if (input.amountPaise > threshold && !input.approvalRequestId) {
    const [existingPending] = await dbClient
      .select()
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.organizationId, property.organizationId),
          eq(approvalRequests.propertyId, property.id),
          eq(approvalRequests.requestType, "EXPENSE"),
          eq(approvalRequests.targetEntityId, property.id),
          eq(approvalRequests.amountPaise, input.amountPaise),
          eq(approvalRequests.status, "PENDING"),
          eq(approvalRequests.requestedByUserId, ctx.userId)
        )
      )
      .limit(1);

    if (existingPending) {
      return {
        pendingApproval: true as const,
        approvalRequest: existingPending,
        expense: null,
      };
    }

    const [req] = await dbClient
      .insert(approvalRequests)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        requestType: "EXPENSE",
        targetEntityId: property.id,
        amountPaise: input.amountPaise,
        reason: `${input.category} (${input.vendorName}): ${input.description}`.slice(
          0,
          300
        ),
        status: "PENDING",
        requestedByUserId: ctx.userId,
      })
      .returning();

    await writeAuditLog(dbClient, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "EXPENSE_APPROVAL_REQUESTED",
      entityType: "ApprovalRequest",
      entityId: req!.id,
      afterSafe: {
        category: input.category,
        vendorName: input.vendorName,
        amountPaise: input.amountPaise,
      },
    });

    return {
      pendingApproval: true as const,
      approvalRequest: req!,
      expense: null,
    };
  }

  return dbClient.transaction(async (tx) => {
    if (input.amountPaise > threshold) {
      const [claimed] = await tx
        .update(approvalRequests)
        .set({ consumedAt: new Date(), consumedByUserId: ctx.userId })
        .where(
          and(
            eq(approvalRequests.id, input.approvalRequestId!),
            eq(approvalRequests.organizationId, property.organizationId),
            eq(approvalRequests.propertyId, property.id),
            eq(approvalRequests.requestType, "EXPENSE"),
            eq(approvalRequests.targetEntityId, property.id),
            eq(approvalRequests.amountPaise, input.amountPaise),
            eq(approvalRequests.status, "APPROVED"),
            isNull(approvalRequests.consumedAt)
          )
        )
        .returning();

      if (
        !claimed ||
        !claimed.reviewedByUserId ||
        claimed.reviewedByUserId === claimed.requestedByUserId
      ) {
        throw new ForbiddenError(
          "Valid, unused maker-checker approval matching this property and exact expense amount is required"
        );
      }
    }

    const [expense] = await tx
      .insert(expenses)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        category: input.category,
        vendorName: input.vendorName,
        amountPaise: input.amountPaise,
        expenseDate: input.expenseDate,
        description: input.description,
        recordedByUserId: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "EXPENSE_RECORDED",
      entityType: "Expense",
      entityId: expense!.id,
      afterSafe: {
        category: input.category,
        amountPaise: input.amountPaise,
        approvalRequestId: input.approvalRequestId ?? null,
      },
    });

    return {
      pendingApproval: false as const,
      expense: expense!,
    };
  });
}
