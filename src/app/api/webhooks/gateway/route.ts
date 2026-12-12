import { NextResponse } from "next/server";
import { db } from "@/db";
import { ForbiddenError, handleApiError } from "@/lib/errors";
import { processSignedGatewayWebhook } from "@/lib/services/finance";

export async function POST(request: Request) {
  try {
    const signature = request.headers.get("x-gateway-signature");
    if (!signature) {
      throw new ForbiddenError("Missing x-gateway-signature header");
    }
    const rawBody = await request.text();
    const result = await processSignedGatewayWebhook(db, rawBody, signature);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
