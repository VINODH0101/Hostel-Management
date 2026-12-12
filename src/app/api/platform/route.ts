import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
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
import { AppError, handleApiError } from "@/lib/errors";
import {
  createSupportAccessGrant,
  PLAN_CATALOG,
  updateOrganizationSubscription,
} from "@/lib/services/organization";

export async function GET() {
  try {
    const ctx = await requireAuth();

    if (ctx.activeRole === "PLATFORM_SUPER_ADMIN") {
      const orgs = await db.select().from(organizations);
      const subs = await db.select().from(organizationSubscriptions);
      const grants = await db
        .select()
        .from(supportAccessGrants)
        .orderBy(desc(supportAccessGrants.createdAt));
      const cases = await db
        .select()
        .from(supportCases)
        .orderBy(desc(supportCases.createdAt));
      const supportOperators = await db
        .select({ id: users.id, email: users.email, fullName: users.fullName })
        .from(users);

      return NextResponse.json({
        orgs,
        subs,
        grants,
        cases,
        supportOperators,
        plans: PLAN_CATALOG,
      });
    }

    if (!ctx.organizationId) throw new AppError("Organization required", 400);
    const [sub] = await db
      .select()
      .from(organizationSubscriptions)
      .where(eq(organizationSubscriptions.organizationId, ctx.organizationId))
      .limit(1);
    const cases = await db
      .select()
      .from(supportCases)
      .where(eq(supportCases.organizationId, ctx.organizationId))
      .orderBy(desc(supportCases.createdAt));
    const grants = await db
      .select()
      .from(supportAccessGrants)
      .where(eq(supportAccessGrants.organizationId, ctx.organizationId))
      .orderBy(desc(supportAccessGrants.createdAt));

    return NextResponse.json({ sub, cases, grants, plans: PLAN_CATALOG });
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
