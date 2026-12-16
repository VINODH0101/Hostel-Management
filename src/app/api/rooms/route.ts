import { NextResponse } from "next/server";
import { and, count, eq, inArray, isNull, asc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  beds,
  buildings,
  floors,
  reservationHolds,
  residents,
  rooms,
  roomTypes,
  stays,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import {
  createRoomWithBeds,
  expireStaleHolds,
  getPropertyOccupancySummary,
} from "@/lib/services/beds";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "bed:read", { organizationId: ctx.organizationId });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    if (!propertyId) throw new AppError("propertyId is required", 400);

    const { page, limit, offset } = parsePagination(url, 200, 500);
    await expireStaleHolds(db, propertyId);

    const roomWhere = and(
      eq(rooms.organizationId, ctx.organizationId),
      eq(rooms.propertyId, propertyId),
      isNull(rooms.archivedAt)
    );

    const [roomTotalRow] = await db
      .select({ value: count() })
      .from(rooms)
      .where(roomWhere);

    const propRooms = await db
      .select()
      .from(rooms)
      .where(roomWhere)
      .orderBy(asc(rooms.roomNumber))
      .limit(limit)
      .offset(offset);

    const roomIds = propRooms.map((r) => r.id);

    const [
      propBeds,
      propTypes,
      propBuildings,
      propFloors,
      activeStays,
      activeHolds,
      occupancy,
    ] = await Promise.all([
      roomIds.length > 0
        ? db
            .select()
            .from(beds)
            .where(
              and(
                eq(beds.organizationId, ctx.organizationId),
                eq(beds.propertyId, propertyId),
                inArray(beds.roomId, roomIds),
                isNull(beds.archivedAt)
              )
            )
        : Promise.resolve([]),
      db.select().from(roomTypes).where(eq(roomTypes.propertyId, propertyId)),
      db.select().from(buildings).where(eq(buildings.propertyId, propertyId)),
      db.select().from(floors).where(eq(floors.propertyId, propertyId)),
      db
        .select({
          stayId: stays.id,
          bedId: stays.bedId,
          residentId: stays.residentId,
          residentName: residents.fullName,
          residentPhone: residents.phone,
          monthlyRentPaise: stays.monthlyRentPaise,
          depositPaise: stays.depositPaise,
          checkInDate: stays.checkInDate,
        })
        .from(stays)
        .innerJoin(residents, eq(stays.residentId, residents.id))
        .where(and(eq(stays.propertyId, propertyId), eq(stays.status, "ACTIVE"))),
      db
        .select({
          holdId: reservationHolds.id,
          bedId: reservationHolds.bedId,
          residentId: reservationHolds.residentId,
          residentName: residents.fullName,
          expiresAt: reservationHolds.expiresAt,
        })
        .from(reservationHolds)
        .innerJoin(residents, eq(reservationHolds.residentId, residents.id))
        .where(
          and(
            eq(reservationHolds.propertyId, propertyId),
            eq(reservationHolds.status, "ACTIVE")
          )
        ),
      getPropertyOccupancySummary(db, ctx.organizationId, propertyId),
    ]);

    return NextResponse.json({
      occupancy,
      rooms: propRooms,
      beds: propBeds,
      roomTypes: propTypes,
      buildings: propBuildings,
      floors: propFloors,
      activeStays,
      activeHolds,
      pagination: buildPaginationMeta(page, limit, Number(roomTotalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createRoomSchema = z.object({
  propertyId: z.string().uuid(),
  buildingId: z.string().uuid(),
  floorId: z.string().uuid(),
  roomNumber: z.string().min(1).max(24),
  roomTypeName: z.string().min(2).max(60),
  capacity: z.number().int().min(1).max(20),
  monthlyRentPaise: z.number().int().min(0),
  depositPaise: z.number().int().min(0),
  isAccessible: z.boolean().optional(),
  genderPolicy: z.string().optional(),
  bedCodes: z.array(z.string().min(1)).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createRoomSchema.parse(await request.json());
    const created = await createRoomWithBeds(db, ctx, body);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
