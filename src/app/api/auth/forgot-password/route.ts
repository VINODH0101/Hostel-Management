import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createPasswordSetupToken } from "@/lib/auth/password-reset";
import { enforceRateLimit, extractClientIp } from "@/lib/auth/rate-limit";
import { handleApiError } from "@/lib/errors";
import { sendPasswordSetupEmail } from "@/lib/notifications/email";
import { resolveAppBaseUrl } from "@/lib/notifications/whatsapp";

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    await enforceRateLimit(db, {
      action: "forgot_pwd:ip",
      identifier: clientIp,
      limit: 10,
      windowMs: 60 * 60 * 1000,
      message: "Too many password setup requests from this IP. Please try again later.",
    });

    const body = forgotPasswordSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    await enforceRateLimit(db, {
      action: "forgot_pwd:email",
      identifier: email,
      limit: 5,
      windowMs: 60 * 60 * 1000,
      message: "Too many password setup requests for this email. Please wait.",
    });

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    let devResetUrl: string | undefined;
    if (user && user.isActive) {
      const token = await createPasswordSetupToken(user, 2);
      const resetUrl = `${resolveAppBaseUrl(request)}/reset-password?token=${encodeURIComponent(token)}`;
      await sendPasswordSetupEmail({
        to: user.email,
        fullName: user.fullName,
        resetUrl,
      });
      if (process.env.NODE_ENV !== "production") {
        devResetUrl = resetUrl;
      }
    }

    return NextResponse.json({
      ok: true,
      message:
        "If an active account exists for that email address, a one-time password setup link has been sent.",
      ...(devResetUrl ? { devResetUrl } : {}),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
