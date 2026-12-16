import { NextResponse } from "next/server";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  announcements,
  beds,
  checkoutNotices,
  depositDeductions,
  invoices,
  leavePasses,
  maintenanceTickets,
  payments,
  properties,
  residentDocuments,
  residents,
  rooms,
  stays,
} from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError, NotFoundError } from "@/lib/errors";
import { resolvePaymentGatewayCapabilities } from "@/lib/payments/gateway";
import { getResidentLedgerSummary } from "@/lib/services/finance";

export async function GET() {
  try {
    const ctx = await requireAuth();
    const [resident] = await db
      .select()
      .from(residents)
      .where(eq(residents.userId, ctx.userId))
      .limit(1);

    if (!resident) {
      throw new NotFoundError("No resident profile linked to your account");
    }

    const [property] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, resident.primaryPropertyId))
      .limit(1);

    const residentStays = await db
      .select({
        stayId: stays.id,
        status: stays.status,
        checkInDate: stays.checkInDate,
        actualExitDate: stays.actualExitDate,
        monthlyRentPaise: stays.monthlyRentPaise,
        depositPaise: stays.depositPaise,
        bedCode: beds.bedCode,
        roomNumber: rooms.roomNumber,
      })
      .from(stays)
      .innerJoin(beds, eq(stays.bedId, beds.id))
      .innerJoin(rooms, eq(beds.roomId, rooms.id))
      .where(eq(stays.residentId, resident.id))
      .orderBy(desc(stays.createdAt));

    const [
      ledger,
      invList,
      payList,
      docs,
      tickets,
      passes,
      checkouts,
      notices,
    ] = await Promise.all([
      getResidentLedgerSummary(db, resident.organizationId, resident.id),
      db
        .select()
        .from(invoices)
        .where(eq(invoices.residentId, resident.id))
        .orderBy(desc(invoices.issuedAt)),
      db
        .select()
        .from(payments)
        .where(eq(payments.residentId, resident.id))
        .orderBy(desc(payments.createdAt)),
      db
        .select()
        .from(residentDocuments)
        .where(eq(residentDocuments.residentId, resident.id)),
      db
        .select()
        .from(maintenanceTickets)
        .where(eq(maintenanceTickets.residentId, resident.id))
        .orderBy(desc(maintenanceTickets.createdAt)),
      db
        .select()
        .from(leavePasses)
        .where(eq(leavePasses.residentId, resident.id))
        .orderBy(desc(leavePasses.createdAt)),
      db
        .select()
        .from(checkoutNotices)
        .where(eq(checkoutNotices.residentId, resident.id))
        .orderBy(desc(checkoutNotices.createdAt)),
      db
        .select()
        .from(announcements)
        .where(eq(announcements.organizationId, resident.organizationId))
        .orderBy(desc(announcements.publishedAt))
        .limit(10),
    ]);

    const checkoutIds = checkouts.map((c) => c.id);
    const deductions =
      checkoutIds.length > 0
        ? await db
            .select()
            .from(depositDeductions)
            .where(inArray(depositDeductions.checkoutNoticeId, checkoutIds))
        : [];

    const safeResident = { ...resident } as Record<string, unknown>;
    delete safeResident.onboardingToken;

    return NextResponse.json({
      resident: safeResident,
      property,
      stays: residentStays,
      ledger,
      invoices: invList,
      payments: payList,
      documents: docs,
      tickets,
      leavePasses: passes,
      checkouts,
      deductions,
      announcements: notices,
      gatewayCapabilities: resolvePaymentGatewayCapabilities(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
