import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, payments, properties, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { generateReceiptPdfBuffer } from "@/lib/services/exports";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, id))
      .limit(1);
    if (!payment) throw new NotFoundError("Payment not found");

    const [resident] = await db
      .select()
      .from(residents)
      .where(eq(residents.id, payment.residentId))
      .limit(1);

    if (ctx.activeRole === "RESIDENT") {
      if (resident?.userId !== ctx.userId) {
        throw new ForbiddenError("Cannot download another resident's receipt");
      }
    } else {
      requirePermission(ctx, "payment:read", {
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
      });
    }

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, payment.organizationId))
      .limit(1);
    const [prop] = await db
      .select()
      .from(properties)
      .where(eq(properties.id, payment.propertyId))
      .limit(1);

    const pdf = await generateReceiptPdfBuffer({
      orgName: org?.name ?? "HostelOps",
      propertyName: prop?.name ?? "Property",
      receiptNumber: payment.receiptNumber,
      residentName: resident?.fullName ?? "Resident",
      method: payment.method,
      category: payment.category,
      status: payment.status,
      amountPaise: payment.amountPaise,
      reference:
        payment.gatewayPaymentId ?? payment.utrReference ?? payment.idempotencyKey,
      paidAt: payment.paidAt ?? payment.createdAt,
    });

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${payment.receiptNumber}.pdf"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
