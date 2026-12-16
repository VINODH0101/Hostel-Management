import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { enforceRateLimit, extractClientIp } from "@/lib/auth/rate-limit";
import {
  createUserSession,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/lib/auth/session";
import { AppError, handleApiError, UnauthorizedError } from "@/lib/errors";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    const clientIp = extractClientIp(request);
    await enforceRateLimit(db, {
      action: "login:ip",
      identifier: clientIp,
      limit: 30,
      windowMs: 15 * 60 * 1000,
      message: "Too many sign-in attempts from this network. Please wait 15 minutes.",
    });

    const body = loginSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    await enforceRateLimit(db, {
      action: "login:email",
      identifier: email,
      limit: 12,
      windowMs: 15 * 60 * 1000,
      message: "Too many sign-in attempts for this account. Please wait 15 minutes.",
    });

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000)
      );
      throw new AppError(
        "Account temporarily locked after repeated failed sign-in attempts. Please try again later.",
        429,
        "ACCOUNT_LOCKED",
        { retryAfterSeconds }
      );
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      const baseAttempts =
        user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLoginAttempts;
      const nextAttempts = baseAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;

      await db
        .update(users)
        .set({
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock ? new Date(now.getTime() + LOCKOUT_MS) : null,
        })
        .where(eq(users.id, user.id));

      if (shouldLock) {
        throw new AppError(
          "Account locked for 15 minutes due to 5 failed sign-in attempts.",
          429,
          "ACCOUNT_LOCKED",
          { retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000) }
        );
      }

      throw new UnauthorizedError("Invalid email or password");
    }

    if (!user.emailVerifiedAt) {
      if (user.failedLoginAttempts > 0 || user.lockedUntil) {
        await db
          .update(users)
          .set({ failedLoginAttempts: 0, lockedUntil: null })
          .where(eq(users.id, user.id));
      }
      throw new AppError(
        "Please verify your email address before signing in. Check your inbox or request a new verification link.",
        403,
        "EMAIL_NOT_VERIFIED",
        { email: user.email }
      );
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await db
        .update(users)
        .set({ failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, user.id));
    }

    const { token, activeRole } = await createUserSession(
      user.id,
      undefined,
      request.headers.get("user-agent") ?? undefined
    );

    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https://");

    const response = NextResponse.json({ ok: true, activeRole });
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: isHttps,
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
