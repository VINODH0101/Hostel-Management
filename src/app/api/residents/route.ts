import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { residentDocuments, residents, stays } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "resident:read", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");

    const rows = await db
      .select()
      .from(residents)
      .where(
        propertyId
          ? and(
              eq(residents.organizationId, ctx.organizationId),
              eq(residents.primaryPropertyId, propertyId)
            )
          : eq(residents.organizationId, ctx.organizationId)
      )
      .orderBy(desc(residents.createdAt));

    const docs = await db
      .select()
      .from(residentDocuments)
      .where(eq(residentDocuments.organizationId, ctx.organizationId));

    const activeStays = await db
      .select()
      .from(stays)
      .where(
        and(
          eq(stays.organizationId, ctx.organizationId),
          eq(stays.status, "ACTIVE")
        )
      );

    return NextResponse.json({
      residents: rows,
      documents: docs,
      activeStays,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createResidentSchema = z.object({
  propertyId: z.string().uuid(),
  fullName: z.string().min(2).max(100),
  phone: z.string().min(10).max(15),
  email: z.string().email().nullable().optional(),
  emergencyContactName: z.string().min(2).max(100),
  emergencyContactPhone: z.string().min(10).max(15),
  isMinor: z.boolean().optional(),
  createPortalAccount: z.boolean().optional(),
  portalPassword: z.string().min(8).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createResidentSchema.parse(await request.json());
    const result = await createOrResumeResidentOnboarding(db, ctx, body);
    return NextResponse.json(result, { status: result.resumed ? 200 : 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
