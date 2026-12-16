import { NextResponse } from "next/server";
import { and, count, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { guardianLinks, residents, users } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import {
  linkGuardianToResident,
  revokeGuardianLink,
} from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const { page, limit, offset } = parsePagination(new URL(request.url), 50, 100);

    if (ctx.activeRole === "PARENT_GUARDIAN") {
      // Enforce adult consent rule on permitted wards directly in query
      const whereClause = and(
        eq(guardianLinks.guardianUserId, ctx.userId),
        eq(guardianLinks.isVerified, true),
        isNull(guardianLinks.revokedAt),
        or(eq(residents.isMinor, true), eq(guardianLinks.adultConsentGranted, true))
      );

      const [[totalRow], permittedWards] = await Promise.all([
        db
          .select({ value: count() })
          .from(guardianLinks)
          .innerJoin(residents, eq(guardianLinks.residentId, residents.id))
          .where(whereClause),
        db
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
          .where(whereClause)
          .limit(limit)
          .offset(offset),
      ]);

      return NextResponse.json({
        wards: permittedWards,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      });
    }

    const whereClause = ctx.organizationId
      ? eq(guardianLinks.organizationId, ctx.organizationId)
      : eq(guardianLinks.guardianUserId, ctx.userId);

    const [[totalRow], links] = await Promise.all([
      db.select({ value: count() }).from(guardianLinks).where(whereClause),
      db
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
        .where(whereClause)
        .limit(limit)
        .offset(offset),
    ]);

    return NextResponse.json({
      links,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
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
