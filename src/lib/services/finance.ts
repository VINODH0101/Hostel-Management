import crypto from "node:crypto";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  approvalRequests,
  expenses,
  gatewaySettlements,
  invoiceLineItems,
  invoices,
  ledgerEntries,
  paymentAllocations,
  payments,
  properties,
  residents,
  stays,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import { getDaysInMonth, getMonthCycleKey, inclusiveDayCount } from "@/lib/date";
import { getEnv } from "@/lib/env";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { prorateAmountPaise } from "@/lib/money";
import { generateReferenceCode } from "@/lib/utils";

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
  const monthKey = getMonthCycleKey(cycleDate, property.timezone);
  const [yrStr, moStr] = monthKey.split("-");
  const year = Number(yrStr);
  const month = Number(moStr);
  const daysInMonth = getDaysInMonth(year, month);
  const periodStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const periodEnd = new Date(Date.UTC(year, month - 1, daysInMonth, 23, 59, 59));
  const dueDate = new Date(
    Date.UTC(year, month - 1, Math.min(daysInMonth, input.dueInDays ?? 5), 23, 59, 59)
  );
  const cycleKey =
    cycleType === "MONTHLY" ? monthKey : `${cycleType}-${monthKey}`;

  const activeStays = await dbClient
    .select()
    .from(stays)
    .where(and(eq(stays.propertyId, property.id), eq(stays.status, "ACTIVE")));

  let createdCount = 0;
  let skippedCount = 0;
  const createdInvoiceIds: string[] = [];

  for (const stay of activeStays) {
    if (stay.billingStartDate > periodEnd) {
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

    const effectiveStart =
      stay.billingStartDate > periodStart ? stay.billingStartDate : periodStart;
    const activeDays = inclusiveDayCount(effectiveStart, periodEnd);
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

    const extraPaise = input.extraChargePaise ?? 0;
    const totalPaise = baseRentPaise + extraPaise;
    if (totalPaise <= 0) {
      skippedCount++;
      continue;
    }

    const invoiceId = await dbClient.transaction(async (tx) => {
      const invoiceNumber = generateReferenceCode("INV");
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
          periodStart,
          periodEnd,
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
  if (input.amountPaise <= 0) {
    throw new AppError("Adjustment amount must be positive", 422);
  }
  const [invoice] = await dbClient
    .select()
    .from(invoices)
    .where(eq(invoices.id, input.invoiceId))
    .limit(1);
  if (!invoice) throw new NotFoundError("Invoice not found");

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

    const [approval] = await dbClient
      .select()
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.id, input.approvalRequestId),
          eq(approvalRequests.status, "APPROVED")
        )
      )
      .limit(1);
    if (!approval || approval.reviewedByUserId === approval.requestedByUserId) {
      throw new ForbiddenError("Valid maker-checker approval from a different user is required");
    }
  }

  return dbClient.transaction(async (tx) => {
    await tx.insert(ledgerEntries).values({
      organizationId: invoice.organizationId,
      propertyId: invoice.propertyId,
      residentId: invoice.residentId,
      stayId: invoice.stayId,
      accountType: "RECEIVABLE",
      direction: input.direction,
      amountPaise: input.amountPaise,
      referenceType: "ADJUSTMENT",
      referenceId: invoice.id,
      description: `${input.direction === "CREDIT" ? "Credit note" : "Debit adjustment"} on ${invoice.invoiceNumber}: ${input.reason}`,
      createdByUserId: ctx.userId,
    });

    if (input.direction === "CREDIT") {
      const nextPaid = Math.min(
        invoice.totalPaise,
        invoice.paidPaise + input.amountPaise
      );
      const nextStatus = nextPaid >= invoice.totalPaise ? "PAID" : "PARTIAL";
      await tx
        .update(invoices)
        .set({ paidPaise: nextPaid, status: nextStatus })
        .where(eq(invoices.id, invoice.id));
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

  const category = input.category ?? "RENT_DUES";

  return dbClient.transaction(async (tx) => {
    const status = shouldWaitVerification ? "PENDING_VERIFICATION" : "SUCCEEDED";
    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
        residentId: resident.id,
        stayId: input.stayId ?? null,
        receiptNumber: generateReferenceCode("RCPT"),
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
  if (existing) return existing;

  const gatewayOrderId = `ord_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const [payment] = await dbClient
    .insert(payments)
    .values({
      organizationId: resident.organizationId,
      propertyId: resident.primaryPropertyId,
      residentId: resident.id,
      stayId: input.stayId ?? null,
      receiptNumber: generateReferenceCode("RCPT"),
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

  return payment!;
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

  const payload = JSON.parse(rawBody) as {
    event: "payment.captured" | "payment.failed" | "payment.reversed";
    gatewayOrderId: string;
    gatewayPaymentId: string;
    gatewayFeePaise?: number;
  };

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

    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.gatewayOrderId, payload.gatewayOrderId))
      .limit(1);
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
        accountType: "RECEIVABLE",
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
  }
) {
  if (input.amountPaise <= 0) throw new AppError("Expense must be positive", 422);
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

  const [expense] = await dbClient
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

  await writeAuditLog(dbClient, {
    organizationId: property.organizationId,
    propertyId: property.id,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "EXPENSE_RECORDED",
    entityType: "Expense",
    entityId: expense!.id,
    afterSafe: { category: input.category, amountPaise: input.amountPaise },
  });

  return expense!;
}
