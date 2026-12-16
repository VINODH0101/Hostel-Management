import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  announcements,
  notificationOutbox,
  organizations,
  residents,
  users,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError, NotFoundError } from "@/lib/errors";
import {
  dispatchDirectResidentWhatsApp,
  optionalWhatsAppPhoneSchema,
  resolveAppBaseUrl,
  resolveWhatsAppAvailability,
} from "@/lib/notifications/whatsapp";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { hasPermission } from "@/lib/rbac/policies";
import {
  dispatchBulkRentDueReminders,
  dispatchOverdueReminders,
  publishAnnouncementAndNotify,
} from "@/lib/services/operations";
import { updateOrganizationWhatsAppSettings } from "@/lib/services/organization";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const { page, limit, offset } = parsePagination(url, 30, 100);
    const canPublishAnnouncements = hasPermission(ctx.activeRole, "announcement:manage");
    const canSendBulkRentReminders =
      canPublishAnnouncements || hasPermission(ctx.activeRole, "invoice:generate");
    const canManageWhatsApp = hasPermission(ctx.activeRole, "org:manage");

    const notificationWhereClause = canPublishAnnouncements
      ? eq(notificationOutbox.organizationId, ctx.organizationId)
      : and(
          eq(notificationOutbox.organizationId, ctx.organizationId),
          eq(notificationOutbox.recipientUserId, ctx.userId)
        );

    const [
      [orgRow],
      [annTotalRow],
      list,
      [notifTotalRow],
      rawNotifications,
    ] = await Promise.all([
      db
        .select({
          whatsappEnabled: organizations.whatsappEnabled,
          whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
          whatsappBusinessNumber: organizations.whatsappBusinessNumber,
        })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1),
      db
        .select({ value: count() })
        .from(announcements)
        .where(eq(announcements.organizationId, ctx.organizationId)),
      db
        .select()
        .from(announcements)
        .where(eq(announcements.organizationId, ctx.organizationId))
        .orderBy(desc(announcements.publishedAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ value: count() })
        .from(notificationOutbox)
        .where(notificationWhereClause),
      db
        .select({
          id: notificationOutbox.id,
          channel: notificationOutbox.channel,
          previewTitle: notificationOutbox.previewTitle,
          safeBody: notificationOutbox.safeBody,
          status: notificationOutbox.status,
          failureReason: notificationOutbox.failureReason,
          deliveryMetadata: notificationOutbox.deliveryMetadata,
          createdAt: notificationOutbox.createdAt,
          recipientName: users.fullName,
          recipientPhone: users.phone,
        })
        .from(notificationOutbox)
        .innerJoin(users, eq(notificationOutbox.recipientUserId, users.id))
        .where(notificationWhereClause)
        .orderBy(desc(notificationOutbox.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    const notifications = rawNotifications.map((item) => {
      const meta = item.deliveryMetadata as { manualWaUrl?: string } | null;
      return {
        id: item.id,
        channel: item.channel,
        previewTitle: item.previewTitle,
        safeBody: item.safeBody,
        status: item.status,
        failureReason: item.failureReason,
        createdAt: item.createdAt,
        recipientName: item.recipientName,
        recipientPhone: item.recipientPhone,
        manualWaUrl: meta?.manualWaUrl ?? null,
      };
    });

    const whatsappStatus = {
      ...resolveWhatsAppAvailability(orgRow ?? null),
      whatsappEnabled: orgRow?.whatsappEnabled ?? false,
      whatsappBusinessNumber: orgRow?.whatsappBusinessNumber ?? null,
    };

    return NextResponse.json({
      announcements: list,
      notifications,
      whatsappStatus,
      capabilities: {
        canPublishAnnouncements,
        canSendBulkRentReminders,
        canManageWhatsApp,
      },
      pagination: {
        announcements: buildPaginationMeta(page, limit, Number(annTotalRow?.value ?? 0)),
        notifications: buildPaginationMeta(page, limit, Number(notifTotalRow?.value ?? 0)),
      },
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
    sendWhatsApp: z.boolean().optional(),
    sendEmail: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("DISPATCH_OVERDUE_REMINDERS"),
    propertyId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("DISPATCH_BULK_RENT_REMINDERS"),
    propertyId: z.string().uuid().nullable().optional(),
    scope: z.enum(["ALL_UNPAID", "OVERDUE_ONLY"]).default("ALL_UNPAID"),
    invoiceIds: z.array(z.string().uuid()).max(250).optional(),
    includeEmail: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("LINK_WHATSAPP"),
    whatsappEnabled: z.boolean(),
    whatsappPhoneNumberId: z.string().max(120).nullable().optional(),
    whatsappBusinessNumber: z.string().max(32).nullable().optional(),
  }),
  z.object({
    action: z.literal("SEND_DIRECT_WHATSAPP"),
    residentId: z.string().uuid(),
    whatsappPhone: optionalWhatsAppPhoneSchema,
    sendToRegisteredPhone: z.boolean().optional(),
    messageText: z.string().min(2).max(1000),
  }),
]);

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = actionSchema.parse(await request.json());

    if (body.action === "PUBLISH_ANNOUNCEMENT") {
      const announcement = await publishAnnouncementAndNotify(db, ctx, {
        ...body,
        appBaseUrl: resolveAppBaseUrl(request),
      });
      return NextResponse.json({ announcement }, { status: 201 });
    }

    if (body.action === "LINK_WHATSAPP") {
      const settings = await updateOrganizationWhatsAppSettings(db, ctx, body);
      return NextResponse.json({
        whatsappSettings: settings,
        whatsappStatus: {
          ...resolveWhatsAppAvailability(settings),
          ...settings,
        },
      });
    }

    if (body.action === "SEND_DIRECT_WHATSAPP") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.id, body.residentId))
        .limit(1);
      if (!resident) throw new NotFoundError("Resident not found");

      requirePermission(ctx, "resident:write", {
        organizationId: resident.organizationId,
        propertyId: resident.primaryPropertyId,
      });

      const whatsappDispatch = await dispatchDirectResidentWhatsApp(db, {
        organizationId: resident.organizationId,
        residentId: resident.id,
        residentUserId: resident.userId,
        registeredPhone: resident.phone,
        whatsappPhone: body.whatsappPhone,
        sendToRegisteredPhone: body.sendToRegisteredPhone,
        messageText: body.messageText,
        whatsappOptIn: resident.whatsappOptIn,
        dedupSeed: crypto.randomUUID().slice(0, 8),
      });

      return NextResponse.json({ whatsappDispatch });
    }

    if (body.action === "DISPATCH_BULK_RENT_REMINDERS") {
      const result = await dispatchBulkRentDueReminders(db, ctx, {
        propertyId: body.propertyId ?? null,
        scope: body.scope,
        invoiceIds: body.invoiceIds,
        includeEmail: body.includeEmail,
        appBaseUrl: resolveAppBaseUrl(request),
      });
      return NextResponse.json(result);
    }

    const result = await dispatchOverdueReminders(db, ctx, body.propertyId);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
