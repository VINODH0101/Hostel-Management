import { and, eq, isNull, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  approvalRequests,
  beds,
  checkoutNotices,
  depositDeductions,
  housekeepingTasks,
  ledgerEntries,
  properties,
  refundTransactions,
  residents,
  roomInspections,
  stays,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import { addDays } from "@/lib/date";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { formatINR } from "@/lib/money";
import { generateReferenceCode } from "@/lib/utils";
import { getResidentLedgerSummary } from "./finance";

async function recomputeCheckoutNumbers(
  dbClient: AppDatabase,
  checkoutNoticeId: string
) {
  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  const deductions = await dbClient
    .select()
    .from(depositDeductions)
    .where(eq(depositDeductions.checkoutNoticeId, notice.id));

  const approvedDeductions = deductions
    .filter((d) => d.status === "APPROVED")
    .reduce((sum, d) => sum + d.amountPaise, 0);

  const hasDisputed = deductions.some((d) => d.status === "DISPUTED");
  const hasProposed = deductions.some((d) => d.status === "PROPOSED");
  const refundablePaise = Math.max(
    0,
    notice.depositHeldPaise - approvedDeductions - notice.outstandingDuesPaise
  );

  const nextStatus = hasDisputed
    ? "DISPUTED"
    : notice.status === "DISPUTED"
      ? "SETTLEMENT_REVIEW"
      : notice.status;

  const [updated] = await dbClient
    .update(checkoutNotices)
    .set({
      approvedDeductionsPaise: approvedDeductions,
      refundablePaise,
      status: nextStatus,
    })
    .where(eq(checkoutNotices.id, notice.id))
    .returning();

  return { notice: updated!, deductions, hasDisputed, hasProposed };
}

export async function submitCheckoutNotice(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    stayId: string;
    reason: string;
    requestedDepartureDate?: Date;
  }
) {
  const [stay] = await dbClient
    .select()
    .from(stays)
    .where(eq(stays.id, input.stayId))
    .limit(1);
  if (!stay) throw new NotFoundError("Stay not found");
  if (stay.status !== "ACTIVE") {
    throw new ConflictError("Checkout notice can only be submitted for an ACTIVE stay");
  }

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, stay.residentId))
    .limit(1);

  const isResidentSelf =
    ctx.activeRole === "RESIDENT" && resident?.userId === ctx.userId;

  if (!isResidentSelf) {
    requirePermission(ctx, "checkout:initiate", {
      organizationId: stay.organizationId,
      propertyId: stay.propertyId,
    });
  }

  const [existingOpenNotice] = await dbClient
    .select({ id: checkoutNotices.id })
    .from(checkoutNotices)
    .where(
      and(
        eq(checkoutNotices.stayId, stay.id),
        ne(checkoutNotices.status, "COMPLETED")
      )
    )
    .limit(1);
  if (existingOpenNotice) {
    throw new ConflictError(
      "A move-out checkout notice is already open for this resident's stay"
    );
  }

  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, stay.propertyId))
    .limit(1);

  const now = new Date();
  const policyDays = property?.noticePeriodDays ?? 30;
  const policyDeparture = addDays(now, policyDays);
  const expectedDepartureDate =
    input.requestedDepartureDate && input.requestedDepartureDate > policyDeparture
      ? input.requestedDepartureDate
      : policyDeparture;

  const ledgerSummary = await getResidentLedgerSummary(
    dbClient,
    stay.organizationId,
    stay.residentId
  );

  const hasDepositLedger = ledgerSummary.entries.some(
    (e) => e.accountType === "DEPOSIT_LIABILITY"
  );
  const depositHeldPaise = hasDepositLedger
    ? Math.max(0, ledgerSummary.depositHeldPaise)
    : stay.depositPaise;
  const outstandingDuesPaise = Math.max(0, ledgerSummary.outstandingBalancePaise);
  const refundablePaise = Math.max(0, depositHeldPaise - outstandingDuesPaise);

  const [notice] = await dbClient
    .insert(checkoutNotices)
    .values({
      organizationId: stay.organizationId,
      propertyId: stay.propertyId,
      residentId: stay.residentId,
      stayId: stay.id,
      noticeSubmittedAt: now,
      policyNoticeDays: policyDays,
      expectedDepartureDate,
      status: "NOTICE_SUBMITTED",
      reason: input.reason,
      depositHeldPaise,
      outstandingDuesPaise,
      approvedDeductionsPaise: 0,
      refundablePaise,
      createdByUserId: ctx.userId,
    })
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: stay.organizationId,
    propertyId: stay.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "CHECKOUT_NOTICE_SUBMITTED",
    entityType: "CheckoutNotice",
    entityId: notice!.id,
    afterSafe: {
      noticeSubmittedAt: now.toISOString(),
      expectedDepartureDate: expectedDepartureDate.toISOString(),
      depositHeldPaise,
      outstandingDuesPaise,
      refundablePaise,
    },
  });

  return notice!;
}

export async function recordRoomInspection(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    stayId: string;
    inspectionType: "MOVE_IN" | "MOVE_OUT";
    checklist: Array<{
      item: string;
      condition: "GOOD" | "DAMAGED" | "MISSING";
      notes?: string;
    }>;
    photoKeys?: string[];
    checkoutNoticeId?: string;
  }
) {
  const [stay] = await dbClient
    .select()
    .from(stays)
    .where(eq(stays.id, input.stayId))
    .limit(1);
  if (!stay) throw new NotFoundError("Stay not found");

  requirePermission(ctx, "checkout:inspect", {
    organizationId: stay.organizationId,
    propertyId: stay.propertyId,
  });

  const [bed] = await dbClient
    .select()
    .from(beds)
    .where(eq(beds.id, stay.bedId))
    .limit(1);
  if (!bed) throw new NotFoundError("Bed not found");

  const [inspection] = await dbClient
    .insert(roomInspections)
    .values({
      organizationId: stay.organizationId,
      propertyId: stay.propertyId,
      stayId: stay.id,
      roomId: bed.roomId,
      bedId: bed.id,
      inspectionType: input.inspectionType,
      checklist: input.checklist,
      photoKeys: input.photoKeys ?? [],
      inspectedByUserId: ctx.userId,
    })
    .returning();

  if (input.inspectionType === "MOVE_OUT" && input.checkoutNoticeId) {
    await dbClient
      .update(checkoutNotices)
      .set({ status: "SETTLEMENT_REVIEW" })
      .where(eq(checkoutNotices.id, input.checkoutNoticeId));
  }

  return inspection!;
}

export async function addDepositDeduction(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    checkoutNoticeId: string;
    category: "DAMAGE" | "UNPAID_RENT" | "CLEANING" | "KEY_LOSS" | "NOTICE_SHORTFALL";
    description: string;
    amountPaise: number;
    evidenceInspectionId?: string;
  }
) {
  if (input.amountPaise <= 0) {
    throw new AppError("Deduction amount must be positive", 422);
  }

  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, input.checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  requirePermission(ctx, "checkout:deduct", {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
  });

  if (notice.status === "COMPLETED") {
    throw new ConflictError("Cannot add deductions after settlement is completed");
  }

  const existingDeductions = await dbClient
    .select()
    .from(depositDeductions)
    .where(eq(depositDeductions.checkoutNoticeId, notice.id));

  const existingNonWaivedSum = existingDeductions
    .filter((d) => d.status !== "WAIVED")
    .reduce((sum, d) => sum + d.amountPaise, 0);

  if (existingNonWaivedSum + input.amountPaise > notice.depositHeldPaise) {
    throw new AppError(
      `Total deductions (${formatINR(existingNonWaivedSum + input.amountPaise)}) cannot exceed security deposit held (${formatINR(notice.depositHeldPaise)})`,
      422,
      "DEDUCTION_EXCEEDS_DEPOSIT"
    );
  }

  const [deduction] = await dbClient
    .insert(depositDeductions)
    .values({
      organizationId: notice.organizationId,
      checkoutNoticeId: notice.id,
      category: input.category,
      description: input.description,
      amountPaise: input.amountPaise,
      status: "PROPOSED",
      evidenceInspectionId: input.evidenceInspectionId ?? null,
    })
    .returning();

  const recomputed = await recomputeCheckoutNumbers(dbClient, notice.id);

  await writeAuditLog(dbClient, {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "DEPOSIT_DEDUCTION_ADDED",
    entityType: "DepositDeduction",
    entityId: deduction!.id,
    afterSafe: {
      category: input.category,
      amountPaise: input.amountPaise,
      refundablePaise: recomputed.notice.refundablePaise,
    },
  });

  return { deduction: deduction!, notice: recomputed.notice };
}

export async function disputeDepositDeduction(
  dbClient: AppDatabase,
  ctx: AuthContext,
  deductionId: string,
  disputeReason: string
) {
  const [deduction] = await dbClient
    .select()
    .from(depositDeductions)
    .where(eq(depositDeductions.id, deductionId))
    .limit(1);
  if (!deduction) throw new NotFoundError("Deduction not found");

  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, deduction.checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, notice.residentId))
    .limit(1);

  const isResidentSelf =
    ctx.activeRole === "RESIDENT" && resident?.userId === ctx.userId;
  if (!isResidentSelf) {
    requirePermission(ctx, "checkout:dispute", {
      organizationId: notice.organizationId,
    });
  }

  await dbClient
    .update(depositDeductions)
    .set({
      status: "DISPUTED",
      disputeReason,
      disputedAt: new Date(),
    })
    .where(eq(depositDeductions.id, deduction.id));

  const recomputed = await recomputeCheckoutNumbers(dbClient, notice.id);

  await writeAuditLog(dbClient, {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "DEDUCTION_DISPUTED",
    entityType: "DepositDeduction",
    entityId: deduction.id,
    reason: disputeReason,
  });

  return recomputed.notice;
}

export async function resolveDeductionDispute(
  dbClient: AppDatabase,
  ctx: AuthContext,
  deductionId: string,
  decision: "APPROVED" | "WAIVED",
  resolutionNotes: string,
  revisedAmountPaise?: number
) {
  const [deduction] = await dbClient
    .select()
    .from(depositDeductions)
    .where(eq(depositDeductions.id, deductionId))
    .limit(1);
  if (!deduction) throw new NotFoundError("Deduction not found");

  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, deduction.checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  requirePermission(ctx, "checkout:deduct", {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
  });

  if (decision === "APPROVED" && revisedAmountPaise !== undefined) {
    const existingDeductions = await dbClient
      .select()
      .from(depositDeductions)
      .where(eq(depositDeductions.checkoutNoticeId, notice.id));
    const otherNonWaivedSum = existingDeductions
      .filter((d) => d.id !== deduction.id && d.status !== "WAIVED")
      .reduce((sum, d) => sum + d.amountPaise, 0);
    if (otherNonWaivedSum + revisedAmountPaise > notice.depositHeldPaise) {
      throw new AppError(
        `Revised total deductions (${formatINR(otherNonWaivedSum + revisedAmountPaise)}) cannot exceed security deposit held (${formatINR(notice.depositHeldPaise)})`,
        422,
        "DEDUCTION_EXCEEDS_DEPOSIT"
      );
    }
  }

  await dbClient
    .update(depositDeductions)
    .set({
      status: decision,
      amountPaise:
        decision === "WAIVED"
          ? 0
          : revisedAmountPaise ?? deduction.amountPaise,
      resolvedByUserId: ctx.userId,
      resolvedAt: new Date(),
      resolutionNotes,
    })
    .where(eq(depositDeductions.id, deduction.id));

  const recomputed = await recomputeCheckoutNumbers(dbClient, notice.id);

  await writeAuditLog(dbClient, {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: `DEDUCTION_${decision}`,
    entityType: "DepositDeduction",
    entityId: deduction.id,
    reason: resolutionNotes,
  });

  return recomputed.notice;
}

export async function acknowledgeDepositDeduction(
  dbClient: AppDatabase,
  ctx: AuthContext,
  deductionId: string
) {
  const [deduction] = await dbClient
    .select()
    .from(depositDeductions)
    .where(eq(depositDeductions.id, deductionId))
    .limit(1);
  if (!deduction) throw new NotFoundError("Deduction not found");

  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, deduction.checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  const [resident] = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.id, notice.residentId))
    .limit(1);

  if (ctx.activeRole !== "RESIDENT" || resident?.userId !== ctx.userId) {
    throw new ForbiddenError(
      "Only the resident for this checkout notice can acknowledge proposed deductions"
    );
  }

  if (deduction.status !== "PROPOSED") {
    throw new ConflictError(`Deduction is ${deduction.status} and cannot be acknowledged`);
  }

  const now = new Date();
  await dbClient
    .update(depositDeductions)
    .set({
      status: "APPROVED",
      residentAcknowledgedAt: now,
      residentAcknowledgedByUserId: ctx.userId,
      resolvedAt: now,
      resolvedByUserId: ctx.userId,
      resolutionNotes: "Acknowledged by resident",
    })
    .where(and(eq(depositDeductions.id, deduction.id), eq(depositDeductions.status, "PROPOSED")));

  const recomputed = await recomputeCheckoutNumbers(dbClient, notice.id);

  await writeAuditLog(dbClient, {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "DEDUCTION_ACKNOWLEDGED",
    entityType: "DepositDeduction",
    entityId: deduction.id,
    afterSafe: {
      amountPaise: deduction.amountPaise,
      refundablePaise: recomputed.notice.refundablePaise,
    },
  });

  return recomputed.notice;
}

export async function approveOrRejectMakerChecker(
  dbClient: AppDatabase,
  ctx: AuthContext,
  approvalRequestId: string,
  decision: "APPROVED" | "REJECTED",
  reviewNotes: string
) {
  const [req] = await dbClient
    .select()
    .from(approvalRequests)
    .where(eq(approvalRequests.id, approvalRequestId))
    .limit(1);
  if (!req) throw new NotFoundError("Approval request not found");

  requirePermission(ctx, "finance:approve_maker_checker", {
    organizationId: req.organizationId,
    propertyId: req.propertyId,
  });

  if (req.requestedByUserId === ctx.userId) {
    throw new ForbiddenError(
      "Maker-checker violation: requester cannot approve their own transaction"
    );
  }

  if (req.status !== "PENDING") {
    throw new ConflictError(`Request is already ${req.status}`);
  }

  const [updated] = await dbClient
    .update(approvalRequests)
    .set({
      status: decision,
      reviewedByUserId: ctx.userId,
      reviewedAt: new Date(),
      reviewNotes,
    })
    .where(eq(approvalRequests.id, req.id))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: req.organizationId,
    propertyId: req.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: `MAKER_CHECKER_${decision}`,
    entityType: "ApprovalRequest",
    entityId: req.id,
    reason: reviewNotes,
  });

  return updated!;
}

export async function confirmPhysicalExitAndSettleRefund(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    checkoutNoticeId: string;
    refundAmountPaise: number;
    refundMethod: "UPI" | "BANK_TRANSFER" | "CASH";
    idempotencyKey: string;
    approvalRequestId?: string;
  }
) {
  const [notice] = await dbClient
    .select()
    .from(checkoutNotices)
    .where(eq(checkoutNotices.id, input.checkoutNoticeId))
    .limit(1);
  if (!notice) throw new NotFoundError("Checkout notice not found");

  requirePermission(ctx, "checkout:refund", {
    organizationId: notice.organizationId,
    propertyId: notice.propertyId,
  });

  // Idempotent replay check before doing anything
  const [existingRefund] = await dbClient
    .select()
    .from(refundTransactions)
    .where(eq(refundTransactions.checkoutNoticeId, notice.id))
    .limit(1);
  if (existingRefund) {
    return {
      refund: existingRefund,
      notice,
      idempotentReplay: true,
      pendingApproval: false,
    };
  }

  const recomputed = await recomputeCheckoutNumbers(dbClient, notice.id);
  if (recomputed.hasDisputed) {
    throw new ConflictError(
      "Disputed deductions exist. Resolve or waive disputes before finalizing deposit settlement."
    );
  }
  if (recomputed.hasProposed) {
    throw new ConflictError(
      "Unacknowledged proposed deductions exist. Resident must acknowledge them or dispute/resolve them before settlement."
    );
  }

  const maxRefundable = recomputed.notice.refundablePaise;
  if (input.refundAmountPaise < 0 || input.refundAmountPaise > maxRefundable) {
    throw new AppError(
      `Refund amount (${formatINR(input.refundAmountPaise)}) exceeds refundable balance (${formatINR(maxRefundable)})`,
      422
    );
  }

  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, notice.propertyId))
    .limit(1);
  const threshold = property?.makerCheckerThresholdPaise ?? 100_000;

  if (input.refundAmountPaise > threshold) {
    if (!input.approvalRequestId) {
      const [existingPending] = await dbClient
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.organizationId, notice.organizationId),
            eq(approvalRequests.targetEntityId, notice.id),
            eq(approvalRequests.requestType, "REFUND"),
            eq(approvalRequests.amountPaise, input.refundAmountPaise),
            eq(approvalRequests.status, "PENDING")
          )
        )
        .limit(1);

      if (existingPending) {
        return {
          pendingApproval: true,
          approvalRequest: existingPending,
          idempotentReplay: false,
        };
      }

      const [residentRow] = await dbClient
        .select({ fullName: residents.fullName })
        .from(residents)
        .where(eq(residents.id, notice.residentId))
        .limit(1);

      const [req] = await dbClient
        .insert(approvalRequests)
        .values({
          organizationId: notice.organizationId,
          propertyId: notice.propertyId,
          requestType: "REFUND",
          targetEntityId: notice.id,
          amountPaise: input.refundAmountPaise,
          reason: `Security deposit refund for ${residentRow?.fullName ?? "resident"} (INR ${(
            input.refundAmountPaise / 100
          ).toLocaleString("en-IN")})`,
          status: "PENDING",
          requestedByUserId: ctx.userId,
        })
        .returning();

      return {
        pendingApproval: true,
        approvalRequest: req!,
        idempotentReplay: false,
      };
    }
  }

  return dbClient.transaction(async (tx) => {
    const now = new Date();
    const retentionDays = property?.retentionDaysAfterCheckout ?? 365;

    if (input.refundAmountPaise > threshold) {
      const [claimed] = await tx
        .update(approvalRequests)
        .set({ consumedAt: now, consumedByUserId: ctx.userId })
        .where(
          and(
            eq(approvalRequests.id, input.approvalRequestId!),
            eq(approvalRequests.organizationId, notice.organizationId),
            eq(approvalRequests.propertyId, notice.propertyId),
            eq(approvalRequests.requestType, "REFUND"),
            eq(approvalRequests.targetEntityId, notice.id),
            eq(approvalRequests.amountPaise, input.refundAmountPaise),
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
          "Valid, unused maker-checker approval by a second authorizer matching this checkout and exact refund amount is required"
        );
      }
    }

    // 2. Confirm physical exit on Stay
    const [stay] = await tx
      .update(stays)
      .set({
        status: "CHECKED_OUT",
        actualExitDate: now,
        retentionExpiresAt: addDays(now, retentionDays),
      })
      .where(and(eq(stays.id, notice.stayId), eq(stays.status, "ACTIVE")))
      .returning();

    if (stay) {
      // 3. Move bed into CLEANING (not sellable VACANT) and generate turnover task
      await tx
        .update(beds)
        .set({ status: "CLEANING" })
        .where(eq(beds.id, stay.bedId));

      const [bed] = await tx
        .select()
        .from(beds)
        .where(eq(beds.id, stay.bedId))
        .limit(1);

      if (bed) {
        await tx.insert(housekeepingTasks).values({
          organizationId: notice.organizationId,
          propertyId: notice.propertyId,
          roomId: bed.roomId,
          bedId: bed.id,
          checkoutNoticeId: notice.id,
          taskType: "TURNOVER",
          status: "OPEN",
          checklist: [
            { item: "Deep clean room & mattress", done: false },
            { item: "Verify all keys & locker items returned", done: false },
            { item: "Mark bed ready for next allocation", done: false },
          ],
        });
      }
    }

    // 4. Record idempotent refund transaction + release Deposit Liability on ledger
    const [refund] = await tx
      .insert(refundTransactions)
      .values({
        organizationId: notice.organizationId,
        checkoutNoticeId: notice.id,
        residentId: notice.residentId,
        amountPaise: input.refundAmountPaise,
        method: input.refundMethod,
        referenceCode: generateReferenceCode("RFND"),
        idempotencyKey: input.idempotencyKey,
        approvalRequestId: input.approvalRequestId ?? null,
        refundedByUserId: ctx.userId,
        refundedAt: now,
      })
      .returning();

    if (recomputed.notice.approvedDeductionsPaise > 0) {
      await tx.insert(ledgerEntries).values({
        organizationId: notice.organizationId,
        propertyId: notice.propertyId,
        residentId: notice.residentId,
        stayId: notice.stayId,
        accountType: "DEPOSIT_LIABILITY",
        direction: "DEBIT",
        amountPaise: recomputed.notice.approvedDeductionsPaise,
        referenceType: "DEDUCTION",
        referenceId: notice.id,
        description: "Authorized checkout deductions applied against security deposit",
        createdByUserId: ctx.userId,
      });
    }

    if (input.refundAmountPaise > 0) {
      await tx.insert(ledgerEntries).values({
        organizationId: notice.organizationId,
        propertyId: notice.propertyId,
        residentId: notice.residentId,
        stayId: notice.stayId,
        accountType: "DEPOSIT_LIABILITY",
        direction: "DEBIT",
        amountPaise: input.refundAmountPaise,
        referenceType: "REFUND",
        referenceId: refund!.id,
        description: `Security deposit refund ${refund!.referenceCode} (${input.refundMethod})`,
        createdByUserId: ctx.userId,
      });
    }

    const [completedNotice] = await tx
      .update(checkoutNotices)
      .set({ status: "COMPLETED", actualExitAt: now })
      .where(eq(checkoutNotices.id, notice.id))
      .returning();

    await writeAuditLog(tx, {
      organizationId: notice.organizationId,
      propertyId: notice.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "CHECKOUT_COMPLETED_AND_REFUNDED",
      entityType: "CheckoutNotice",
      entityId: notice.id,
      afterSafe: {
        refundAmountPaise: input.refundAmountPaise,
        deductionsPaise: recomputed.notice.approvedDeductionsPaise,
        refundRef: refund!.referenceCode,
      },
    });

    return {
      refund: refund!,
      notice: completedNotice!,
      idempotentReplay: false,
      pendingApproval: false,
    };
  });
}

export async function completeHousekeepingTurnover(
  dbClient: AppDatabase,
  ctx: AuthContext,
  taskId: string,
  lostItemsNote?: string
) {
  const [task] = await dbClient
    .select()
    .from(housekeepingTasks)
    .where(eq(housekeepingTasks.id, taskId))
    .limit(1);
  if (!task) throw new NotFoundError("Housekeeping task not found");

  requirePermission(ctx, "housekeeping:manage", {
    organizationId: task.organizationId,
    propertyId: task.propertyId,
  });

  if (task.status === "COMPLETED") return task;

  return dbClient.transaction(async (tx) => {
    const completedChecklist = (task.checklist ?? []).map((item) => ({
      ...item,
      done: true,
    }));
    const [updated] = await tx
      .update(housekeepingTasks)
      .set({
        status: "COMPLETED",
        checklist: completedChecklist,
        lostItemsNote: lostItemsNote ?? null,
        completedAt: new Date(),
      })
      .where(eq(housekeepingTasks.id, task.id))
      .returning();

    if (task.bedId) {
      await tx
        .update(beds)
        .set({ status: "VACANT" })
        .where(and(eq(beds.id, task.bedId), eq(beds.status, "CLEANING")));
    }

    await writeAuditLog(tx, {
      organizationId: task.organizationId,
      propertyId: task.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "HOUSEKEEPING_TURNOVER_COMPLETED",
      entityType: "HousekeepingTask",
      entityId: task.id,
      afterSafe: { bedId: task.bedId, lostItemsNote: lostItemsNote ?? null },
    });

    return updated!;
  });
}
