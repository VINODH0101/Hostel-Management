import { and, eq, inArray, lt, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  announcements,
  beds,
  checkoutNotices,
  invoices,
  ledgerEntries,
  maintenanceTickets,
  notificationOutbox,
  payments,
  properties,
  reservationHolds,
  residents,
  roleAssignments,
  stays,
  ticketEvents,
  utilityMeterReadings,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import { getDaysInMonth, inclusiveDayCount } from "@/lib/date";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { splitAmountByWeights } from "@/lib/money";
import { generateReferenceCode } from "@/lib/utils";
import { getPropertyOccupancySummary } from "./beds";

function computeSlaHours(priority: "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY"): number {
  switch (priority) {
    case "EMERGENCY":
      return 2;
    case "HIGH":
      return 12;
    case "MEDIUM":
      return 48;
    case "LOW":
      return 72;
  }
}

export async function createMaintenanceTicket(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    roomId?: string | null;
    residentId?: string | null;
    category: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY";
    title: string;
    description: string;
    photoKeys?: string[];
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  if (ctx.activeRole === "RESIDENT") {
    requirePermission(ctx, "ticket:create");
  } else {
    requirePermission(ctx, "ticket:create", {
      organizationId: property.organizationId,
      propertyId: property.id,
    });
  }

  const now = new Date();
  const slaDueAt = new Date(
    now.getTime() + computeSlaHours(input.priority) * 3600 * 1000
  );

  return dbClient.transaction(async (tx) => {
    const [ticket] = await tx
      .insert(maintenanceTickets)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        roomId: input.roomId ?? null,
        residentId: input.residentId ?? null,
        ticketCode: generateReferenceCode("TKT"),
        category: input.category,
        priority: input.priority,
        status: "OPEN",
        title: input.title,
        description: input.description,
        photoKeys: input.photoKeys ?? [],
        slaDueAt,
        createdByUserId: ctx.userId,
      })
      .returning();

    await tx.insert(ticketEvents).values({
      ticketId: ticket!.id,
      actorUserId: ctx.userId,
      fromStatus: null,
      toStatus: "OPEN",
      comment: `Ticket logged (${input.priority})`,
    });

    // Emergency issues route immediately to property admins/wardens
    if (input.priority === "EMERGENCY") {
      const managers = await tx
        .select()
        .from(roleAssignments)
        .where(
          and(
            eq(roleAssignments.organizationId, property.organizationId),
            eq(roleAssignments.isActive, true),
            inArray(roleAssignments.role, [
              "HOSTEL_OWNER",
              "HOSTEL_ADMIN",
              "WARDEN",
            ])
          )
        );

      const seenUsers = new Set<string>();
      for (const m of managers) {
        if (seenUsers.has(m.userId)) continue;
        seenUsers.add(m.userId);
        await tx
          .insert(notificationOutbox)
          .values({
            organizationId: property.organizationId,
            recipientUserId: m.userId,
            channel: "IN_APP",
            dedupKey: `EMERGENCY_TKT:${ticket!.id}:${m.userId}`,
            previewTitle: `Emergency Maintenance Alert (${property.code})`,
            safeBody: `${ticket!.ticketCode}: ${ticket!.title} requires immediate attention.`,
            status: "SENT",
          })
          .onConflictDoNothing();
      }
    }

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "MAINTENANCE_TICKET_CREATED",
      entityType: "MaintenanceTicket",
      entityId: ticket!.id,
      afterSafe: { priority: input.priority, ticketCode: ticket!.ticketCode },
    });

    return ticket!;
  });
}

export async function transitionMaintenanceTicket(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    ticketId: string;
    nextStatus: "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "REOPENED";
    assignedToUserId?: string | null;
    comment: string;
  }
) {
  const [ticket] = await dbClient
    .select()
    .from(maintenanceTickets)
    .where(eq(maintenanceTickets.id, input.ticketId))
    .limit(1);
  if (!ticket) throw new NotFoundError("Maintenance ticket not found");

  if (ctx.activeRole === "RESIDENT") {
    const [resident] = await dbClient
      .select()
      .from(residents)
      .where(
        and(
          eq(residents.userId, ctx.userId),
          eq(residents.id, ticket.residentId ?? "")
        )
      )
      .limit(1);
    if (!resident) {
      throw new ForbiddenError("Cannot update another resident's ticket");
    }
    if (input.nextStatus !== "REOPENED" && input.nextStatus !== "CLOSED") {
      throw new ForbiddenError("Residents can only confirm closure or reopen resolved tickets");
    }
  } else {
    requirePermission(ctx, "ticket:manage", {
      organizationId: ticket.organizationId,
      propertyId: ticket.propertyId,
    });

    if (
      ctx.activeRole === "MAINTENANCE_STAFF" &&
      ticket.assignedToUserId !== ctx.userId
    ) {
      throw new ForbiddenError("Maintenance staff can only update tickets assigned to them");
    }
  }

  return dbClient.transaction(async (tx) => {
    const now = new Date();
    const [updated] = await tx
      .update(maintenanceTickets)
      .set({
        status: input.nextStatus,
        assignedToUserId:
          input.assignedToUserId !== undefined
            ? input.assignedToUserId
            : ticket.assignedToUserId,
        resolvedAt: input.nextStatus === "RESOLVED" ? now : ticket.resolvedAt,
        closedAt: input.nextStatus === "CLOSED" ? now : ticket.closedAt,
        reopenedCount:
          input.nextStatus === "REOPENED"
            ? ticket.reopenedCount + 1
            : ticket.reopenedCount,
      })
      .where(eq(maintenanceTickets.id, ticket.id))
      .returning();

    // Immutable ticket history preserved on close/reopen
    await tx.insert(ticketEvents).values({
      ticketId: ticket.id,
      actorUserId: ctx.userId,
      fromStatus: ticket.status,
      toStatus: input.nextStatus,
      comment: input.comment,
    });

    return updated!;
  });
}

export async function publishAnnouncementAndNotify(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId?: string | null;
    targetRoles: string[];
    title: string;
    body: string;
    isUrgent?: boolean;
  }
) {
  requirePermission(ctx, "announcement:manage", {
    organizationId: ctx.organizationId,
    propertyId: input.propertyId ?? null,
  });
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  return dbClient.transaction(async (tx) => {
    const [announcement] = await tx
      .insert(announcements)
      .values({
        organizationId: ctx.organizationId!,
        propertyId: input.propertyId ?? null,
        targetRoles: input.targetRoles,
        title: input.title,
        body: input.body,
        isUrgent: input.isUrgent ?? false,
        createdByUserId: ctx.userId,
      })
      .returning();

    const assignments = await tx
      .select()
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.organizationId, ctx.organizationId!),
          eq(roleAssignments.isActive, true)
        )
      );

    const recipients = new Set<string>();
    for (const a of assignments) {
      if (input.propertyId && a.propertyId && a.propertyId !== input.propertyId) {
        continue;
      }
      if (
        !input.targetRoles.includes("ALL") &&
        !input.targetRoles.includes(a.role)
      ) {
        continue;
      }
      recipients.add(a.userId);
    }

    for (const userId of recipients) {
      await tx
        .insert(notificationOutbox)
        .values({
          organizationId: ctx.organizationId!,
          recipientUserId: userId,
          channel: "IN_APP",
          dedupKey: `ANNOUNCE:${announcement!.id}:${userId}`,
          previewTitle: input.isUrgent ? `Urgent Notice` : `Hostel Notice`,
          safeBody: input.title,
          status: "SENT",
        })
        .onConflictDoNothing();
    }

    return announcement!;
  });
}

export async function dispatchOverdueReminders(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId: string,
  eventDate = new Date()
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "announcement:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const dateKey = eventDate.toISOString().slice(0, 10);
  const overdueInvoices = await dbClient
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.propertyId, property.id),
        inArray(invoices.status, ["ISSUED", "PARTIAL"]),
        lt(invoices.dueDate, eventDate)
      )
    );

  let sentCount = 0;
  let deduplicatedCount = 0;

  for (const inv of overdueInvoices) {
    const [resident] = await dbClient
      .select()
      .from(residents)
      .where(eq(residents.id, inv.residentId))
      .limit(1);

    if (!resident?.userId) continue;

    const dedupKey = `OVERDUE_REMINDER:${inv.id}:${dateKey}`;
    const inserted = await dbClient
      .insert(notificationOutbox)
      .values({
        organizationId: property.organizationId,
        recipientUserId: resident.userId,
        channel: "WHATSAPP",
        dedupKey,
        previewTitle: "Payment reminder from accommodation office",
        safeBody: `Invoice ${inv.invoiceNumber} has a pending balance. Please check your resident portal for details.`,
        status: "SENT",
      })
      .onConflictDoNothing()
      .returning();

    if (inserted.length > 0) sentCount++;
    else deduplicatedCount++;
  }

  return { sentCount, deduplicatedCount, totalOverdue: overdueInvoices.length };
}

export async function recordMeterReadingAndSplitBill(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    roomId: string;
    utilityType: "ELECTRICITY" | "WATER" | "GAS";
    billingPeriodKey: string;
    previousReading: number;
    currentReading: number;
    isMeterReset?: boolean;
    resetNote?: string;
    ratePerUnitPaise: number;
    photoStorageKey?: string;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "utility:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  if (input.currentReading < 0 || input.previousReading < 0) {
    throw new AppError("Meter readings cannot be negative", 422);
  }

  let unitsConsumed = input.currentReading - input.previousReading;
  if (unitsConsumed < 0) {
    if (!input.isMeterReset || !input.resetNote?.trim()) {
      throw new AppError(
        "Current reading is less than previous reading. Mark isMeterReset with a documented reset note if the meter rolled over or was replaced.",
        422
      );
    }
    unitsConsumed = input.currentReading;
  }

  const totalChargePaise = unitsConsumed * input.ratePerUnitPaise;

  return dbClient.transaction(async (tx) => {
    const [reading] = await tx
      .insert(utilityMeterReadings)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        roomId: input.roomId,
        utilityType: input.utilityType,
        billingPeriodKey: input.billingPeriodKey,
        previousReading: input.previousReading,
        currentReading: input.currentReading,
        isMeterReset: input.isMeterReset ?? false,
        resetNote: input.resetNote ?? null,
        unitsConsumed,
        ratePerUnitPaise: input.ratePerUnitPaise,
        totalChargePaise,
        photoStorageKey: input.photoStorageKey ?? null,
        billedAt: new Date(),
        recordedByUserId: ctx.userId,
      })
      .returning();

    // Find active stays in this room to split charges fairly by active days
    const roomBeds = await tx
      .select()
      .from(beds)
      .where(eq(beds.roomId, input.roomId));
    const bedIds = roomBeds.map((b) => b.id);

    const activeStays =
      bedIds.length > 0
        ? await tx
            .select()
            .from(stays)
            .where(and(inArray(stays.bedId, bedIds), eq(stays.status, "ACTIVE")))
        : [];

    const allocations: Array<{ residentId: string; stayId: string; sharePaise: number }> = [];

    if (activeStays.length > 0 && totalChargePaise > 0) {
      const [yrStr, moStr] = input.billingPeriodKey.split("-");
      const yr = Number(yrStr) || new Date().getUTCFullYear();
      const mo = Number(moStr) || new Date().getUTCMonth() + 1;
      const daysInPeriod = getDaysInMonth(yr, mo);
      const periodStart = new Date(Date.UTC(yr, mo - 1, 1));
      const periodEnd = new Date(Date.UTC(yr, mo - 1, daysInPeriod));

      const weights = activeStays.map((s) => {
        const effStart = s.billingStartDate > periodStart ? s.billingStartDate : periodStart;
        return Math.max(1, inclusiveDayCount(effStart, periodEnd));
      });

      const shares = splitAmountByWeights(totalChargePaise, weights);

      for (let i = 0; i < activeStays.length; i++) {
        const stay = activeStays[i]!;
        const sharePaise = shares[i] ?? 0;
        if (sharePaise <= 0) continue;

        await tx.insert(ledgerEntries).values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: stay.residentId,
          stayId: stay.id,
          accountType: "RECEIVABLE",
          direction: "DEBIT",
          amountPaise: sharePaise,
          referenceType: "UTILITY_SPLIT",
          referenceId: reading!.id,
          description: `${input.utilityType} split (${input.billingPeriodKey}): ${unitsConsumed} units shared across ${activeStays.length} occupant(s) (${weights[i]} day weight)`,
          createdByUserId: ctx.userId,
        });

        allocations.push({
          residentId: stay.residentId,
          stayId: stay.id,
          sharePaise,
        });
      }
    }

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "UTILITY_METER_BILLED",
      entityType: "UtilityMeterReading",
      entityId: reading!.id,
      afterSafe: {
        unitsConsumed,
        totalChargePaise,
        isMeterReset: input.isMeterReset ?? false,
        splitRecipients: allocations.length,
      },
    });

    return { reading: reading!, allocations };
  });
}

export async function getCommandCenterSnapshot(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId?: string
) {
  if (!ctx.organizationId) throw new AppError("Organization required", 400);
  const effectivePropertyId = ctx.propertyId ?? propertyId;

  const occupancy = await getPropertyOccupancySummary(
    dbClient,
    ctx.organizationId,
    effectivePropertyId
  );

  const now = new Date();
  const overdueInvoices = await dbClient
    .select()
    .from(invoices)
    .where(
      effectivePropertyId
        ? and(
            eq(invoices.organizationId, ctx.organizationId),
            eq(invoices.propertyId, effectivePropertyId),
            inArray(invoices.status, ["ISSUED", "PARTIAL"]),
            lt(invoices.dueDate, now)
          )
        : and(
            eq(invoices.organizationId, ctx.organizationId),
            inArray(invoices.status, ["ISSUED", "PARTIAL"]),
            lt(invoices.dueDate, now)
          )
    );

  const openTickets = await dbClient
    .select()
    .from(maintenanceTickets)
    .where(
      effectivePropertyId
        ? and(
            eq(maintenanceTickets.organizationId, ctx.organizationId),
            eq(maintenanceTickets.propertyId, effectivePropertyId),
            ne(maintenanceTickets.status, "CLOSED")
          )
        : and(
            eq(maintenanceTickets.organizationId, ctx.organizationId),
            ne(maintenanceTickets.status, "CLOSED")
          )
    );

  const activeHolds = await dbClient
    .select()
    .from(reservationHolds)
    .where(
      effectivePropertyId
        ? and(
            eq(reservationHolds.organizationId, ctx.organizationId),
            eq(reservationHolds.propertyId, effectivePropertyId),
            eq(reservationHolds.status, "ACTIVE")
          )
        : and(
            eq(reservationHolds.organizationId, ctx.organizationId),
            eq(reservationHolds.status, "ACTIVE")
          )
    );

  const pendingCheckouts = await dbClient
    .select()
    .from(checkoutNotices)
    .where(
      effectivePropertyId
        ? and(
            eq(checkoutNotices.organizationId, ctx.organizationId),
            eq(checkoutNotices.propertyId, effectivePropertyId),
            ne(checkoutNotices.status, "COMPLETED")
          )
        : and(
            eq(checkoutNotices.organizationId, ctx.organizationId),
            ne(checkoutNotices.status, "COMPLETED")
          )
    );

  const pendingProofs = await dbClient
    .select()
    .from(payments)
    .where(
      effectivePropertyId
        ? and(
            eq(payments.organizationId, ctx.organizationId),
            eq(payments.propertyId, effectivePropertyId),
            eq(payments.status, "PENDING_VERIFICATION")
          )
        : and(
            eq(payments.organizationId, ctx.organizationId),
            eq(payments.status, "PENDING_VERIFICATION")
          )
    );

  return {
    occupancy,
    overdueCount: overdueInvoices.length,
    overdueAmountPaise: overdueInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.totalPaise - inv.paidPaise),
      0
    ),
    openTicketsCount: openTickets.length,
    emergencyTicketsCount: openTickets.filter((t) => t.priority === "EMERGENCY")
      .length,
    activeHoldsCount: activeHolds.length,
    pendingCheckoutsCount: pendingCheckouts.length,
    disputedCheckoutsCount: pendingCheckouts.filter((c) => c.status === "DISPUTED")
      .length,
    pendingPaymentProofsCount: pendingProofs.length,
    lastRefreshedAt: now.toISOString(),
  };
}
