import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { handleApiError } from "@/lib/errors";
import { acceptStaffInvitation } from "@/lib/services/organization";

const acceptSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(100),
});

export async function POST(request: Request) {
  try {
    const body = acceptSchema.parse(await request.json());
    const result = await acceptStaffInvitation(db, body.token, body.password);
    return NextResponse.json({
      ok: true,
      userId: result.user.id,
      role: result.assignment.role,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
