import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { authRateLimits } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp || "local";
}

export function hashRateLimitKey(raw: string): string {
  return crypto
    .createHmac("sha256", getEnv().AUTH_SECRET)
    .update(raw)
    .digest("hex")
    .slice(0, 32);
}

/**
 * DB-backed sliding/fixed-window rate limiter safe across serverless instances.
 */
export async function enforceRateLimit(
  dbClient: AppDatabase,
  input: {
    action: string;
    identifier: string;
    limit: number;
    windowMs: number;
    message?: string;
  }
): Promise<void> {
  const bucketKey = `${input.action}:${hashRateLimitKey(input.identifier)}`;
  const now = new Date();
  const nextExpiry = new Date(now.getTime() + input.windowMs);

  const result = await dbClient.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(authRateLimits)
      .where(eq(authRateLimits.bucketKey, bucketKey))
      .limit(1);

    if (!existing) {
      await tx.insert(authRateLimits).values({
        bucketKey,
        count: 1,
        windowStart: now,
        expiresAt: nextExpiry,
        updatedAt: now,
      });
      return { blocked: false, retryAfterSeconds: 0 };
    }

    if (existing.expiresAt <= now) {
      await tx
        .update(authRateLimits)
        .set({
          count: 1,
          windowStart: now,
          expiresAt: nextExpiry,
          updatedAt: now,
        })
        .where(eq(authRateLimits.id, existing.id));
      return { blocked: false, retryAfterSeconds: 0 };
    }

    const nextCount = existing.count + 1;
    await tx
      .update(authRateLimits)
      .set({ count: nextCount, updatedAt: now })
      .where(eq(authRateLimits.id, existing.id));

    if (nextCount > input.limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.expiresAt.getTime() - now.getTime()) / 1000)
      );
      return { blocked: true, retryAfterSeconds };
    }

    return { blocked: false, retryAfterSeconds: 0 };
  });

  if (result.blocked) {
    throw new AppError(
      input.message ?? "Too many requests. Please wait before trying again.",
      429,
      "RATE_LIMITED",
      { retryAfterSeconds: result.retryAfterSeconds }
    );
  }
}
