import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { messOptLogs, messSubscriptions, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { toggleMessMealOpt } from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) return NextResponse.json({ subscriptions: [], optLogs: [] });
      const subs = await db
        .select()
        .from(messSubscriptions)
        .where(eq(messSubscriptions.residentId, resident.id));
      const opts = await db
        .select()
        .from(messOptLogs)
        .where(eq(messOptLogs.residentId, resident.id))
        .orderBy(desc(messOptLogs.mealDate));
      return NextResponse.json({ subscriptions: subs, optLogs: opts });
    }

    requirePermission(ctx, "mess:manage", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    // Mess staff sees subscription + minimum necessary allergy instructions only (no rent/docs)
    const subs = await db
      .select({
        id: messSubscriptions.id,
        residentId: messSubscriptions.residentId,
        residentName: residents.fullName,
        planName: messSubscriptions.planName,
        allergyInstructions: messSubscriptions.allergyInstructions,
        isActive: messSubscriptions.isActive,
      })
      .from(messSubscriptions)
      .innerJoin(residents, eq(messSubscriptions.residentId, residents.id))
      .where(
        propertyId
          ? and(
              eq(messSubscriptions.organizationId, ctx.organizationId),
              eq(messSubscriptions.propertyId, propertyId)
            )
          : eq(messSubscriptions.organizationId, ctx.organizationId)
      );

    const optLogs = await db
      .select()
      .from(messOptLogs)
      .where(eq(messOptLogs.organizationId, ctx.organizationId))
      .orderBy(desc(messOptLogs.mealDate))
      .limit(100);

    return NextResponse.json({ subscriptions: subs, optLogs });
  } catch (error) {
    return handleApiError(error);
  }
}

const optSchema = z.object({
  propertyId: z.string().uuid(),
  residentId: z.string().uuid(),
  mealDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealPeriod: z.enum(["BREAKFAST", "LUNCH", "DINNER"]),
  optedIn: z.boolean(),
  guestCount: z.number().int().min(0).max(10).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = optSchema.parse(await request.json());
    const log = await toggleMessMealOpt(db, ctx, body);
    return NextResponse.json({ optLog: log });
  } catch (error) {
    return handleApiError(error);
  }
}
