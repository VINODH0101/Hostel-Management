import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import type { AppDatabase } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, revokeAllUserSessions } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";

const PASSWORD_SETUP_PURPOSE = "password_setup";

function getSigningKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().AUTH_SECRET);
}

function buildUserStateFingerprint(passwordHash: string, tokenVersion: number): string {
  return crypto
    .createHash("sha256")
    .update(`${passwordHash}:${tokenVersion}`)
    .digest("hex")
    .slice(0, 24);
}

/**
 * Generates a single-use, time-limited JWT bound to the user's current password
 * hash and token version so changing the password automatically invalidates it.
 */
export async function createPasswordSetupToken(
  user: {
    id: string;
    email: string;
    passwordHash: string;
    tokenVersion: number;
  },
  ttlHours = 2
): Promise<string> {
  const fp = buildUserStateFingerprint(user.passwordHash, user.tokenVersion);
  return new SignJWT({
    sub: user.id,
    email: user.email,
    fp,
    purpose: PASSWORD_SETUP_PURPOSE,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttlHours}h`)
    .sign(getSigningKey());
}

async function resolveVerifiedTokenUser(dbClient: AppDatabase, rawToken: string) {
  const token = rawToken.trim();
  if (!token) {
    throw new AppError("Password setup token is required", 400, "INVALID_RESET_TOKEN");
  }

  let payload: {
    sub?: unknown;
    fp?: unknown;
    purpose?: unknown;
  };
  try {
    const verified = await jwtVerify(token, getSigningKey());
    payload = verified.payload;
  } catch {
    throw new AppError(
      "Password setup link is invalid or has expired. Please request a new link.",
      400,
      "INVALID_RESET_TOKEN"
    );
  }

  if (
    payload.purpose !== PASSWORD_SETUP_PURPOSE ||
    typeof payload.sub !== "string" ||
    typeof payload.fp !== "string"
  ) {
    throw new AppError("Invalid password setup token", 400, "INVALID_RESET_TOKEN");
  }

  const [user] = await dbClient
    .select()
    .from(users)
    .where(eq(users.id, payload.sub))
    .limit(1);

  if (!user || !user.isActive) {
    throw new AppError("Account is unavailable or inactive", 400, "INVALID_RESET_TOKEN");
  }

  const currentFp = buildUserStateFingerprint(user.passwordHash, user.tokenVersion);
  if (currentFp !== payload.fp) {
    throw new AppError(
      "This password setup link has already been used or superseded. Please request a fresh link.",
      400,
      "RESET_TOKEN_ALREADY_USED"
    );
  }

  return user;
}

export async function validatePasswordSetupToken(
  dbClient: AppDatabase,
  rawToken: string
): Promise<{ email: string; fullName: string }> {
  const user = await resolveVerifiedTokenUser(dbClient, rawToken);
  return {
    email: user.email,
    fullName: user.fullName,
  };
}

export async function verifyAndConsumePasswordSetupToken(
  dbClient: AppDatabase,
  rawToken: string,
  newPassword: string
): Promise<{ userId: string; email: string; fullName: string }> {
  const user = await resolveVerifiedTokenUser(dbClient, rawToken);
  const nextPasswordHash = await hashPassword(newPassword);

  await dbClient
    .update(users)
    .set({
      passwordHash: nextPasswordHash,
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: user.tokenVersion + 1,
    })
    .where(eq(users.id, user.id));

  await revokeAllUserSessions(user.id, dbClient);

  return {
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
  };
}
