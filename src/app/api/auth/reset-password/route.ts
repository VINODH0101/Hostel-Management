import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  validatePasswordSetupToken,
  verifyAndConsumePasswordSetupToken,
} from "@/lib/auth/password-reset";
import { AppError, handleApiError } from "@/lib/errors";

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token")?.trim();
    if (!token) {
      throw new AppError("Password setup token is required", 400);
    }
    const account = await validatePasswordSetupToken(db, token);
    return NextResponse.json({ ok: true, account });
  } catch (error) {
    return handleApiError(error);
  }
}

const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
});

export async function POST(request: Request) {
  try {
    const body = resetSchema.parse(await request.json());
    const result = await verifyAndConsumePasswordSetupToken(
      db,
      body.token,
      body.password
    );
    return NextResponse.json({
      ok: true,
      email: result.email,
      fullName: result.fullName,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
