import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { payments, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import {
  notifyPaymentReceiptWhatsApp,
  resolveAppBaseUrl,
} from "@/lib/notifications/whatsapp";
import { resolvePaymentGatewayCapabilities } from "@/lib/payments/gateway";
import {
  processSignedGatewayWebhook,
  signGatewayWebhookPayload,
} from "@/lib/services/finance";

const sandboxSchema = z.object({
  event: z.enum(["payment.captured", "payment.failed", "payment.reversed"]),
  gatewayOrderId: z.string().min(3),
  gatewayPaymentId: z.string().min(3),
});

/**
 * Sandbox trigger endpoint: active only when gateway resolves to sandbox mode.
 * Signs the payload with server GATEWAY_WEBHOOK_SECRET and dispatches through
 * the exact HMAC-verified webhook handler after verifying order ownership.
 */
export async function POST(request: Request) {
  try {
    const caps = resolvePaymentGatewayCapabilities();
    if (!caps.simulationAllowed) {
      throw new ForbiddenError(
        "Simulated payment confirmation is disabled while live payment gateway mode is active"
      );
    }

    const ctx = await requireAuth();
    const body = sandboxSchema.parse(await request.json());

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.gatewayOrderId, body.gatewayOrderId))
      .limit(1);
    if (!payment) {
      throw new NotFoundError("Payment order not found");
    }

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.id, payment.residentId))
        .limit(1);
      if (!resident || resident.userId !== ctx.userId) {
        throw new ForbiddenError("You can only confirm your own payment orders");
      }
    } else {
      requirePermission(ctx, "payment:record", {
        organizationId: payment.organizationId,
        propertyId: payment.propertyId,
      });
    }

    const rawBody = JSON.stringify(body);
    const sig = signGatewayWebhookPayload(rawBody);
    const result = await processSignedGatewayWebhook(db, rawBody, sig);
    const whatsappReceipt =
      "payment" in result && result.payment?.status === "SUCCEEDED"
        ? await notifyPaymentReceiptWhatsApp(
            db,
            resolveAppBaseUrl(request),
            result.payment.id
          ).catch(() => null)
        : null;

    return NextResponse.json({ ...result, whatsappReceipt });
  } catch (error) {
    return handleApiError(error);
  }
}
