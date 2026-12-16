import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { enforceRateLimit, extractClientIp } from "@/lib/auth/rate-limit";
import { getEnv } from "@/lib/env";
import { handleApiError } from "@/lib/errors";
import { sendVerificationEmail } from "@/lib/notifications/email";
import { issueEmailVerificationToken } from "@/lib/services/organization";

const resendSchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    await enforceRateLimit(db, {
      action: "resend_verify:ip",
      identifier: clientIp,
      limit: 8,
      windowMs: 60 * 60 * 1000,
      message: "Too many verification resend requests. Please try again later.",
    });

    const body = resendSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    await enforceRateLimit(db, {
      action: "resend_verify:email",
      identifier: email,
      limit: 5,
      windowMs: 60 * 60 * 1000,
      message: "Too many verification resend requests for this email. Please wait.",
    });

    const issued = await issueEmailVerificationToken(db, email);
    let devVerificationUrl: string | undefined;

    if (issued) {
      const origin = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
      const verificationUrl = `${origin}/verify-email?token=${encodeURIComponent(
        issued.verificationToken
      )}`;
      await sendVerificationEmail({
        to: issued.user.email,
        fullName: issued.user.fullName,
        verificationUrl,
      });
      if (process.env.NODE_ENV !== "production") {
        devVerificationUrl = verificationUrl;
      }
    }

    return NextResponse.json({
      ok: true,
      message:
        "If an unverified account exists for that email address, a fresh verification link has been dispatched.",
      ...(devVerificationUrl ? { devVerificationUrl } : {}),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
