import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { invoices, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { generateBillingCycleForProperty } from "@/lib/services/finance";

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
      if (!resident) return NextResponse.json({ invoices: [] });
      const rows = await db
        .select()
        .from(invoices)
        .where(eq(invoices.residentId, resident.id))
        .orderBy(desc(invoices.issuedAt));
      return NextResponse.json({ invoices: rows });
    }

    requirePermission(ctx, "invoice:read", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        residentId: invoices.residentId,
        residentName: residents.fullName,
        propertyId: invoices.propertyId,
        cycleKey: invoices.cycleKey,
        cycleType: invoices.cycleType,
        dueDate: invoices.dueDate,
        status: invoices.status,
        totalPaise: invoices.totalPaise,
        paidPaise: invoices.paidPaise,
        issuedAt: invoices.issuedAt,
      })
      .from(invoices)
      .innerJoin(residents, eq(invoices.residentId, residents.id))
      .where(
        propertyId
          ? and(
              eq(invoices.organizationId, ctx.organizationId),
              eq(invoices.propertyId, propertyId)
            )
          : eq(invoices.organizationId, ctx.organizationId)
      )
      .orderBy(desc(invoices.issuedAt));

    return NextResponse.json({ invoices: rows });
  } catch (error) {
    return handleApiError(error);
  }
}

const generateSchema = z.object({
  propertyId: z.string().uuid(),
  cycleDate: z.string().optional(),
  cycleType: z.enum(["MONTHLY", "QUARTERLY", "SEMESTER", "ANNUAL"]).optional(),
  dueInDays: z.number().int().min(1).max(30).optional(),
  extraChargePaise: z.number().int().min(0).optional(),
  extraChargeLabel: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = generateSchema.parse(await request.json());
    const result = await generateBillingCycleForProperty(db, ctx, {
      ...body,
      cycleDate: body.cycleDate ? new Date(body.cycleDate) : undefined,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
