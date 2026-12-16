import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, payments, properties, residents } from "@/db/schema";
import { verifyDocumentAccessToken } from "@/lib/auth/document-token";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { generateReceiptPdfBuffer } from "@/lib/services/exports";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const url = new URL(request.url);
    const accessToken = url.searchParams.get("token")?.trim();
    const isInlineView =
      url.searchParams.get("view") === "1" ||
      url.searchParams.get("disposition") === "inline";

    const tokenClaims = accessToken
      ? await verifyDocumentAccessToken(accessToken, "RECEIPT", id)
      : null;
    const ctx = tokenClaims ? null : await requireAuth();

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

    if (tokenClaims) {
      if (payment.organizationId !== tokenClaims.organizationId) {
        throw new ForbiddenError("Document link does not match this organization");
      }
    } else if (ctx!.activeRole === "RESIDENT") {
      if (resident?.userId !== ctx!.userId) {
        throw new ForbiddenError("Cannot download another resident's receipt");
      }
    } else {
      requirePermission(ctx!, "payment:read", {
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

    const disposition = isInlineView ? "inline" : "attachment";
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${payment.receiptNumber}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
