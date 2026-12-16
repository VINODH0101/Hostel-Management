import crypto from "crypto";
import { getEnv } from "@/lib/env";
import { AppError, ForbiddenError } from "@/lib/errors";

export type PaymentGatewayProvider = "sandbox" | "razorpay" | "upi_direct";

export interface PaymentGatewayCapabilities {
  provider: PaymentGatewayProvider;
  configuredMode: "auto" | PaymentGatewayProvider;
  modeLabel: string;
  upiIntentEnabled: boolean;
  simulationAllowed: boolean;
  razorpayConfigured: boolean;
  upiDirectConfigured: boolean;
  razorpayKeyId: string | null;
  merchantVpaMasked: string | null;
  merchantName: string | null;
}

export interface GatewayCheckoutSession {
  provider: PaymentGatewayProvider;
  modeLabel: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: "INR";
  simulationAllowed: boolean;
  razorpayKeyId: string | null;
  merchantVpa: string | null;
  merchantName: string | null;
  upiUri: string | null;
  receiptNumber: string;
}

export interface NormalizedGatewayWebhookEvent {
  event: "payment.captured" | "payment.failed" | "payment.reversed";
  gatewayOrderId?: string;
  gatewayPaymentId: string;
  gatewayFeePaise?: number;
}

function maskUpiVpa(vpa: string | undefined): string | null {
  if (!vpa) return null;
  const trimmed = vpa.trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) return "***";
  const handle = trimmed.slice(0, atIdx);
  const psp = trimmed.slice(atIdx);
  const visiblePrefix = handle.slice(0, Math.min(2, handle.length));
  return `${visiblePrefix}***${psp}`;
}

export function resolvePaymentGatewayCapabilities(): PaymentGatewayCapabilities {
  const env = getEnv();
  const razorpayKeyId = env.RAZORPAY_KEY_ID?.trim() || null;
  const razorpayKeySecret = env.RAZORPAY_KEY_SECRET?.trim() || null;
  const razorpayConfigured = Boolean(razorpayKeyId && razorpayKeySecret);
  const merchantVpa = env.MERCHANT_UPI_VPA?.trim() || null;
  const upiDirectConfigured = Boolean(merchantVpa);

  let provider: PaymentGatewayProvider;
  if (env.PAYMENT_GATEWAY_PROVIDER === "auto") {
    if (razorpayConfigured) {
      provider = "razorpay";
    } else if (upiDirectConfigured) {
      provider = "upi_direct";
    } else {
      provider = "sandbox";
    }
  } else {
    provider = env.PAYMENT_GATEWAY_PROVIDER;
  }

  const modeLabel =
    provider === "razorpay"
      ? "Razorpay Online Checkout"
      : provider === "upi_direct"
        ? "Direct UPI QR"
        : "UPI Test Mode";

  return {
    provider,
    configuredMode: env.PAYMENT_GATEWAY_PROVIDER,
    modeLabel,
    upiIntentEnabled: true,
    simulationAllowed: provider === "sandbox",
    razorpayConfigured,
    upiDirectConfigured,
    razorpayKeyId: provider === "razorpay" ? razorpayKeyId : null,
    merchantVpaMasked: maskUpiVpa(
      merchantVpa ?? (provider === "sandbox" ? "hostelops.demo@upi" : undefined)
    ),
    merchantName: env.MERCHANT_UPI_NAME?.trim() || null,
  };
}

export function buildUpiIntentUri(input: {
  vpa: string;
  payeeName: string;
  amountPaise: number;
  transactionRef: string;
  note?: string;
}): string {
  const pa = input.vpa.trim();
  if (!pa || !pa.includes("@")) {
    throw new AppError("A valid merchant UPI VPA is required", 400, "INVALID_UPI_VPA");
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new AppError("UPI amount must be positive integer paise", 400, "INVALID_AMOUNT");
  }

  const cleanPayeeName =
    input.payeeName.replace(/[^a-zA-Z0-9 ._-]/g, " ").trim().slice(0, 50) ||
    "HostelOps";
  const cleanRef =
    input.transactionRef.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 35) || "HOSTELOPS";
  const cleanNote = (input.note ?? `Hostel dues ${cleanRef}`)
    .replace(/[^a-zA-Z0-9 ._-]/g, " ")
    .trim()
    .slice(0, 80);

  const params = new URLSearchParams({
    pa,
    pn: cleanPayeeName,
    tr: cleanRef,
    tn: cleanNote,
    am: (input.amountPaise / 100).toFixed(2),
    cu: "INR",
  });

  // NPCI UPI deep-link apps (GPay/PhonePe/Paytm) expect percent-encoded spaces rather than '+'.
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}

export async function createProviderGatewayOrderId(input: {
  amountPaise: number;
  idempotencyKey: string;
  residentName: string;
  organizationName: string;
}): Promise<{ provider: PaymentGatewayProvider; gatewayOrderId: string }> {
  const env = getEnv();
  const caps = resolvePaymentGatewayCapabilities();

  if (caps.provider === "razorpay") {
    const keyId = env.RAZORPAY_KEY_ID?.trim();
    const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      throw new AppError(
        "Razorpay payment gateway credentials are not configured",
        503,
        "PAYMENT_GATEWAY_NOT_CONFIGURED"
      );
    }

    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40),
        notes: {
          residentName: input.residentName.slice(0, 120),
          organizationName: input.organizationName.slice(0, 120),
        },
      }),
    });

    if (!response.ok) {
      throw new AppError(
        "Unable to create Razorpay payment order right now",
        502,
        "PAYMENT_GATEWAY_UPSTREAM_ERROR"
      );
    }

    const body = (await response.json()) as { id?: string };
    if (!body.id) {
      throw new AppError(
        "Razorpay order response did not include an order reference",
        502,
        "PAYMENT_GATEWAY_UPSTREAM_ERROR"
      );
    }

    return {
      provider: "razorpay",
      gatewayOrderId: body.id,
    };
  }

  if (caps.provider === "upi_direct" && !env.MERCHANT_UPI_VPA?.trim()) {
    throw new AppError(
      "Direct UPI merchant VPA is not configured",
      503,
      "PAYMENT_GATEWAY_NOT_CONFIGURED"
    );
  }

  return {
    provider: caps.provider,
    gatewayOrderId: `ord_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`,
  };
}

export function buildGatewayCheckoutSession(input: {
  gatewayOrderId: string;
  receiptNumber: string;
  amountPaise: number;
  organizationName: string;
}): GatewayCheckoutSession {
  const env = getEnv();
  const caps = resolvePaymentGatewayCapabilities();

  const merchantName =
    caps.merchantName || input.organizationName.trim() || "HostelOps";

  if (caps.provider === "razorpay") {
    return {
      provider: "razorpay",
      modeLabel: caps.modeLabel,
      gatewayOrderId: input.gatewayOrderId,
      amountPaise: input.amountPaise,
      currency: "INR",
      simulationAllowed: false,
      razorpayKeyId: caps.razorpayKeyId,
      merchantVpa: null,
      merchantName,
      upiUri: null,
      receiptNumber: input.receiptNumber,
    };
  }

  const merchantVpa =
    caps.provider === "upi_direct"
      ? env.MERCHANT_UPI_VPA!.trim()
      : env.MERCHANT_UPI_VPA?.trim() || "hostelops.demo@upi";

  const upiUri = buildUpiIntentUri({
    vpa: merchantVpa,
    payeeName: merchantName,
    amountPaise: input.amountPaise,
    transactionRef: input.receiptNumber,
    note: `${merchantName} ${input.receiptNumber}`,
  });

  return {
    provider: caps.provider,
    modeLabel: caps.modeLabel,
    gatewayOrderId: input.gatewayOrderId,
    amountPaise: input.amountPaise,
    currency: "INR",
    simulationAllowed: caps.simulationAllowed,
    razorpayKeyId: null,
    merchantVpa,
    merchantName,
    upiUri,
    receiptNumber: input.receiptNumber,
  };
}

export function verifyRazorpaySignature(
  rawBody: string,
  signatureHex: string
): void {
  const secret = getEnv().RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new ForbiddenError("Razorpay webhook secret is not configured");
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(signatureHex.trim().toLowerCase(), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new ForbiddenError("Invalid Razorpay webhook signature");
  }
}

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        fee?: number;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
      };
    };
  };
}

export function normalizeRazorpayWebhook(
  rawBody: string
): NormalizedGatewayWebhookEvent | null {
  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    throw new AppError("Invalid webhook JSON payload", 400, "INVALID_WEBHOOK_PAYLOAD");
  }

  const eventName = parsed.event;
  const paymentEntity = parsed.payload?.payment?.entity;
  const refundEntity = parsed.payload?.refund?.entity;

  if (eventName === "payment.captured" && paymentEntity?.order_id && paymentEntity?.id) {
    return {
      event: "payment.captured",
      gatewayOrderId: paymentEntity.order_id,
      gatewayPaymentId: paymentEntity.id,
      gatewayFeePaise:
        typeof paymentEntity.fee === "number" && paymentEntity.fee >= 0
          ? Math.round(paymentEntity.fee)
          : 0,
    };
  }

  if (eventName === "payment.failed" && paymentEntity?.order_id) {
    return {
      event: "payment.failed",
      gatewayOrderId: paymentEntity.order_id,
      gatewayPaymentId: paymentEntity.id || `rzp_fail_${paymentEntity.order_id}`,
      gatewayFeePaise: 0,
    };
  }

  if (
    eventName === "refund.processed" &&
    (refundEntity?.payment_id || paymentEntity?.id)
  ) {
    return {
      event: "payment.reversed",
      gatewayOrderId: paymentEntity?.order_id,
      gatewayPaymentId: refundEntity?.payment_id || paymentEntity!.id!,
      gatewayFeePaise: 0,
    };
  }

  return null;
}
