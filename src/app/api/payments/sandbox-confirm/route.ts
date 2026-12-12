import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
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
 * Sandbox trigger endpoint: signs the payload with server GATEWAY_WEBHOOK_SECRET
 * and dispatches through the exact HMAC-verified webhook handler for live demos.
 */
export async function POST(request: Request) {
  try {
    await requireAuth();
    const body = sandboxSchema.parse(await request.json());
    const rawBody = JSON.stringify(body);
    const sig = signGatewayWebhookPayload(rawBody);
    const result = await processSignedGatewayWebhook(db, rawBody, sig);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
