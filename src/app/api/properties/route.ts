import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { buildings, floors, properties } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getPropertyOccupancySummary } from "@/lib/services/beds";
import { createPropertyWithHierarchy } from "@/lib/services/organization";

export async function GET() {
  try {
    const ctx = await requireAuth();
    if (!ctx.organizationId) {
      return NextResponse.json({ properties: [] });
    }

    const rows = await db
      .select()
      .from(properties)
      .where(
        ctx.propertyId
          ? and(
              eq(properties.organizationId, ctx.organizationId),
              eq(properties.id, ctx.propertyId),
              isNull(properties.archivedAt)
            )
          : and(
              eq(properties.organizationId, ctx.organizationId),
              isNull(properties.archivedAt)
            )
      );

    const enriched = await Promise.all(
      rows.map(async (p) => {
        const occupancy = await getPropertyOccupancySummary(
          db,
          ctx.organizationId!,
          p.id
        );
        const propBuildings = await db
          .select()
          .from(buildings)
          .where(eq(buildings.propertyId, p.id));
        const propFloors = await db
          .select()
          .from(floors)
          .where(eq(floors.propertyId, p.id));
        return {
          ...p,
          occupancy,
          buildings: propBuildings,
          floors: propFloors,
        };
      })
    );

    return NextResponse.json({ properties: enriched });
  } catch (error) {
    return handleApiError(error);
  }
}

const createPropertySchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(16),
  mode: z.enum([
    "PG",
    "PRIVATE_HOSTEL",
    "CO_LIVING",
    "COLLEGE_HOSTEL",
    "SCHOOL_BOARDING",
  ]),
  addressLine: z.string().min(4).max(200),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  noticePeriodDays: z.number().int().min(0).max(180).optional(),
  makerCheckerThresholdPaise: z.number().int().min(0).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "property:manage", {
      organizationId: ctx.organizationId,
    });
    const body = createPropertySchema.parse(await request.json());
    const property = await createPropertyWithHierarchy(db, ctx, body);
    return NextResponse.json({ property }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
