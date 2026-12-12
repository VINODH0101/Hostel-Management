import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  maintenanceTickets,
  residents,
  ticketEvents,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { createMaintenanceTicket } from "@/lib/services/operations";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");

    let tickets;
    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) return NextResponse.json({ tickets: [], events: [] });
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(eq(maintenanceTickets.residentId, resident.id))
        .orderBy(desc(maintenanceTickets.createdAt));
    } else if (ctx.activeRole === "MAINTENANCE_STAFF") {
      requirePermission(ctx, "ticket:read_assigned", {
        organizationId: ctx.organizationId,
      });
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(eq(maintenanceTickets.assignedToUserId, ctx.userId))
        .orderBy(desc(maintenanceTickets.createdAt));
    } else {
      requirePermission(ctx, "ticket:read_all", {
        organizationId: ctx.organizationId,
        propertyId,
      });
      if (!ctx.organizationId) throw new AppError("Organization required", 400);
      tickets = await db
        .select()
        .from(maintenanceTickets)
        .where(
          propertyId
            ? and(
                eq(maintenanceTickets.organizationId, ctx.organizationId),
                eq(maintenanceTickets.propertyId, propertyId)
              )
            : eq(maintenanceTickets.organizationId, ctx.organizationId)
        )
        .orderBy(desc(maintenanceTickets.createdAt));
    }

    const events = await db
      .select()
      .from(ticketEvents)
      .orderBy(desc(ticketEvents.createdAt));

    return NextResponse.json({ tickets, events });
  } catch (error) {
    return handleApiError(error);
  }
}

const createTicketSchema = z.object({
  propertyId: z.string().uuid(),
  roomId: z.string().uuid().nullable().optional(),
  residentId: z.string().uuid().nullable().optional(),
  category: z.string().min(2).max(50),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "EMERGENCY"]),
  title: z.string().min(3).max(150),
  description: z.string().min(5).max(1500),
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
