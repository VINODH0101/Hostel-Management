import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { enforceRateLimit, extractClientIp } from "@/lib/auth/rate-limit";
import { handleApiError } from "@/lib/errors";
import { verifyUserEmailByToken } from "@/lib/services/organization";

const verifySchema = z.object({
  token: z.string().min(10).max(256),
});

export async function POST(request: Request) {
  try {
    await enforceRateLimit(db, {
      action: "verify_email:ip",
      identifier: extractClientIp(request),
      limit: 20,
      windowMs: 60 * 60 * 1000,
      message: "Too many email verification attempts. Please wait before trying again.",
    });

    const body = verifySchema.parse(await request.json());
    const verified = await verifyUserEmailByToken(db, body.token);
    return NextResponse.json({ ok: true, verified });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(request: Request) {
  try {
    await enforceRateLimit(db, {
      action: "verify_email:ip",
      identifier: extractClientIp(request),
      limit: 20,
      windowMs: 60 * 60 * 1000,
      message: "Too many email verification attempts. Please wait before trying again.",
    });

    const url = new URL(request.url);
    const token = verifySchema.parse({
      token: url.searchParams.get("token") ?? "",
    }).token;

    const verified = await verifyUserEmailByToken(db, token);
    return NextResponse.json({ ok: true, verified });
  } catch (error) {
    return handleApiError(error);
  }
}
