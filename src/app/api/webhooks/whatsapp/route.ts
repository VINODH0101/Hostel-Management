import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { getEnv } from "@/lib/env";
import {
  processMetaWhatsAppWebhookEvent,
  type MetaWebhookPayload,
} from "@/lib/notifications/whatsapp";

function verifyMetaHubSignature(rawBody: string, headerValue: string | null): boolean {
  const secret = getEnv().WHATSAPP_APP_SECRET?.trim();
  if (!secret) return true;
  if (!headerValue || !headerValue.startsWith("sha256=")) return false;

  const provided = headerValue.slice("sha256=".length).trim().toLowerCase();
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")
    .toLowerCase();

  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  return (
    providedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(providedBuf, expectedBuf)
  );
}

/**
 * Meta WhatsApp Cloud API Webhook verification handshake (GET).
 * Set WHATSAPP_WEBHOOK_VERIFY_TOKEN in your environment and point Meta's
 * Developer Dashboard Webhook callback URL to `/api/webhooks/whatsapp`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expectedToken = getEnv().WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  if (
    mode === "subscribe" &&
    expectedToken &&
    token === expectedToken &&
    challenge
  ) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/**
 * Meta WhatsApp Cloud API real-time delivery status & incoming message listener (POST).
 * - Syncs delivery status (`sent` / `delivered` / `read` / `failed`) into `notification_outbox`
 * - Processes resident `STOP` / `UNSUBSCRIBE` / `START` opt-out keywords automatically
 */
export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-hub-signature-256");
    if (!verifyMetaHubSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 403 });
    }

    const payload = JSON.parse(rawBody) as MetaWebhookPayload | null;
    if (!payload || !Array.isArray(payload.entry)) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const stats = await processMetaWhatsAppWebhookEvent(db, payload);
    return NextResponse.json({ ok: true, ...stats });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
