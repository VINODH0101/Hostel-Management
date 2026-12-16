import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { rooms, utilityMeterReadings } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { recordMeterReadingAndSplitBill } from "@/lib/services/operations";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "utility:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const whereClause = propertyId
      ? and(
          eq(utilityMeterReadings.organizationId, ctx.organizationId),
          eq(utilityMeterReadings.propertyId, propertyId)
        )
      : eq(utilityMeterReadings.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(utilityMeterReadings)
      .where(whereClause);

    const readings = await db
      .select({
        id: utilityMeterReadings.id,
        roomId: utilityMeterReadings.roomId,
        roomNumber: rooms.roomNumber,
        utilityType: utilityMeterReadings.utilityType,
        billingPeriodKey: utilityMeterReadings.billingPeriodKey,
        previousReading: utilityMeterReadings.previousReading,
        currentReading: utilityMeterReadings.currentReading,
        isMeterReset: utilityMeterReadings.isMeterReset,
        unitsConsumed: utilityMeterReadings.unitsConsumed,
        totalChargePaise: utilityMeterReadings.totalChargePaise,
        billedAt: utilityMeterReadings.billedAt,
      })
      .from(utilityMeterReadings)
      .innerJoin(rooms, eq(utilityMeterReadings.roomId, rooms.id))
      .where(whereClause)
      .orderBy(desc(utilityMeterReadings.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      readings,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createReadingSchema = z.object({
  propertyId: z.string().uuid(),
  roomId: z.string().uuid(),
  utilityType: z.enum(["ELECTRICITY", "WATER", "GAS"]),
  billingPeriodKey: z.string().regex(/^\d{4}-\d{2}$/),
  previousReading: z.number().int().min(0),
  currentReading: z.number().int().min(0),
  isMeterReset: z.boolean().optional(),
  resetNote: z.string().max(300).optional(),
  ratePerUnitPaise: z.number().int().positive(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createReadingSchema.parse(await request.json());
    const result = await recordMeterReadingAndSplitBill(db, ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
