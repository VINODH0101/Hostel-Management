import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  maintenanceTickets,
  residents,
  ticketEvents,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { createMaintenanceTicket } from "@/lib/services/operations";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    let tickets;
    let total = 0;

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) {
        return NextResponse.json({
          tickets: [],
          events: [],
          pagination: buildPaginationMeta(page, limit, 0),
        });
      }
      const whereClause = eq(maintenanceTickets.residentId, resident.id);
      const [totalRow] = await db
        .select({ value: count() })
        .from(maintenanceTickets)
        .where(whereClause);
      total = Number(totalRow?.value ?? 0);
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(whereClause)
        .orderBy(desc(maintenanceTickets.createdAt))
        .limit(limit)
        .offset(offset);
    } else if (ctx.activeRole === "MAINTENANCE_STAFF") {
      requirePermission(ctx, "ticket:read_assigned", {
        organizationId: ctx.organizationId,
      });
      if (!ctx.organizationId) throw new AppError("Organization required", 400);
      const whereClause = and(
        eq(maintenanceTickets.organizationId, ctx.organizationId),
        eq(maintenanceTickets.assignedToUserId, ctx.userId)
      );
      const [totalRow] = await db
        .select({ value: count() })
        .from(maintenanceTickets)
        .where(whereClause);
      total = Number(totalRow?.value ?? 0);
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(whereClause)
        .orderBy(desc(maintenanceTickets.createdAt))
        .limit(limit)
        .offset(offset);
    } else {
      requirePermission(ctx, "ticket:read_all", {
        organizationId: ctx.organizationId,
        propertyId,
      });
      if (!ctx.organizationId) throw new AppError("Organization required", 400);
      const whereClause = propertyId
        ? and(
            eq(maintenanceTickets.organizationId, ctx.organizationId),
            eq(maintenanceTickets.propertyId, propertyId)
          )
        : eq(maintenanceTickets.organizationId, ctx.organizationId);
      const [totalRow] = await db
        .select({ value: count() })
        .from(maintenanceTickets)
        .where(whereClause);
      total = Number(totalRow?.value ?? 0);
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(whereClause)
        .orderBy(desc(maintenanceTickets.createdAt))
        .limit(limit)
        .offset(offset);
    }

    const ticketIds = tickets.map((t) => t.id);
    const events =
      ticketIds.length > 0
        ? await db
            .select()
            .from(ticketEvents)
            .where(inArray(ticketEvents.ticketId, ticketIds))
            .orderBy(desc(ticketEvents.createdAt))
        : [];

    return NextResponse.json({
      tickets,
      events,
      pagination: buildPaginationMeta(page, limit, total),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createTicketSchema = z.object({
  propertyId: z.string().uuid(),
  roomId: z.string().uuid().nullable().optional(),
  residentId: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(2).max(50),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "EMERGENCY"]),
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().min(2).max(1500),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createTicketSchema.parse(await request.json());
    const ticket = await createMaintenanceTicket(db, ctx, body);
    return NextResponse.json({ ticket }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
