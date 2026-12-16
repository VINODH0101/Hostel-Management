import { NextResponse } from "next/server";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { beds, invoices, payments, residents, rooms } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { AppError, ForbiddenError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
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

      const canSearchResidents = hasPermission(ctx.activeRole, "resident:read");
      const canSearchBeds = hasPermission(ctx.activeRole, "bed:read");
      const canSearchPayments = hasPermission(ctx.activeRole, "payment:read");
      if (!canSearchResidents && !canSearchBeds && !canSearchPayments) {
        throw new ForbiddenError("Global search is restricted to operational staff roles");
      }

      const pattern = `%${query}%`;
      const results: {
        residents: Array<{ id: string; fullName: string; phone: string }>;
        beds: Array<{ id: string; bedCode: string; status: string; roomNumber: string }>;
        payments: Array<{ id: string; receiptNumber: string; amountPaise: number; status: string }>;
      } = { residents: [], beds: [], payments: [] };

      if (canSearchResidents) {
        results.residents = await db
          .select({ id: residents.id, fullName: residents.fullName, phone: residents.phone })
          .from(residents)
          .where(
            and(
              eq(residents.organizationId, ctx.organizationId),
              propertyId ? eq(residents.primaryPropertyId, propertyId) : undefined,
              or(ilike(residents.fullName, pattern), ilike(residents.phone, pattern))
            )
          )
          .limit(8);
      }

      if (canSearchBeds) {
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
              propertyId ? eq(beds.propertyId, propertyId) : undefined,
              or(ilike(beds.bedCode, pattern), ilike(rooms.roomNumber, pattern))
            )
          )
          .limit(8);
      }

      if (canSearchPayments) {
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
              propertyId ? eq(payments.propertyId, propertyId) : undefined,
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
    const { page, limit, offset } = parsePagination(url, 100, 100);
    const canReadInvoices = hasPermission(ctx.activeRole, "invoice:read");
    const openInvoicesWhere = and(
      eq(invoices.organizationId, ctx.organizationId!),
      propertyId ? eq(invoices.propertyId, propertyId) : undefined,
      inArray(invoices.status, ["ISSUED", "PARTIAL", "DRAFT"])
    );

    const [[openInvTotal], openInvoices] = canReadInvoices
      ? await Promise.all([
          db.select({ value: count() }).from(invoices).where(openInvoicesWhere),
          db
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
            .where(openInvoicesWhere)
            .orderBy(desc(invoices.dueDate))
            .limit(limit)
            .offset(offset),
        ])
      : [[{ value: 0 }], []];

    return NextResponse.json({
      snapshot,
      openInvoices,
      openInvoicesPagination: buildPaginationMeta(
        page,
        limit,
        Number(openInvTotal?.value ?? 0)
      ),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
