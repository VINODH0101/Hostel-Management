import { NextResponse } from "next/server";
import { count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  organizations,
  organizationSubscriptions,
  supportAccessGrants,
  supportCases,
  users,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, ForbiddenError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import {
  createSupportAccessGrant,
  PLAN_CATALOG,
  updateOrganizationSubscription,
} from "@/lib/services/organization";

const PLATFORM_ORG_ROLES = new Set([
  "PLATFORM_SUPER_ADMIN",
  "SUPPORT_OPERATOR",
  "HOSTEL_OWNER",
  "INSTITUTION_ADMIN",
  "HOSTEL_ADMIN",
]);

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const { page, limit, offset } = parsePagination(new URL(request.url), 50, 100);

    if (ctx.activeRole === "PLATFORM_SUPER_ADMIN") {
      const [[orgsTotalRow], orgs, [casesTotalRow], cases, grants, supportOperators] =
        await Promise.all([
          db.select({ value: count() }).from(organizations),
          db.select().from(organizations).limit(limit).offset(offset),
          db.select({ value: count() }).from(supportCases),
          db
            .select()
            .from(supportCases)
            .orderBy(desc(supportCases.createdAt))
            .limit(limit)
            .offset(offset),
          db
            .select()
            .from(supportAccessGrants)
            .orderBy(desc(supportAccessGrants.createdAt))
            .limit(limit)
            .offset(offset),
          db
            .select({ id: users.id, email: users.email, fullName: users.fullName })
            .from(users)
            .limit(100),
        ]);

      const orgIds = orgs.map((o) => o.id);
      const subs =
        orgIds.length > 0
          ? await db
              .select()
              .from(organizationSubscriptions)
              .where(inArray(organizationSubscriptions.organizationId, orgIds))
          : [];

      return NextResponse.json({
        orgs,
        subs,
        grants,
        cases,
        supportOperators,
        plans: PLAN_CATALOG,
        pagination: {
          orgs: buildPaginationMeta(page, limit, Number(orgsTotalRow?.value ?? 0)),
          cases: buildPaginationMeta(page, limit, Number(casesTotalRow?.value ?? 0)),
        },
      });
    }

    if (!PLATFORM_ORG_ROLES.has(ctx.activeRole)) {
      throw new ForbiddenError(
        "Subscription plans and support cases are restricted to organization administrators"
      );
    }
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const [[sub], [casesTotalRow], cases, grants] = await Promise.all([
      db
        .select()
        .from(organizationSubscriptions)
        .where(eq(organizationSubscriptions.organizationId, ctx.organizationId))
        .limit(1),
      db
        .select({ value: count() })
        .from(supportCases)
        .where(eq(supportCases.organizationId, ctx.organizationId)),
      db
        .select()
        .from(supportCases)
        .where(eq(supportCases.organizationId, ctx.organizationId))
        .orderBy(desc(supportCases.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select()
        .from(supportAccessGrants)
        .where(eq(supportAccessGrants.organizationId, ctx.organizationId))
        .orderBy(desc(supportAccessGrants.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    return NextResponse.json({
      sub,
      cases,
      grants,
      plans: PLAN_CATALOG,
      pagination: {
        cases: buildPaginationMeta(page, limit, Number(casesTotalRow?.value ?? 0)),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const platformActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_SUBSCRIPTION"),
    organizationId: z.string().uuid(),
    tier: z.enum(["FREE", "STARTER", "PROFESSIONAL", "BUSINESS", "INSTITUTIONAL"]),
    status: z.enum([
      "TRIALING",
      "ACTIVE",
      "PAST_DUE_GRACE",
      "SUSPENDED_READ_ONLY",
      "CANCELLED",
    ]),
  }),
  z.object({
    action: z.literal("GRANT_SUPPORT_ACCESS"),
    organizationId: z.string().uuid(),
    supportUserId: z.string().uuid(),
    reason: z.string().min(5).max(300),
    durationHours: z.number().int().min(1).max(72),
  }),
  z.object({
    action: z.literal("REVOKE_SUPPORT_ACCESS"),
    grantId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("CREATE_SUPPORT_CASE"),
    subject: z.string().min(3).max(160),
    description: z.string().min(5).max(2000),
  }),
]);

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = platformActionSchema.parse(await request.json());

    if (body.action === "UPDATE_SUBSCRIPTION") {
      const updated = await updateOrganizationSubscription(db, ctx, body);
      return NextResponse.json({ subscription: updated });
    }

    if (body.action === "GRANT_SUPPORT_ACCESS") {
      const grant = await createSupportAccessGrant(db, ctx, body);
      return NextResponse.json({ grant }, { status: 201 });
    }

    if (body.action === "REVOKE_SUPPORT_ACCESS") {
      requirePermission(ctx, "support:grant_manage");
      const [revoked] = await db
        .update(supportAccessGrants)
        .set({ revokedAt: new Date() })
        .where(eq(supportAccessGrants.id, body.grantId))
        .returning();
      return NextResponse.json({ grant: revoked });
    }

    if (!PLATFORM_ORG_ROLES.has(ctx.activeRole)) {
      throw new ForbiddenError(
        "Support cases can only be raised by organization administrators"
      );
    }
    if (!ctx.organizationId) throw new AppError("Organization required", 400);
    const [createdCase] = await db
      .insert(supportCases)
      .values({
        organizationId: ctx.organizationId,
        createdByUserId: ctx.userId,
        subject: body.subject,
        description: body.description,
      })
      .returning();

    return NextResponse.json({ supportCase: createdCase }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
