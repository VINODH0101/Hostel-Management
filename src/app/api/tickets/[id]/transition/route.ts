import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  notifyTicketUpdateWhatsApp,
  resolveAppBaseUrl,
} from "@/lib/notifications/whatsapp";
import { transitionMaintenanceTicket } from "@/lib/services/operations";

const transitionSchema = z.object({
  nextStatus: z.enum([
    "ASSIGNED",
    "IN_PROGRESS",
    "RESOLVED",
    "CLOSED",
    "REOPENED",
  ]),
  assignedToUserId: z.string().uuid().nullable().optional(),
  comment: z.string().min(2).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = transitionSchema.parse(await request.json());
    const ticket = await transitionMaintenanceTicket(db, ctx, {
      ticketId: id,
      ...body,
    });
    await notifyTicketUpdateWhatsApp(
      db,
      resolveAppBaseUrl(request),
      ticket.id,
      body.nextStatus,
      body.comment
    ).catch(() => null);
    return NextResponse.json({ ticket });
  } catch (error) {
    return handleApiError(error);
  }
}
