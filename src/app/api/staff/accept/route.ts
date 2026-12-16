import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { createUserSession, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { getDefaultHomeRoute } from "@/lib/rbac/policies";
import {
  acceptStaffInvitation,
  getStaffInvitationPreview,
} from "@/lib/services/organization";

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token")?.trim();
    if (!token) {
      throw new AppError("Invitation token is required", 400);
    }
    const preview = await getStaffInvitationPreview(db, token);
    return NextResponse.json({ invite: preview });
  } catch (error) {
    return handleApiError(error);
  }
}

const acceptSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(100),
});

export async function POST(request: Request) {
  try {
    const body = acceptSchema.parse(await request.json());
    const result = await acceptStaffInvitation(db, body.token, body.password);

    const { token: sessionToken, activeRole } = await createUserSession(
      result.user.id,
      result.assignment.id,
      request.headers.get("user-agent") ?? undefined
    );

    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https://");

    const response = NextResponse.json({
      ok: true,
      userId: result.user.id,
      role: result.assignment.role,
      redirectTo: getDefaultHomeRoute(activeRole),
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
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
