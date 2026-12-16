import { and, eq, gte, isNull, lt, lte, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  beds,
  housekeepingTasks,
  invoices,
  ledgerEntries,
  properties,
  reservationHolds,
  residents,
  rooms,
  roomTypes,
  stays,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import {
  DEFAULT_TIMEZONE,
  getMonthCycleKey,
  getZonedMonthBounds,
  inclusiveDayCount,
} from "@/lib/date";
import { AppError, ConflictError, NotFoundError } from "@/lib/errors";
import { prorateAmountPaise } from "@/lib/money";
import { assertBedQuotaAvailable } from "./organization";

export async function createRoomWithBeds(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    buildingId: string;
    floorId: string;
    roomNumber: string;
    roomTypeName: string;
    capacity: number;
    monthlyRentPaise: number;
    depositPaise: number;
    isAccessible?: boolean;
    genderPolicy?: string;
    bedCodes?: string[];
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);

  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "bed:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  await assertBedQuotaAvailable(dbClient, property.organizationId, input.capacity);

  return dbClient.transaction(async (tx) => {
    let [roomType] = await tx
      .select()
      .from(roomTypes)
      .where(
        and(
          eq(roomTypes.propertyId, property.id),
          eq(roomTypes.name, input.roomTypeName)
        )
      )
      .limit(1);

    if (!roomType) {
      [roomType] = await tx
        .insert(roomTypes)
        .values({
          organizationId: property.organizationId,
          propertyId: property.id,
          name: input.roomTypeName,
          capacity: input.capacity,
          defaultMonthlyRentPaise: input.monthlyRentPaise,
          defaultDepositPaise: input.depositPaise,
        })
        .returning();
    }

    const [room] = await tx
      .insert(rooms)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        buildingId: input.buildingId,
        floorId: input.floorId,
        roomTypeId: roomType!.id,
        roomNumber: input.roomNumber,
        isAccessible: input.isAccessible ?? false,
        genderPolicy: input.genderPolicy ?? "ANY",
      })
      .returning();

    const codes =
      input.bedCodes && input.bedCodes.length === input.capacity
        ? input.bedCodes
        : Array.from({ length: input.capacity }, (_, i) => {
            const suffix = String.fromCharCode(65 + i);
            return `${input.roomNumber}-${suffix}`;
          });

    const createdBeds = await tx
      .insert(beds)
      .values(
        codes.map((bedCode) => ({
          organizationId: property.organizationId,
          propertyId: property.id,
          roomId: room!.id,
          bedCode,
          status: "VACANT" as const,
          monthlyRentPaise: input.monthlyRentPaise,
          depositPaise: input.depositPaise,
        }))
      )
      .returning();

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "ROOM_AND_BEDS_CREATED",
      entityType: "Room",
      entityId: room!.id,
      afterSafe: {
        roomNumber: room!.roomNumber,
        bedsCreated: createdBeds.map((b) => b.bedCode),
      },
    });

    return { room: room!, beds: createdBeds };
  });
}

export async function getPropertyOccupancySummary(
  dbClient: AppDatabase,
  organizationId: string,
  propertyId?: string
) {
  const allBeds = await dbClient
    .select()
    .from(beds)
    .where(
      propertyId
        ? and(
            eq(beds.organizationId, organizationId),
            eq(beds.propertyId, propertyId),
            isNull(beds.archivedAt)
          )
        : and(eq(beds.organizationId, organizationId), isNull(beds.archivedAt))
    );

  const activeBeds = allBeds.filter((b) => b.status !== "ARCHIVED");
  const vacantCount = activeBeds.filter((b) => b.status === "VACANT").length;
  const reservedCount = activeBeds.filter((b) => b.status === "RESERVED").length;
  const occupiedCount = activeBeds.filter((b) => b.status === "OCCUPIED").length;
  const cleaningCount = activeBeds.filter((b) => b.status === "CLEANING").length;
  const maintenanceCount = activeBeds.filter(
    (b) => b.status === "MAINTENANCE"
  ).length;

  const physicalCapacity = activeBeds.length;
  // Sellable capacity strictly excludes beds blocked in CLEANING or MAINTENANCE
  const sellableCapacity = vacantCount + reservedCount + occupiedCount;
  const occupancyRatePct =
    sellableCapacity > 0
      ? Math.round((occupiedCount / sellableCapacity) * 1000) / 10
      : 0;

  return {
    physicalCapacity,
    sellableCapacity,
    vacantCount,
    reservedCount,
    occupiedCount,
    cleaningCount,
    maintenanceCount,
    occupancyRatePct,
  };
}

export async function expireStaleHolds(
  dbClient: AppDatabase,
  propertyId?: string
): Promise<number> {
  const now = new Date();
  const expiredHolds = await dbClient
    .select()
    .from(reservationHolds)
    .where(
      propertyId
        ? and(
            eq(reservationHolds.propertyId, propertyId),
            eq(reservationHolds.status, "ACTIVE"),
            lt(reservationHolds.expiresAt, now)
          )
        : and(
            eq(reservationHolds.status, "ACTIVE"),
            lt(reservationHolds.expiresAt, now)
          )
    );

  if (expiredHolds.length === 0) return 0;

  for (const hold of expiredHolds) {
    await dbClient.transaction(async (tx) => {
      const [updatedHold] = await tx
        .update(reservationHolds)
        .set({ status: "EXPIRED" })
        .where(
          and(
            eq(reservationHolds.id, hold.id),
            eq(reservationHolds.status, "ACTIVE")
          )
        )
        .returning();

      if (updatedHold) {
        await tx
          .update(beds)
          .set({ status: "VACANT" })
          .where(and(eq(beds.id, hold.bedId), eq(beds.status, "RESERVED")));
      }
    });
  }

  return expiredHolds.length;
}

export async function reserveBed(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    bedId: string;
    residentId: string;
    expiresInHours?: number;
    monthlyRentPaise?: number;
    depositPaise?: number;
    notes?: string;
  }
) {
  const [bed] = await dbClient
    .select()
    .from(beds)
    .where(eq(beds.id, input.bedId))
    .limit(1);
  if (!bed) throw new NotFoundError("Bed not found");

  requirePermission(ctx, "bed:allocate", {
    organizationId: bed.organizationId,
    propertyId: bed.propertyId,
  });

  await expireStaleHolds(dbClient, bed.propertyId);

  return dbClient.transaction(async (tx) => {
    const [resident] = await tx
      .select()
      .from(residents)
      .where(
        and(
          eq(residents.id, input.residentId),
          eq(residents.organizationId, bed.organizationId)
        )
      )
      .limit(1);

    if (!resident) throw new NotFoundError("Resident not found in organization");

    const [existingActiveStay] = await tx
      .select()
      .from(stays)
      .where(and(eq(stays.residentId, resident.id), eq(stays.status, "ACTIVE")))
      .limit(1);
    if (existingActiveStay) {
      throw new ConflictError(
        "Resident already has an active stay. Use bed transfer instead."
      );
    }

    // Atomic compare-and-set on VACANT bed prevents race conditions
    const [claimedBed] = await tx
      .update(beds)
      .set({ status: "RESERVED" })
      .where(and(eq(beds.id, bed.id), eq(beds.status, "VACANT")))
      .returning();

    if (!claimedBed) {
      throw new ConflictError(
        `Bed ${bed.bedCode} is not available for reservation (current status may have changed concurrently)`
      );
    }

    const expiresAt = new Date(
      Date.now() + (input.expiresInHours ?? 48) * 3600 * 1000
    );

    const [hold] = await tx
      .insert(reservationHolds)
      .values({
        organizationId: bed.organizationId,
        propertyId: bed.propertyId,
        bedId: bed.id,
        residentId: resident.id,
        status: "ACTIVE",
        monthlyRentPaise: input.monthlyRentPaise ?? bed.monthlyRentPaise,
        depositPaise: input.depositPaise ?? bed.depositPaise,
        expiresAt,
        notes: input.notes ?? null,
        createdByUserId: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId: bed.organizationId,
      propertyId: bed.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "BED_RESERVED",
      entityType: "ReservationHold",
      entityId: hold!.id,
      afterSafe: {
        bedCode: bed.bedCode,
        residentId: resident.id,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return hold!;
  });
}

export async function cancelReservationHold(
  dbClient: AppDatabase,
  ctx: AuthContext,
  holdId: string,
  reason: string
) {
  const [hold] = await dbClient
    .select()
    .from(reservationHolds)
    .where(eq(reservationHolds.id, holdId))
    .limit(1);
  if (!hold) throw new NotFoundError("Reservation hold not found");

  requirePermission(ctx, "bed:allocate", {
    organizationId: hold.organizationId,
    propertyId: hold.propertyId,
  });

  if (hold.status !== "ACTIVE") {
    throw new ConflictError(`Hold is already ${hold.status}`);
  }

  return dbClient.transaction(async (tx) => {
    const [updatedHold] = await tx
      .update(reservationHolds)
      .set({ status: "CANCELLED" })
      .where(
        and(eq(reservationHolds.id, hold.id), eq(reservationHolds.status, "ACTIVE"))
      )
      .returning();

    if (!updatedHold) {
      throw new ConflictError("Hold state changed concurrently");
    }

    await tx
      .update(beds)
      .set({ status: "VACANT" })
      .where(and(eq(beds.id, hold.bedId), eq(beds.status, "RESERVED")));

    await writeAuditLog(tx, {
      organizationId: hold.organizationId,
      propertyId: hold.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "HOLD_CANCELLED",
      entityType: "ReservationHold",
      entityId: hold.id,
      reason,
    });

    return updatedHold;
  });
}

export async function checkInResident(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    bedId: string;
    residentId: string;
    holdId?: string;
    checkInDate?: Date;
    billingStartDate?: Date;
    keysIssued: boolean;
    rulesAccepted: boolean;
    monthlyRentPaise?: number;
    depositPaise?: number;
    backdateAuthorizationReason?: string;
  }
) {
  if (!input.rulesAccepted) {
    throw new AppError(
      "Hostel rules acknowledgement is required before check-in",
      422
    );
  }

  const [bed] = await dbClient
    .select()
    .from(beds)
    .where(eq(beds.id, input.bedId))
    .limit(1);
  if (!bed) throw new NotFoundError("Bed not found");

  requirePermission(ctx, "bed:allocate", {
    organizationId: bed.organizationId,
    propertyId: bed.propertyId,
  });

  const now = new Date();
  const checkInDate = input.checkInDate ?? now;
  const billingStartDate = input.billingStartDate ?? checkInDate;

  // Prevent unauthorized backdating > 24 hours unless owner/admin explicitly provides reason
  if (now.getTime() - checkInDate.getTime() > 24 * 3600 * 1000) {
    const canBackdate =
      ctx.activeRole === "HOSTEL_OWNER" ||
      ctx.activeRole === "HOSTEL_ADMIN" ||
      ctx.activeRole === "INSTITUTION_ADMIN";
    if (!canBackdate || !input.backdateAuthorizationReason) {
      throw new AppError(
        "Backdated check-in requires Owner/Admin role and an authorization reason",
        403
      );
    }
  }

  await expireStaleHolds(dbClient, bed.propertyId);

  return dbClient.transaction(async (tx) => {
    const [resident] = await tx
      .select()
      .from(residents)
      .where(
        and(
          eq(residents.id, input.residentId),
          eq(residents.organizationId, bed.organizationId)
        )
      )
      .limit(1);
    if (!resident) throw new NotFoundError("Resident not found");

    if (input.holdId) {
      const [hold] = await tx
        .select()
        .from(reservationHolds)
        .where(
          and(
            eq(reservationHolds.id, input.holdId),
            eq(reservationHolds.bedId, bed.id),
            eq(reservationHolds.residentId, resident.id),
            eq(reservationHolds.status, "ACTIVE")
          )
        )
        .limit(1);

      if (!hold) {
        throw new ConflictError("Valid active reservation hold not found for this bed and resident");
      }

      const [claimed] = await tx
        .update(beds)
        .set({ status: "OCCUPIED" })
        .where(and(eq(beds.id, bed.id), eq(beds.status, "RESERVED")))
        .returning();

      if (!claimed) {
        throw new ConflictError("Reserved bed is no longer in RESERVED state");
      }

      await tx
        .update(reservationHolds)
        .set({ status: "CONVERTED" })
        .where(eq(reservationHolds.id, hold.id));
    } else {
      const [claimed] = await tx
        .update(beds)
        .set({ status: "OCCUPIED" })
        .where(and(eq(beds.id, bed.id), eq(beds.status, "VACANT")))
        .returning();

      if (!claimed) {
        throw new ConflictError(
          `Bed ${bed.bedCode} cannot be checked in (must be VACANT, or supply matching holdId)`
        );
      }
    }

    const [stay] = await tx
      .insert(stays)
      .values({
        organizationId: bed.organizationId,
        propertyId: bed.propertyId,
        residentId: resident.id,
        bedId: bed.id,
        status: "ACTIVE",
        checkInDate,
        billingStartDate,
        monthlyRentPaise: input.monthlyRentPaise ?? bed.monthlyRentPaise,
        depositPaise: input.depositPaise ?? bed.depositPaise,
        keysIssued: input.keysIssued,
        rulesAcceptedAt: now,
        createdByUserId: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId: bed.organizationId,
      propertyId: bed.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "RESIDENT_CHECKED_IN",
      entityType: "Stay",
      entityId: stay!.id,
      reason: input.backdateAuthorizationReason ?? null,
      afterSafe: {
        bedCode: bed.bedCode,
        residentId: resident.id,
        monthlyRentPaise: stay!.monthlyRentPaise,
        depositPaise: stay!.depositPaise,
      },
    });

    return stay!;
  });
}

export async function transferResidentBed(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    stayId: string;
    targetBedId: string;
    effectiveDate: Date;
    reason: string;
    newMonthlyRentPaise?: number;
  }
) {
  const [oldStay] = await dbClient
    .select()
    .from(stays)
    .where(eq(stays.id, input.stayId))
    .limit(1);
  if (!oldStay) throw new NotFoundError("Active stay not found");

  requirePermission(ctx, "bed:transfer", {
    organizationId: oldStay.organizationId,
    propertyId: oldStay.propertyId,
  });

  if (oldStay.status !== "ACTIVE") {
    throw new ConflictError("Only ACTIVE stays can be transferred");
  }

  if (oldStay.bedId === input.targetBedId) {
    throw new AppError("Target bed must be different from current bed", 400);
  }

  return dbClient.transaction(async (tx) => {
    const [targetBed] = await tx
      .select()
      .from(beds)
      .where(
        and(
          eq(beds.id, input.targetBedId),
          eq(beds.organizationId, oldStay.organizationId)
        )
      )
      .limit(1);

    if (!targetBed) throw new NotFoundError("Target bed not found");
    if (targetBed.status !== "VACANT") {
      throw new ConflictError(
        `Target bed ${targetBed.bedCode} is ${targetBed.status}; only VACANT beds can accept transfers`
      );
    }

    // 1. Atomically lock and claim target bed
    const [claimedTarget] = await tx
      .update(beds)
      .set({ status: "OCCUPIED" })
      .where(and(eq(beds.id, targetBed.id), eq(beds.status, "VACANT")))
      .returning();
    if (!claimedTarget) {
      throw new ConflictError("Target bed was claimed concurrently; transfer aborted");
    }

    // 2. Close old stay inside same transaction
    const [closedOldStay] = await tx
      .update(stays)
      .set({
        status: "TRANSFERRED",
        actualExitDate: input.effectiveDate,
      })
      .where(and(eq(stays.id, oldStay.id), eq(stays.status, "ACTIVE")))
      .returning();

    if (!closedOldStay) {
      throw new ConflictError("Original stay changed concurrently; transfer aborted");
    }

    // 3. Move old bed into CLEANING so it cannot be immediately sold before turnover
    await tx
      .update(beds)
      .set({ status: "CLEANING" })
      .where(eq(beds.id, oldStay.bedId));

    const [oldBed] = await tx
      .select()
      .from(beds)
      .where(eq(beds.id, oldStay.bedId))
      .limit(1);

    if (oldBed) {
      await tx.insert(housekeepingTasks).values({
        organizationId: oldStay.organizationId,
        propertyId: oldStay.propertyId,
        roomId: oldBed.roomId,
        bedId: oldBed.id,
        taskType: "TURNOVER",
        status: "OPEN",
        checklist: [
          { item: "Strip and sanitize bedding", done: false },
          { item: "Inspect mattress & locker", done: false },
          { item: "Clean room floor & bath", done: false },
        ],
      });
    }

    // 4. Open new stay preserving deposit & provenance
    const nextRentPaise = input.newMonthlyRentPaise ?? targetBed.monthlyRentPaise;
    const [newStay] = await tx
      .insert(stays)
      .values({
        organizationId: oldStay.organizationId,
        propertyId: targetBed.propertyId,
        residentId: oldStay.residentId,
        bedId: targetBed.id,
        status: "ACTIVE",
        checkInDate: input.effectiveDate,
        billingStartDate: input.effectiveDate,
        monthlyRentPaise: nextRentPaise,
        depositPaise: oldStay.depositPaise,
        keysIssued: true,
        rulesAcceptedAt: oldStay.rulesAcceptedAt,
        transferFromStayId: oldStay.id,
        transferReason: input.reason,
        createdByUserId: ctx.userId,
      })
      .returning();

    // 5. Compute mid-month rent differential proration if rent changed
    const [prop] = await tx
      .select({ timezone: properties.timezone })
      .from(properties)
      .where(eq(properties.id, oldStay.propertyId))
      .limit(1);
    const timezone = prop?.timezone ?? DEFAULT_TIMEZONE;

    const rentDeltaPaise = nextRentPaise - oldStay.monthlyRentPaise;
    let prorationAdjustmentPaise = 0;
    if (rentDeltaPaise !== 0) {
      const cycleKey = getMonthCycleKey(input.effectiveDate, timezone);
      const [yrStr, moStr] = cycleKey.split("-");
      const { periodEnd: monthEnd, daysInMonth: totalDays } = getZonedMonthBounds(
        Number(yrStr),
        Number(moStr),
        timezone
      );
      const remainingDays = inclusiveDayCount(input.effectiveDate, monthEnd, timezone);
      if (remainingDays > 0 && remainingDays < totalDays) {
        const diffAbs = Math.abs(rentDeltaPaise);
        const proratedAbs = prorateAmountPaise(diffAbs, remainingDays, totalDays);
        prorationAdjustmentPaise = rentDeltaPaise > 0 ? proratedAbs : -proratedAbs;

        // Only post differential ledger adjustment if an issued invoice already
        // covers the transfer date; otherwise the upcoming billing cycle bills
        // each stay strictly for its exact non-overlapping days.
        const existingPeriodInvoices = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(
            and(
              eq(invoices.residentId, oldStay.residentId),
              ne(invoices.status, "VOID"),
              lte(invoices.periodStart, input.effectiveDate),
              gte(invoices.periodEnd, input.effectiveDate)
            )
          )
          .limit(1);

        if (prorationAdjustmentPaise !== 0 && existingPeriodInvoices.length > 0) {
          await tx.insert(ledgerEntries).values({
            organizationId: oldStay.organizationId,
            propertyId: targetBed.propertyId,
            residentId: oldStay.residentId,
            stayId: newStay!.id,
            accountType: "RECEIVABLE",
            direction: prorationAdjustmentPaise > 0 ? "DEBIT" : "CREDIT",
            amountPaise: Math.abs(prorationAdjustmentPaise),
            referenceType: "ADJUSTMENT",
            referenceId: newStay!.id,
            description: `Mid-month transfer proration (${remainingDays}/${totalDays} days) to bed ${targetBed.bedCode}`,
            provenance: `Transfer from stay ${oldStay.id}`,
            createdByUserId: ctx.userId,
          });
        }
      }
    }

    await writeAuditLog(tx, {
      organizationId: oldStay.organizationId,
      propertyId: targetBed.propertyId,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "RESIDENT_BED_TRANSFERRED",
      entityType: "Stay",
      entityId: newStay!.id,
      reason: input.reason,
      beforeSafe: {
        oldStayId: oldStay.id,
        oldBedId: oldStay.bedId,
        oldRentPaise: oldStay.monthlyRentPaise,
      },
      afterSafe: {
        newStayId: newStay!.id,
        newBedId: targetBed.id,
        newRentPaise: nextRentPaise,
        prorationAdjustmentPaise,
      },
    });

    return {
      closedOldStay,
      newStay: newStay!,
      prorationAdjustmentPaise,
    };
  });
}

export async function updateBedStatus(
  dbClient: AppDatabase,
  ctx: AuthContext,
  bedId: string,
  nextStatus: "VACANT" | "CLEANING" | "MAINTENANCE",
  reason: string
) {
  const [bed] = await dbClient
    .select()
    .from(beds)
    .where(eq(beds.id, bedId))
    .limit(1);
  if (!bed) throw new NotFoundError("Bed not found");

  requirePermission(ctx, "bed:manage", {
    organizationId: bed.organizationId,
    propertyId: bed.propertyId,
  });

  if (bed.status === "OCCUPIED" || bed.status === "RESERVED") {
    throw new ConflictError(
      `Cannot directly change bed ${bed.bedCode} while status is ${bed.status}`
    );
  }

  const [updated] = await dbClient
    .update(beds)
    .set({ status: nextStatus, notes: reason })
    .where(eq(beds.id, bedId))
    .returning();

  await writeAuditLog(dbClient, {
    organizationId: bed.organizationId,
    propertyId: bed.propertyId,
    actorUserId: ctx.userId,
    actorRole: ctx.activeRole,
    action: "BED_STATUS_UPDATED",
    entityType: "Bed",
    entityId: bed.id,
    reason,
    beforeSafe: { status: bed.status },
    afterSafe: { status: nextStatus },
  });

  return updated!;
}
