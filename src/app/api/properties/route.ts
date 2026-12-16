import { NextResponse } from "next/server";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { buildings, floors, properties } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { getPropertyOccupancySummary } from "@/lib/services/beds";
import { createPropertyWithHierarchy } from "@/lib/services/organization";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const { page, limit, offset } = parsePagination(new URL(request.url), 50, 100);
    if (!ctx.organizationId) {
      return NextResponse.json({
        properties: [],
        pagination: buildPaginationMeta(page, limit, 0),
      });
    }

    const whereClause = ctx.propertyId
      ? and(
          eq(properties.organizationId, ctx.organizationId),
          eq(properties.id, ctx.propertyId),
          isNull(properties.archivedAt)
        )
      : and(
          eq(properties.organizationId, ctx.organizationId),
          isNull(properties.archivedAt)
        );

    const [[totalRow], rows] = await Promise.all([
      db.select({ value: count() }).from(properties).where(whereClause),
      db
        .select()
        .from(properties)
        .where(whereClause)
        .orderBy(asc(properties.createdAt), asc(properties.name))
        .limit(limit)
        .offset(offset),
    ]);

    const enriched = await Promise.all(
      rows.map(async (p) => {
        const [occupancy, propBuildings, propFloors] = await Promise.all([
          getPropertyOccupancySummary(db, ctx.organizationId!, p.id),
          db.select().from(buildings).where(eq(buildings.propertyId, p.id)),
          db.select().from(floors).where(eq(floors.propertyId, p.id)),
        ]);
        return {
          ...p,
          occupancy,
          buildings: propBuildings,
          floors: propFloors,
        };
      })
    );

    return NextResponse.json({
      properties: enriched,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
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
