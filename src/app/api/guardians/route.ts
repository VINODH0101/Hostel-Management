import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { guardianLinks, residents, users } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  linkGuardianToResident,
  revokeGuardianLink,
} from "@/lib/services/institutional";

export async function GET() {
  try {
    const ctx = await requireAuth();

    if (ctx.activeRole === "PARENT_GUARDIAN") {
      const links = await db
        .select({
          linkId: guardianLinks.id,
          residentId: residents.id,
          residentName: residents.fullName,
          isMinor: residents.isMinor,
          adultConsentGranted: guardianLinks.adultConsentGranted,
          isVerified: guardianLinks.isVerified,
          canApproveLeave: guardianLinks.canApproveLeave,
          relationship: guardianLinks.relationship,
        })
        .from(guardianLinks)
        .innerJoin(residents, eq(guardianLinks.residentId, residents.id))
        .where(
          and(
            eq(guardianLinks.guardianUserId, ctx.userId),
            eq(guardianLinks.isVerified, true),
            isNull(guardianLinks.revokedAt)
          )
        );
      // Enforce adult consent rule on returned wards
      const permittedWards = links.filter(
        (w) => w.isMinor || w.adultConsentGranted
      );
      return NextResponse.json({ wards: permittedWards });
    }

    const links = await db
      .select({
        linkId: guardianLinks.id,
        residentId: residents.id,
        residentName: residents.fullName,
        guardianUserId: users.id,
        guardianName: users.fullName,
        guardianEmail: users.email,
        relationship: guardianLinks.relationship,
        isVerified: guardianLinks.isVerified,
        adultConsentGranted: guardianLinks.adultConsentGranted,
        revokedAt: guardianLinks.revokedAt,
      })
      .from(guardianLinks)
      .innerJoin(residents, eq(guardianLinks.residentId, residents.id))
      .innerJoin(users, eq(guardianLinks.guardianUserId, users.id))
      .where(
        ctx.organizationId
          ? eq(guardianLinks.organizationId, ctx.organizationId)
          : eq(guardianLinks.guardianUserId, ctx.userId)
      );

    return NextResponse.json({ links });
  } catch (error) {
    return handleApiError(error);
  }
}

const linkSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("LINK"),
    residentId: z.string().uuid(),
    guardianUserId: z.string().uuid(),
    relationship: z.enum(["PARENT", "LEGAL_GUARDIAN"]),
    isVerified: z.boolean(),
    adultConsentGranted: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("REVOKE"),
    linkId: z.string().uuid(),
    reason: z.string().min(2).max(300),
  }),
]);

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = linkSchema.parse(await request.json());

    if (body.action === "REVOKE") {
      const revoked = await revokeGuardianLink(db, ctx, body.linkId, body.reason);
      return NextResponse.json({ link: revoked });
    }

    const link = await linkGuardianToResident(db, ctx, body);
    return NextResponse.json({ link }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
