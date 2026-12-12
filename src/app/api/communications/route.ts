import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { announcements, notificationOutbox } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import {
  dispatchOverdueReminders,
  publishAnnouncementAndNotify,
} from "@/lib/services/operations";

export async function GET() {
  try {
    const ctx = await requireAuth();
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const list = await db
      .select()
      .from(announcements)
      .where(eq(announcements.organizationId, ctx.organizationId))
      .orderBy(desc(announcements.publishedAt))
      .limit(30);

    const myNotifications = await db
      .select()
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.organizationId, ctx.organizationId),
          eq(notificationOutbox.recipientUserId, ctx.userId)
        )
      )
      .orderBy(desc(notificationOutbox.createdAt))
      .limit(30);

    return NextResponse.json({
      announcements: list,
      notifications: myNotifications,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("PUBLISH_ANNOUNCEMENT"),
    propertyId: z.string().uuid().nullable().optional(),
    targetRoles: z.array(z.string()).min(1),
    title: z.string().min(3).max(160),
    body: z.string().min(5).max(2000),
    isUrgent: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("DISPATCH_OVERDUE_REMINDERS"),
    propertyId: z.string().uuid(),
  }),
]);

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = actionSchema.parse(await request.json());

    if (body.action === "PUBLISH_ANNOUNCEMENT") {
      const announcement = await publishAnnouncementAndNotify(db, ctx, body);
      return NextResponse.json({ announcement }, { status: 201 });
    }

    const result = await dispatchOverdueReminders(db, ctx, body.propertyId);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
