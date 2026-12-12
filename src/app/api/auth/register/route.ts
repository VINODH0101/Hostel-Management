import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  createUserSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { registerOrganizationWithOwner } from "@/lib/services/organization";

const registerSchema = z.object({
  orgName: z.string().min(2).max(120),
  contactEmail: z.string().email(),
  contactPhone: z.string().min(10).max(15),
  ownerName: z.string().min(2).max(100),
  password: z.string().min(8).max(100),
  propertyName: z.string().min(2).max(120),
  propertyCode: z.string().min(2).max(16),
  mode: z.enum([
    "PG",
    "PRIVATE_HOSTEL",
    "CO_LIVING",
    "COLLEGE_HOSTEL",
    "SCHOOL_BOARDING",
  ]),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  addressLine: z.string().min(4).max(200),
  tier: z
    .enum(["FREE", "STARTER", "PROFESSIONAL", "BUSINESS"])
    .optional(),
});

export async function POST(request: Request) {
  try {
    const body = registerSchema.parse(await request.json());
    const result = await registerOrganizationWithOwner(db, body);
    const { token } = await createUserSession(result.owner.id);

    const response = NextResponse.json(
      {
        ok: true,
        organizationId: result.org.id,
        propertyId: result.property.id,
      },
      { status: 201 }
    );
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
