import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  beds,
  invoiceLineItems,
  invoices,
  organizations,
  properties,
  residents,
  stays,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { generateInvoicePdfBuffer } from "@/lib/services/exports";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, id))
      .limit(1);
    if (!inv) throw new NotFoundError("Invoice not found");

    const [resident] = await db
      .select()
      .from(residents)
      .where(eq(residents.id, inv.residentId))
      .limit(1);

    if (ctx.activeRole === "RESIDENT") {
      if (resident?.userId !== ctx.userId) {
        throw new ForbiddenError("Cannot download another resident's invoice");
      }
    } else {
      requirePermission(ctx, "invoice:read", {
        organizationId: inv.organizationId,
        propertyId: inv.propertyId,
      });
    }

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, inv.organizationId))
      .limit(1);
    const [prop] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, inv.propertyId))
      .limit(1);
    const [stay] = await db
      .select()
      .from(stays)
      .where(eq(stays.id, inv.stayId))
      .limit(1);
    const [bed] = stay
      ? await db.select().from(beds).where(eq(beds.id, stay.bedId)).limit(1)
      : [undefined];
    const lines = await db
      .select()
      .from(invoiceLineItems)
      .where(eq(invoiceLineItems.invoiceId, inv.id));

    const pdf = await generateInvoicePdfBuffer({
      orgName: org?.name ?? "HostelOps",
      propertyName: prop?.name ?? "Property",
      invoiceNumber: inv.invoiceNumber,
      cycleKey: inv.cycleKey,
      residentName: resident?.fullName ?? "Resident",
      bedCode: bed?.bedCode ?? "N/A",
      issuedAt: inv.issuedAt,
      dueDate: inv.dueDate,
      status: inv.status,
      totalPaise: inv.totalPaise,
      paidPaise: inv.paidPaise,
      lines,
    });

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${inv.invoiceNumber}.pdf"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
