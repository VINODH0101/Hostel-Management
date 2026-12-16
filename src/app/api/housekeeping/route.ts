import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { beds, housekeepingTasks, rooms } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { completeHousekeepingTurnover } from "@/lib/services/checkout";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "housekeeping:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const whereClause = propertyId
      ? and(
          eq(housekeepingTasks.organizationId, ctx.organizationId),
          eq(housekeepingTasks.propertyId, propertyId)
        )
      : eq(housekeepingTasks.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(housekeepingTasks)
      .where(whereClause);

    const tasks = await db
      .select({
        id: housekeepingTasks.id,
        propertyId: housekeepingTasks.propertyId,
        roomNumber: rooms.roomNumber,
        bedCode: beds.bedCode,
        taskType: housekeepingTasks.taskType,
        status: housekeepingTasks.status,
        checklist: housekeepingTasks.checklist,
        lostItemsNote: housekeepingTasks.lostItemsNote,
        completedAt: housekeepingTasks.completedAt,
        createdAt: housekeepingTasks.createdAt,
      })
      .from(housekeepingTasks)
      .innerJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .leftJoin(beds, eq(housekeepingTasks.bedId, beds.id))
      .where(whereClause)
      .orderBy(desc(housekeepingTasks.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      tasks,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const completeSchema = z.object({
  taskId: z.string().uuid(),
  lostItemsNote: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = completeSchema.parse(await request.json());
    const task = await completeHousekeepingTurnover(
      db,
      ctx,
      body.taskId,
      body.lostItemsNote
    );
    return NextResponse.json({ task });
  } catch (error) {
    return handleApiError(error);
  }
}
