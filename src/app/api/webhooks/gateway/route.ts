import { NextResponse } from "next/server";
import { db } from "@/db";
import { ForbiddenError, handleApiError } from "@/lib/errors";
import {
  notifyPaymentReceiptWhatsApp,
  resolveAppBaseUrl,
} from "@/lib/notifications/whatsapp";
import {
  processRazorpayWebhook,
  processSignedGatewayWebhook,
} from "@/lib/services/finance";

export async function POST(request: Request) {
  try {
    const razorpaySignature = request.headers.get("x-razorpay-signature");
    const internalSignature = request.headers.get("x-gateway-signature");
    const baseUrl = resolveAppBaseUrl(request);

    if (razorpaySignature) {
      const rawBody = await request.text();
      const result = await processRazorpayWebhook(db, rawBody, razorpaySignature);
      if ("payment" in result && result.payment?.status === "SUCCEEDED") {
        await notifyPaymentReceiptWhatsApp(db, baseUrl, result.payment.id).catch(
          () => null
        );
      }
      return NextResponse.json(result);
    }

    if (internalSignature) {
      const rawBody = await request.text();
      const result = await processSignedGatewayWebhook(db, rawBody, internalSignature);
      if ("payment" in result && result.payment?.status === "SUCCEEDED") {
        await notifyPaymentReceiptWhatsApp(db, baseUrl, result.payment.id).catch(
          () => null
        );
      }
      return NextResponse.json(result);
    }

    throw new ForbiddenError(
      "Missing webhook signature header (x-razorpay-signature or x-gateway-signature)"
    );
  } catch (error) {
    return handleApiError(error);
  }
}
