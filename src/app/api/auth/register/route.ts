import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { enforceRateLimit, extractClientIp } from "@/lib/auth/rate-limit";
import { getEnv } from "@/lib/env";
import { handleApiError } from "@/lib/errors";
import { sendVerificationEmail } from "@/lib/notifications/email";
import { registerOrganizationWithOwner } from "@/lib/services/organization";

const registerSchema = z.object({
  orgName: z.string().min(2).max(120),
  contactEmail: z.string().email(),
  contactPhone: z.string().min(10).max(15),
  ownerName: z.string().min(2).max(100),
  password: z.string().min(8).max(100),
  propertyName: z.string().min(2).max(120),
  propertyCode: z.string().min(2).max(16),
  mode: z.enum([
    "PG",
    "PRIVATE_HOSTEL",
    "CO_LIVING",
    "COLLEGE_HOSTEL",
    "SCHOOL_BOARDING",
  ]),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  addressLine: z.string().min(4).max(200),
  tier: z
    .enum(["FREE", "STARTER", "PROFESSIONAL", "BUSINESS"])
    .optional(),
});

function resolveAppOrigin(request: Request): string {
  const configured = getEnv().NEXT_PUBLIC_APP_URL;
  const host = request.headers.get("host") ?? "";
  const requestOrigin = request.url.startsWith("http")
    ? new URL(request.url).origin
    : configured;

  if (
    configured &&
    (!configured.includes("localhost") ||
      host.includes("localhost") ||
      host.includes("127.0.0.1"))
  ) {
    return configured.replace(/\/+$/, "");
  }
  return requestOrigin.replace(/\/+$/, "");
}

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    await enforceRateLimit(db, {
      action: "register:ip",
      identifier: clientIp,
      limit: 5,
      windowMs: 60 * 60 * 1000,
      message: "Too many organization registrations from this IP. Please try again in an hour.",
    });

    const body = registerSchema.parse(await request.json());
    const result = await registerOrganizationWithOwner(db, body);

    const verificationUrl = `${resolveAppOrigin(request)}/verify-email?token=${encodeURIComponent(
      result.verificationToken
    )}`;

    const emailResult = await sendVerificationEmail({
      to: result.owner.email,
      fullName: result.owner.fullName,
      verificationUrl,
    });

    return NextResponse.json(
      {
        ok: true,
        requiresEmailVerification: true,
        email: result.owner.email,
        organizationId: result.org.id,
        propertyId: result.property.id,
        emailDeliveryProvider: emailResult.provider,
        ...(process.env.NODE_ENV !== "production"
          ? { devVerificationUrl: verificationUrl }
          : {}),
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
