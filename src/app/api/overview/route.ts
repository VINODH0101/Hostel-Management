import { NextResponse } from "next/server";
import { and, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { beds, invoices, payments, residents, rooms } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { hasPermission } from "@/lib/rbac/policies";
import { getCommandCenterSnapshot } from "@/lib/services/operations";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId") ?? undefined;
    const query = url.searchParams.get("q")?.trim();

    if (query) {
      if (!ctx.organizationId) throw new AppError("Organization required", 400);
      const pattern = `%${query}%`;
      const results: {
        residents: Array<{ id: string; fullName: string; phone: string }>;
        beds: Array<{ id: string; bedCode: string; status: string; roomNumber: string }>;
        payments: Array<{ id: string; receiptNumber: string; amountPaise: number; status: string }>;
      } = { residents: [], beds: [], payments: [] };

      if (hasPermission(ctx.activeRole, "resident:read")) {
        results.residents = await db
          .select({ id: residents.id, fullName: residents.fullName, phone: residents.phone })
          .from(residents)
          .where(
            and(
              eq(residents.organizationId, ctx.organizationId),
              or(ilike(residents.fullName, pattern), ilike(residents.phone, pattern))
            )
          )
          .limit(8);
      }

      if (hasPermission(ctx.activeRole, "bed:read")) {
        results.beds = await db
          .select({
            id: beds.id,
            bedCode: beds.bedCode,
            status: beds.status,
            roomNumber: rooms.roomNumber,
          })
          .from(beds)
          .innerJoin(rooms, eq(beds.roomId, rooms.id))
          .where(
            and(
              eq(beds.organizationId, ctx.organizationId),
              or(ilike(beds.bedCode, pattern), ilike(rooms.roomNumber, pattern))
            )
          )
          .limit(8);
      }

      if (hasPermission(ctx.activeRole, "payment:read")) {
        results.payments = await db
          .select({
            id: payments.id,
            receiptNumber: payments.receiptNumber,
            amountPaise: payments.amountPaise,
            status: payments.status,
          })
          .from(payments)
          .where(
            and(
              eq(payments.organizationId, ctx.organizationId),
              or(
                ilike(payments.receiptNumber, pattern),
                ilike(payments.utrReference, pattern)
              )
            )
          )
          .limit(8);
      }

      return NextResponse.json({ results });
    }

    const snapshot = await getCommandCenterSnapshot(db, ctx, propertyId);
    const openInvoices = hasPermission(ctx.activeRole, "invoice:read")
      ? await db
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
            residentId: invoices.residentId,
            totalPaise: invoices.totalPaise,
            paidPaise: invoices.paidPaise,
            dueDate: invoices.dueDate,
            status: invoices.status,
          })
          .from(invoices)
          .where(eq(invoices.organizationId, ctx.organizationId!))
          .limit(20)
      : [];

    return NextResponse.json({ snapshot, openInvoices });
  } catch (error) {
    return handleApiError(error);
  }
}
