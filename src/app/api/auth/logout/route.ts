import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSessions } from "@/db/schema";
import { getAuthContext, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";

export async function POST() {
  try {
    const ctx = await getAuthContext();
    if (ctx) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.id, ctx.sessionId));
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
