import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { buildings, floors, invoices } from "@/db/schema";
import { AppError, ForbiddenError } from "@/lib/errors";
import {
  buildUpiIntentUri,
  resolvePaymentGatewayCapabilities,
} from "@/lib/payments/gateway";
import { checkInResident, createRoomWithBeds } from "@/lib/services/beds";
import {
  createOnlineGatewayCheckout,
  generateBillingCycleForProperty,
  processRazorpayWebhook,
} from "@/lib/services/finance";
import { registerOrganizationWithOwner } from "@/lib/services/organization";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

const SAVED_ENV_KEYS = [
  "PAYMENT_GATEWAY_PROVIDER",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "MERCHANT_UPI_VPA",
  "MERCHANT_UPI_NAME",
] as const;

describe("UPI Direct & Razorpay Gateway Adapter", () => {
  let db: AppDatabase;
  let cleanup: () => Promise<void>;
  let savedEnv: Record<string, string | undefined>;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    savedEnv = {};
    for (const key of SAVED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    const setup = await createMigratedTestDb();
    db = setup.db;
    cleanup = setup.cleanup;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    for (const key of SAVED_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    await cleanup();
  });

  async function seedBilledResident() {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Sunrise Stays Pvt Ltd",
      contactEmail: "owner@sunrise.in",
      contactPhone: "9888812345",
      ownerName: "Sunrise Owner",
      password: "Password@123",
      propertyName: "Sunrise Block A",
      propertyCode: "SUN1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "Indiranagar",
    });
    const ctx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, org.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, org.property.id));

    const { beds: createdBeds } = await createRoomWithBeds(db, ctx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "201",
      roomTypeName: "Executive Single",
      capacity: 1,
      monthlyRentPaise: 850_000,
      depositPaise: 1_000_000,
      bedCodes: ["A"],
    });

    const onboarding = await createOrResumeResidentOnboarding(db, ctx, {
      propertyId: org.property.id,
      fullName: "Karthik Nair",
      phone: "9777700112",
      emergencyContactName: "Meera Nair",
      emergencyContactPhone: "9777700113",
    });

    const stay = await checkInResident(db, ctx, {
      residentId: onboarding.resident.id,
      bedId: createdBeds[0]!.id,
      monthlyRentPaise: 850_000,
      depositPaise: 1_000_000,
      checkInDate: new Date("2026-04-01T00:00:00Z"),
      billingStartDate: new Date("2026-04-01T00:00:00Z"),
      keysIssued: true,
      rulesAccepted: true,
      backdateAuthorizationReason: "Test April billing cycle",
    });

    const billing = await generateBillingCycleForProperty(db, ctx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-04-15T00:00:00Z"),
    });

    const [invoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, billing.createdInvoiceIds[0]!));

    return {
      org: org.org,
      property: org.property,
      ctx,
      resident: onboarding.resident,
      stay,
      invoice: invoice!,
    };
  }

  it("resolves gateway capabilities cleanly across auto, upi_direct, razorpay, and sandbox modes", () => {
    const defaultCaps = resolvePaymentGatewayCapabilities();
    expect(defaultCaps.provider).toBe("sandbox");
    expect(defaultCaps.simulationAllowed).toBe(true);

    process.env.MERCHANT_UPI_VPA = "sunrise@icici";
    process.env.MERCHANT_UPI_NAME = "Sunrise Hostels";
    const upiCaps = resolvePaymentGatewayCapabilities();
    expect(upiCaps.provider).toBe("upi_direct");
    expect(upiCaps.simulationAllowed).toBe(false);
    expect(upiCaps.merchantVpaMasked).toBe("su***@icici");

    process.env.RAZORPAY_KEY_ID = "rzp_test_123456";
    process.env.RAZORPAY_KEY_SECRET = "secret_123456";
    const rzpCaps = resolvePaymentGatewayCapabilities();
    expect(rzpCaps.provider).toBe("razorpay");
    expect(rzpCaps.simulationAllowed).toBe(false);
    expect(rzpCaps.razorpayKeyId).toBe("rzp_test_123456");

    process.env.PAYMENT_GATEWAY_PROVIDER = "sandbox";
    const forcedSandbox = resolvePaymentGatewayCapabilities();
    expect(forcedSandbox.provider).toBe("sandbox");
    expect(forcedSandbox.simulationAllowed).toBe(true);
  });

  it("formats NPCI upi://pay intent URIs cleanly without '+' signs and validates inputs", () => {
    const uri = buildUpiIntentUri({
      vpa: "sunrise@icici",
      payeeName: "Sunrise Stays Pvt Ltd",
      amountPaise: 450_050,
      transactionRef: "RCPT-202604-0001",
      note: "Rent April 2026",
    });
    expect(uri.startsWith("upi://pay?")).toBe(true);
    expect(uri).not.toContain("+");
    expect(uri).toContain("am=4500.50");
    expect(uri).toContain("cu=INR");
    expect(uri).toContain("tr=RCPT-202604-0001");

    expect(() =>
      buildUpiIntentUri({
        vpa: "invalid-vpa",
        payeeName: "Hostel",
        amountPaise: 1000,
        transactionRef: "REF1",
      })
    ).toThrow(AppError);
  });

  it("creates direct UPI checkout sessions with merchant VPA QR URI and disables simulation", async () => {
    process.env.PAYMENT_GATEWAY_PROVIDER = "upi_direct";
    process.env.MERCHANT_UPI_VPA = "sunrise.stays@icici";
    process.env.MERCHANT_UPI_NAME = "Sunrise Stays";

    const { ctx, resident, stay, invoice } = await seedBilledResident();
    const result = await createOnlineGatewayCheckout(db, ctx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: invoice.totalPaise,
      method: "UPI",
      idempotencyKey: "upi-direct-order-1",
    });

    expect(result.payment.status).toBe("PENDING");
    expect(result.gatewayCheckout.provider).toBe("upi_direct");
    expect(result.gatewayCheckout.simulationAllowed).toBe(false);
    expect(result.gatewayCheckout.merchantVpa).toBe("sunrise.stays@icici");
    expect(result.gatewayCheckout.upiUri).toContain("pa=sunrise.stays%40icici");
    expect(result.gatewayCheckout.upiUri).toContain("am=8500.00");
  });

  it("creates live Razorpay order, verifies X-Razorpay-Signature, allocates invoice, and reverses on refund webhook", async () => {
    process.env.PAYMENT_GATEWAY_PROVIDER = "razorpay";
    process.env.RAZORPAY_KEY_ID = "rzp_live_hostelops";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_abc123";
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_whsec_verify99";

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "order_RzpLive9988",
        amount: 850_000,
        currency: "INR",
        status: "created",
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { ctx, resident, stay, invoice } = await seedBilledResident();
    const checkout = await createOnlineGatewayCheckout(db, ctx, {
      residentId: resident.id,
      stayId: stay.id,
      amountPaise: invoice.totalPaise,
      method: "UPI",
      idempotencyKey: "rzp-order-1",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.razorpay.com/v1/orders");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      amount: 850_000,
      currency: "INR",
    });
    expect(checkout.payment.gatewayOrderId).toBe("order_RzpLive9988");
    expect(checkout.gatewayCheckout.provider).toBe("razorpay");
    expect(checkout.gatewayCheckout.simulationAllowed).toBe(false);
    expect(checkout.gatewayCheckout.razorpayKeyId).toBe("rzp_live_hostelops");

    const capturedRaw = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_RzpCapture01",
            order_id: "order_RzpLive9988",
            fee: 0,
          },
        },
      },
    });

    // Reject forged X-Razorpay-Signature
    await expect(
      processRazorpayWebhook(db, capturedRaw, "bad_signature")
    ).rejects.toThrow(ForbiddenError);

    const validSig = crypto
      .createHmac("sha256", "rzp_whsec_verify99")
      .update(capturedRaw)
      .digest("hex");

    const settled = await processRazorpayWebhook(db, capturedRaw, validSig);
    expect(settled.idempotentReplay).toBe(false);
    if ("payment" in settled) {
      expect(settled.payment.status).toBe("SUCCEEDED");
      expect(settled.payment.gatewayFeePaise).toBe(0);
    } else {
      throw new Error("Expected settled payment result");
    }

    const [paidInv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, invoice.id));
    expect(paidInv!.status).toBe("PAID");
    expect(paidInv!.paidPaise).toBe(850_000);

    // Duplicate Razorpay webhook delivery must remain idempotent
    const replay = await processRazorpayWebhook(db, capturedRaw, validSig);
    expect(replay.idempotentReplay).toBe(true);

    // Signed refund.processed webhook reverses payment and restores unpaid invoice status
    const refundRaw = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: "rfnd_Rzp01",
            payment_id: "pay_RzpCapture01",
          },
        },
      },
    });
    const refundSig = crypto
      .createHmac("sha256", "rzp_whsec_verify99")
      .update(refundRaw)
      .digest("hex");

    const reversed = await processRazorpayWebhook(db, refundRaw, refundSig);
    expect(reversed.idempotentReplay).toBe(false);
    if ("payment" in reversed) {
      expect(reversed.payment.status).toBe("REVERSED");
    }

    const [reopenedInv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, invoice.id));
    expect(reopenedInv!.status).toBe("ISSUED");
    expect(reopenedInv!.paidPaise).toBe(0);
  });
});
