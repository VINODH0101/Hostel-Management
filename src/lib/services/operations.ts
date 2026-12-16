import { and, eq, inArray, isNull, lt, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  announcements,
  beds,
  checkoutNotices,
  invoices,
  ledgerEntries,
  maintenanceTickets,
  notificationOutbox,
  organizations,
  payments,
  properties,
  reservationHolds,
  residents,
  roleAssignments,
  rooms,
  stays,
  ticketEvents,
  users,
  utilityMeterReadings,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { buildSignedDocumentUrls } from "@/lib/auth/document-token";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import {
  formatDateIN,
  getZonedDateKey,
  getZonedMonthBounds,
  inclusiveDayCount,
} from "@/lib/date";
import { getEnv } from "@/lib/env";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { formatINR, splitAmountByWeights } from "@/lib/money";
import { hasPermission } from "@/lib/rbac/policies";
import {
  sendNoticeNotificationEmail,
  sendRentDueEmail,
} from "@/lib/notifications/email";
import {
  deliverResidentAlertToPhone,
  normalizeWhatsAppPhone,
  runInBatches,
  sendWhatsAppWithFallback,
  type WhatsAppReadyBatchItem,
} from "@/lib/notifications/whatsapp";
import { generateReferenceCode } from "@/lib/utils";
import { getPropertyOccupancySummary } from "./beds";

function computeSlaHours(priority: "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY"): number {
  switch (priority) {
    case "EMERGENCY":
      return 2;
    case "HIGH":
      return 12;
    case "MEDIUM":
      return 48;
    case "LOW":
      return 72;
  }
}

export async function createMaintenanceTicket(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    roomId?: string | null;
    residentId?: string | null;
    category: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY";
    title: string;
    description: string;
    photoKeys?: string[];
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  let resolvedResidentId = input.residentId ?? null;

  if (ctx.activeRole === "RESIDENT") {
    requirePermission(ctx, "ticket:create");
    const [resident] = await dbClient
      .select()
      .from(residents)
      .where(
        and(
          eq(residents.userId, ctx.userId),
          eq(residents.organizationId, property.organizationId)
        )
      )
      .limit(1);

    if (!resident) {
      throw new ForbiddenError("Resident profile not found for this organization");
    }

    const [activeStay] = await dbClient
      .select()
      .from(stays)
      .where(and(eq(stays.residentId, resident.id), eq(stays.status, "ACTIVE")))
      .limit(1);

    const allowedPropertyId = activeStay?.propertyId ?? resident.primaryPropertyId;
    if (allowedPropertyId !== property.id) {
      throw new ForbiddenError(
        "Residents can only log maintenance tickets for their active property"
      );
    }

    if (input.residentId && input.residentId !== resident.id) {
      throw new ForbiddenError("Cannot log tickets on behalf of another resident");
    }

    resolvedResidentId = resident.id;
  } else {
    requirePermission(ctx, "ticket:create", {
      organizationId: property.organizationId,
      propertyId: property.id,
    });
  }

  if (input.roomId) {
    const [room] = await dbClient
      .select()
      .from(rooms)
      .where(eq(rooms.id, input.roomId))
      .limit(1);
    if (!room || room.propertyId !== property.id) {
      throw new ForbiddenError("Selected room does not belong to this property");
    }
  }

  const now = new Date();
  const slaDueAt = new Date(
    now.getTime() + computeSlaHours(input.priority) * 3600 * 1000
  );

  return dbClient.transaction(async (tx) => {
    const [ticket] = await tx
      .insert(maintenanceTickets)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        roomId: input.roomId ?? null,
        residentId: resolvedResidentId,
        ticketCode: generateReferenceCode("TKT"),
        category: input.category,
        priority: input.priority,
        status: "OPEN",
        title: input.title,
        description: input.description,
        photoKeys: input.photoKeys ?? [],
        slaDueAt,
        createdByUserId: ctx.userId,
      })
      .returning();

    await tx.insert(ticketEvents).values({
      ticketId: ticket!.id,
      actorUserId: ctx.userId,
      fromStatus: null,
      toStatus: "OPEN",
      comment: `Ticket logged (${input.priority})`,
    });

    // Emergency issues route immediately to property admins/wardens
    if (input.priority === "EMERGENCY") {
      const managers = await tx
        .select()
        .from(roleAssignments)
        .where(
          and(
            eq(roleAssignments.organizationId, property.organizationId),
            eq(roleAssignments.isActive, true),
            inArray(roleAssignments.role, [
              "HOSTEL_OWNER",
              "HOSTEL_ADMIN",
              "WARDEN",
            ])
          )
        );

      const seenUsers = new Set<string>();
      for (const m of managers) {
        if (seenUsers.has(m.userId)) continue;
        seenUsers.add(m.userId);
        await tx
          .insert(notificationOutbox)
          .values({
            organizationId: property.organizationId,
            recipientUserId: m.userId,
            channel: "IN_APP",
            dedupKey: `EMERGENCY_TKT:${ticket!.id}:${m.userId}`,
            previewTitle: `Emergency Maintenance Alert (${property.code})`,
            safeBody: `${ticket!.ticketCode}: ${ticket!.title} requires immediate attention.`,
            status: "SENT",
          })
          .onConflictDoNothing();
      }
    }

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "MAINTENANCE_TICKET_CREATED",
      entityType: "MaintenanceTicket",
      entityId: ticket!.id,
      afterSafe: { priority: input.priority, ticketCode: ticket!.ticketCode },
    });

    return ticket!;
  });
}

export async function transitionMaintenanceTicket(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    ticketId: string;
    nextStatus: "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "REOPENED";
    assignedToUserId?: string | null;
    comment: string;
  }
) {
  const [ticket] = await dbClient
    .select()
    .from(maintenanceTickets)
    .where(eq(maintenanceTickets.id, input.ticketId))
    .limit(1);
  if (!ticket) throw new NotFoundError("Maintenance ticket not found");

  if (ctx.activeRole === "RESIDENT") {
    const [resident] = await dbClient
      .select()
      .from(residents)
      .where(
        and(
          eq(residents.userId, ctx.userId),
          eq(residents.id, ticket.residentId ?? "")
        )
      )
      .limit(1);
    if (!resident) {
      throw new ForbiddenError("Cannot update another resident's ticket");
    }
    if (input.nextStatus !== "REOPENED" && input.nextStatus !== "CLOSED") {
      throw new ForbiddenError("Residents can only confirm closure or reopen resolved tickets");
    }
    if (ticket.status !== "RESOLVED") {
      throw new ForbiddenError(
        "Residents can only close or reopen tickets after staff marks them RESOLVED"
      );
    }
  } else {
    requirePermission(ctx, "ticket:manage", {
      organizationId: ticket.organizationId,
      propertyId: ticket.propertyId,
    });

    if (
      ctx.activeRole === "MAINTENANCE_STAFF" &&
      ticket.assignedToUserId !== ctx.userId
    ) {
      throw new ForbiddenError("Maintenance staff can only update tickets assigned to them");
    }
  }

  return dbClient.transaction(async (tx) => {
    const now = new Date();
    const [updated] = await tx
      .update(maintenanceTickets)
      .set({
        status: input.nextStatus,
        assignedToUserId:
          input.assignedToUserId !== undefined
            ? input.assignedToUserId
            : ticket.assignedToUserId,
        resolvedAt: input.nextStatus === "RESOLVED" ? now : ticket.resolvedAt,
        closedAt: input.nextStatus === "CLOSED" ? now : ticket.closedAt,
        reopenedCount:
          input.nextStatus === "REOPENED"
            ? ticket.reopenedCount + 1
            : ticket.reopenedCount,
      })
      .where(eq(maintenanceTickets.id, ticket.id))
      .returning();

    // Immutable ticket history preserved on close/reopen
    await tx.insert(ticketEvents).values({
      ticketId: ticket.id,
      actorUserId: ctx.userId,
      fromStatus: ticket.status,
      toStatus: input.nextStatus,
      comment: input.comment,
    });

    return updated!;
  });
}

export async function publishAnnouncementAndNotify(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId?: string | null;
    targetRoles: string[];
    title: string;
    body: string;
    isUrgent?: boolean;
    sendWhatsApp?: boolean;
    sendEmail?: boolean;
    appBaseUrl?: string;
  }
) {
  requirePermission(ctx, "announcement:manage", {
    organizationId: ctx.organizationId,
    propertyId: input.propertyId ?? null,
  });
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  const created = await dbClient.transaction(async (tx) => {
    const [announcement] = await tx
      .insert(announcements)
      .values({
        organizationId: ctx.organizationId!,
        propertyId: input.propertyId ?? null,
        targetRoles: input.targetRoles,
        title: input.title,
        body: input.body,
        isUrgent: input.isUrgent ?? false,
        createdByUserId: ctx.userId,
      })
      .returning();

    const assignments = await tx
      .select()
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.organizationId, ctx.organizationId!),
          eq(roleAssignments.isActive, true)
        )
      );

    const recipients = new Set<string>();
    const recipientRoleMap = new Map<string, string>();
    for (const a of assignments) {
      if (input.propertyId && a.propertyId && a.propertyId !== input.propertyId) {
        continue;
      }
      if (
        !input.targetRoles.includes("ALL") &&
        !input.targetRoles.includes(a.role)
      ) {
        continue;
      }
      recipients.add(a.userId);
      if (!recipientRoleMap.has(a.userId)) {
        recipientRoleMap.set(a.userId, a.role);
      }
    }

    if (!input.sendWhatsApp) {
      for (const userId of recipients) {
        await tx
          .insert(notificationOutbox)
          .values({
            organizationId: ctx.organizationId!,
            recipientUserId: userId,
            channel: "IN_APP",
            dedupKey: `ANNOUNCE:${announcement!.id}:${userId}`,
            previewTitle: input.isUrgent ? `Urgent Notice` : `Hostel Notice`,
            safeBody: input.title,
            status: "SENT",
          })
          .onConflictDoNothing();
      }
    }

    return {
      announcement: announcement!,
      recipients: Array.from(recipients),
      recipientRoleMap,
    };
  });

  const needsWhatsApp = Boolean(input.sendWhatsApp);
  const needsEmail = input.sendEmail !== false;

  if (!needsWhatsApp && !needsEmail) {
    return created.announcement;
  }

  const includesResidents =
    input.targetRoles.includes("ALL") || input.targetRoles.includes("RESIDENT");

  const [[org], [propRow], residentRows, userRows, noLoginResidents] =
    await Promise.all([
      needsWhatsApp
        ? dbClient
            .select({
              whatsappEnabled: organizations.whatsappEnabled,
              whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
              whatsappBusinessNumber: organizations.whatsappBusinessNumber,
            })
            .from(organizations)
            .where(eq(organizations.id, ctx.organizationId!))
            .limit(1)
        : Promise.resolve([]),
      input.propertyId
        ? dbClient
            .select({ name: properties.name })
            .from(properties)
            .where(eq(properties.id, input.propertyId))
            .limit(1)
        : Promise.resolve([]),
      needsWhatsApp && created.recipients.length > 0
        ? dbClient
            .select({
              userId: residents.userId,
              fullName: residents.fullName,
              phone: residents.phone,
              whatsappOptIn: residents.whatsappOptIn,
            })
            .from(residents)
            .where(
              and(
                eq(residents.organizationId, ctx.organizationId!),
                inArray(residents.userId, created.recipients)
              )
            )
        : Promise.resolve([]),
      created.recipients.length > 0
        ? dbClient
            .select({
              id: users.id,
              fullName: users.fullName,
              email: users.email,
              phone: users.phone,
              isActive: users.isActive,
            })
            .from(users)
            .where(inArray(users.id, created.recipients))
        : Promise.resolve([]),
      includesResidents
        ? dbClient
            .select({
              id: residents.id,
              fullName: residents.fullName,
              phone: residents.phone,
              email: residents.email,
              onboardingToken: residents.onboardingToken,
              onboardingStatus: residents.onboardingStatus,
              whatsappOptIn: residents.whatsappOptIn,
            })
            .from(residents)
            .where(
              and(
                eq(residents.organizationId, ctx.organizationId!),
                isNull(residents.userId),
                input.propertyId
                  ? eq(residents.primaryPropertyId, input.propertyId)
                  : undefined
              )
            )
        : Promise.resolve([]),
    ]);

  const userById = new Map(userRows.map((u) => [u.id, u]));
  const scopeName = propRow?.name ?? "Hostel Management";

  let whatsappStats:
    | {
        totalTargeted: number;
        whatsappSentCount: number;
        fallbackInAppCount: number;
        skippedOptOutCount: number;
        invalidPhoneCount: number;
        whatsappReadyLinks: WhatsAppReadyBatchItem[];
      }
    | undefined;

  if (needsWhatsApp) {
    const residentByUser = new Map<
      string,
      { fullName: string; phone: string | null; whatsappOptIn: boolean }
    >();
    for (const row of residentRows) {
      if (row.userId) {
        residentByUser.set(row.userId, {
          fullName: row.fullName,
          phone: row.phone,
          whatsappOptIn: row.whatsappOptIn,
        });
      }
    }

    const fullNoticeText = `${input.isUrgent ? "URGENT NOTICE" : "Notice"} (${scopeName}): ${input.title}\n\n${input.body}`;
    const noticeTemplateName = getEnv().WHATSAPP_NOTICE_TEMPLATE_NAME?.trim() || null;

    let whatsappSentCount = 0;
    let fallbackInAppCount = 0;
    let skippedOptOutCount = 0;
    let invalidPhoneCount = 0;
    const whatsappReadyLinks: WhatsAppReadyBatchItem[] = [];

    await runInBatches(created.recipients, 5, async (userId) => {
      const residentInfo = residentByUser.get(userId);
      const userInfo = userById.get(userId);
      const effectivePhone = residentInfo?.phone ?? userInfo?.phone ?? null;
      const effectiveOptIn = residentInfo ? residentInfo.whatsappOptIn : true;
      const recipientName = residentInfo?.fullName ?? userInfo?.fullName ?? "Recipient";
      const validPhone = normalizeWhatsAppPhone(effectivePhone);

      if (validPhone && effectivePhone) {
        const res = await sendWhatsAppWithFallback(dbClient, {
          organizationId: ctx.organizationId!,
          recipientUserId: userId,
          recipientPhone: effectivePhone,
          whatsappOptIn: effectiveOptIn,
          dedupKey: `ANNOUNCE:${created.announcement.id}:${userId}`,
          previewTitle: input.isUrgent ? "Urgent Notice" : "Hostel Notice",
          safeBody: input.title,
          whatsappTextOverride: fullNoticeText,
          whatsappTemplate: noticeTemplateName
            ? {
                name: noticeTemplateName,
                bodyParams: [scopeName, input.title, input.body],
              }
            : null,
          orgWhatsApp: org ?? null,
        });
        if (res.deliveredVia === "WHATSAPP") whatsappSentCount++;
        else if (res.deliveredVia === "IN_APP_FALLBACK") {
          fallbackInAppCount++;
          if (effectiveOptIn === false) skippedOptOutCount++;
        }
        if (res.manualWaUrl) {
          whatsappReadyLinks.push({
            residentName: recipientName,
            phone: effectivePhone,
            messageText: fullNoticeText,
            manualWaUrl: res.manualWaUrl,
            deliveredVia: res.deliveredVia,
            reason: res.fallbackReason,
          });
        }
      } else {
        invalidPhoneCount++;
        await dbClient
          .insert(notificationOutbox)
          .values({
            organizationId: ctx.organizationId!,
            recipientUserId: userId,
            channel: "IN_APP",
            dedupKey: `ANNOUNCE:${created.announcement.id}:${userId}`,
            previewTitle: input.isUrgent ? `Urgent Notice` : `Hostel Notice`,
            safeBody: input.title,
            status: "FALLBACK_IN_APP",
            failureReason: "Recipient has no valid WhatsApp phone on file; delivered via in-app notice",
          })
          .onConflictDoNothing();
        fallbackInAppCount++;
      }
    });

    await runInBatches(noLoginResidents, 5, async (r) => {
      if (r.whatsappOptIn === false) {
        skippedOptOutCount++;
        return;
      }
      const validPhone = normalizeWhatsAppPhone(r.phone);
      if (!validPhone) {
        invalidPhoneCount++;
        return;
      }
      const res = await deliverResidentAlertToPhone(dbClient, {
        organizationId: ctx.organizationId!,
        residentUserId: null,
        phone: r.phone,
        whatsappOptIn: r.whatsappOptIn,
        dedupKey: `ANNOUNCE_RES:${created.announcement.id}:${r.id}`,
        previewTitle: input.isUrgent ? "Urgent Notice" : "Hostel Notice",
        safeBody: input.title,
        whatsappText: fullNoticeText,
        whatsappTemplate: noticeTemplateName
          ? {
              name: noticeTemplateName,
              bodyParams: [scopeName, input.title, input.body],
            }
          : null,
        orgWhatsApp: org ?? null,
      });

      if (res.deliveredVia === "WHATSAPP") {
        whatsappSentCount++;
      } else {
        fallbackInAppCount++;
      }
      if (res.manualWaUrl) {
        whatsappReadyLinks.push({
          residentId: r.id,
          residentName: r.fullName,
          phone: r.phone,
          email: r.email,
          messageText: fullNoticeText,
          manualWaUrl: res.manualWaUrl,
          deliveredVia: res.deliveredVia,
          reason: res.fallbackReason,
        });
      }
    });

    whatsappStats = {
      totalTargeted: created.recipients.length + noLoginResidents.length,
      whatsappSentCount,
      fallbackInAppCount,
      skippedOptOutCount,
      invalidPhoneCount,
      whatsappReadyLinks,
    };
  }

  let emailStats: { totalWithEmail: number; emailSentCount: number } | undefined;
  if (needsEmail) {
    const cleanBase = (input.appBaseUrl ?? getEnv().NEXT_PUBLIC_APP_URL).replace(/\/+$/, "");
    const emailTargets = new Map<
      string,
      { email: string; fullName: string; viewUrl: string }
    >();

    for (const userId of created.recipients) {
      const user = userById.get(userId);
      if (!user?.isActive || !user.email) continue;
      const normalized = user.email.trim().toLowerCase();
      if (!normalized || emailTargets.has(normalized)) continue;
      const role = created.recipientRoleMap.get(userId);
      const portalPath =
        role === "RESIDENT"
          ? "/portal"
          : role === "PARENT_GUARDIAN"
            ? "/guardian"
            : "/communications";
      emailTargets.set(normalized, {
        email: user.email,
        fullName: user.fullName,
        viewUrl: `${cleanBase}${portalPath}`,
      });
    }

    for (const r of noLoginResidents) {
      if (!r.email) continue;
      const normalized = r.email.trim().toLowerCase();
      if (!normalized || emailTargets.has(normalized)) continue;
      const viewPath =
        r.onboardingToken && r.onboardingStatus !== "VERIFIED"
          ? `/onboarding/${r.onboardingToken}`
          : "/portal";
      emailTargets.set(normalized, {
        email: r.email,
        fullName: r.fullName,
        viewUrl: `${cleanBase}${viewPath}`,
      });
    }

    let emailSentCount = 0;
    await runInBatches(Array.from(emailTargets.values()), 5, async (target) => {
      const res = await sendNoticeNotificationEmail({
        to: target.email,
        fullName: target.fullName,
        propertyName: scopeName,
        title: input.title,
        body: input.body,
        isUrgent: Boolean(input.isUrgent),
        viewUrl: target.viewUrl,
      }).catch(() => ({ sent: false }));
      if (res.sent) emailSentCount++;
    });

    emailStats = {
      totalWithEmail: emailTargets.size,
      emailSentCount,
    };
  }

  return {
    ...created.announcement,
    ...(whatsappStats ? { whatsappStats } : {}),
    ...(emailStats ? { emailStats } : {}),
  };
}

export async function dispatchBulkRentDueReminders(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId?: string | null;
    scope?: "ALL_UNPAID" | "OVERDUE_ONLY";
    invoiceIds?: string[];
    includeEmail?: boolean;
    appBaseUrl?: string;
    eventDate?: Date;
  }
) {
  if (!ctx.organizationId) throw new AppError("Organization required", 400);

  const scope = input.scope ?? "ALL_UNPAID";
  const eventDate = input.eventDate ?? new Date();
  const canSendBulkReminders =
    hasPermission(ctx.activeRole, "announcement:manage") ||
    hasPermission(ctx.activeRole, "invoice:generate");

  if (!canSendBulkReminders) {
    throw new ForbiddenError("Not authorized to dispatch bulk rent reminders");
  }

  let targetOrgId = ctx.organizationId;
  if (input.propertyId) {
    const [property] = await dbClient
      .select()
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);
    if (!property) throw new NotFoundError("Property not found");
    if (ctx.activeRole !== "PLATFORM_SUPER_ADMIN" && property.organizationId !== ctx.organizationId) {
      throw new ForbiddenError("Cross-organization property reminder denied");
    }
    if (ctx.propertyId && ctx.propertyId !== property.id) {
      throw new ForbiddenError("Cross-property reminder denied");
    }
    targetOrgId = property.organizationId;
  }

  const effectivePropertyId = ctx.propertyId ?? input.propertyId ?? null;

  const [org] = await dbClient
    .select({
      whatsappEnabled: organizations.whatsappEnabled,
      whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
      whatsappBusinessNumber: organizations.whatsappBusinessNumber,
    })
    .from(organizations)
    .where(eq(organizations.id, targetOrgId))
    .limit(1);

  const invoiceFilters = [
    eq(invoices.organizationId, targetOrgId),
    inArray(invoices.status, ["ISSUED", "PARTIAL"]),
  ];
  if (effectivePropertyId) {
    invoiceFilters.push(eq(invoices.propertyId, effectivePropertyId));
  }
  if (scope === "OVERDUE_ONLY") {
    invoiceFilters.push(lt(invoices.dueDate, eventDate));
  }
  if (input.invoiceIds && input.invoiceIds.length > 0) {
    invoiceFilters.push(inArray(invoices.id, input.invoiceIds));
  }

  const candidateRows = await dbClient
    .select({
      invoiceId: invoices.id,
      organizationId: invoices.organizationId,
      invoiceNumber: invoices.invoiceNumber,
      cycleKey: invoices.cycleKey,
      totalPaise: invoices.totalPaise,
      paidPaise: invoices.paidPaise,
      dueDate: invoices.dueDate,
      residentId: residents.id,
      residentUserId: residents.userId,
      residentName: residents.fullName,
      phone: residents.phone,
      email: residents.email,
      userEmail: users.email,
      whatsappOptIn: residents.whatsappOptIn,
      onboardingToken: residents.onboardingToken,
      onboardingStatus: residents.onboardingStatus,
      propertyName: properties.name,
      propertyTimezone: properties.timezone,
    })
    .from(invoices)
    .innerJoin(residents, eq(invoices.residentId, residents.id))
    .leftJoin(users, eq(residents.userId, users.id))
    .innerJoin(properties, eq(invoices.propertyId, properties.id))
    .where(and(...invoiceFilters));

  const unpaidRows = candidateRows.filter((r) => r.totalPaise - r.paidPaise > 0);

  const env = getEnv();
  const cleanBase = (input.appBaseUrl ?? env.NEXT_PUBLIC_APP_URL).replace(/\/$/, "");
  const rentTemplateName = env.WHATSAPP_RENT_TEMPLATE_NAME?.trim() || null;
  const merchantUpiVpa = env.MERCHANT_UPI_VPA?.trim() || null;

  let sentCount = 0;
  let deduplicatedCount = 0;
  let whatsappSentCount = 0;
  let fallbackInAppCount = 0;
  let emailSentCount = 0;
  let skippedOptOutCount = 0;
  const whatsappReadyLinks: WhatsAppReadyBatchItem[] = [];

  await runInBatches(unpaidRows, 5, async (row) => {
    const duePaise = Math.max(0, row.totalPaise - row.paidPaise);
    const amountFormatted = formatINR(duePaise);
    const dueDateFormatted = formatDateIN(row.dueDate);
    const isOverdue = row.dueDate.getTime() < eventDate.getTime();
    const dateKey = getZonedDateKey(eventDate, row.propertyTimezone);
    const dedupPrefix =
      scope === "OVERDUE_ONLY" ? "OVERDUE_REMINDER" : "RENT_DUE_REMINDER";
    const dedupKey = `${dedupPrefix}:${row.invoiceId}:${dateKey}`;

    const actionLink = row.residentUserId
      ? `${cleanBase}/portal`
      : row.onboardingToken && row.onboardingStatus !== "VERIFIED"
        ? `${cleanBase}/onboarding/${row.onboardingToken}`
        : `${cleanBase}/portal`;

    const pdfUrls = await buildSignedDocumentUrls(
      cleanBase,
      "INVOICE",
      row.invoiceId,
      row.organizationId
    );
    const recipientEmail = row.email ?? row.userEmail;
    const statusLine = isOverdue ? "Overdue Payment Reminder" : "Monthly Rent Due Reminder";
    const upiHint = merchantUpiVpa ? `\nMerchant UPI ID: ${merchantUpiVpa}` : "";
    const whatsappText = `${statusLine} — ${row.propertyName}\n\nHello ${row.residentName}, invoice ${row.invoiceNumber} (${row.cycleKey}) has a pending balance of ${amountFormatted} (${isOverdue ? "was due" : "due by"} ${dueDateFormatted}).\n\nView Invoice PDF:\n${pdfUrls.viewUrl}\n\nPay online via UPI & download receipt:\n${actionLink}${upiHint}\n\nPlease ignore if already paid.`;

    const templatePayload = rentTemplateName
      ? {
          name: rentTemplateName,
          bodyParams: [
            row.residentName,
            row.propertyName,
            amountFormatted,
            row.cycleKey,
            dueDateFormatted,
            actionLink,
          ],
        }
      : null;

    if (row.whatsappOptIn === false) {
      skippedOptOutCount++;
    }

    if (row.residentUserId) {
      const dispatch = await sendWhatsAppWithFallback(dbClient, {
        organizationId: targetOrgId,
        recipientUserId: row.residentUserId,
        recipientPhone: row.phone,
        whatsappOptIn: row.whatsappOptIn,
        dedupKey,
        previewTitle: isOverdue
          ? "Payment reminder from accommodation office"
          : `Rent due reminder (${row.cycleKey})`,
        safeBody: `Invoice ${row.invoiceNumber} has a pending balance of ${amountFormatted}. Please check your resident portal for details.`,
        whatsappTextOverride: whatsappText,
        whatsappTemplate: templatePayload,
        previewUrl: true,
        orgWhatsApp: org ?? null,
      });

      if (dispatch.deliveredVia === "DEDUPLICATED") {
        deduplicatedCount++;
        return;
      }

      sentCount++;
      if (dispatch.deliveredVia === "WHATSAPP") {
        whatsappSentCount++;
      } else if (dispatch.deliveredVia === "IN_APP_FALLBACK") {
        fallbackInAppCount++;
      }

      if (dispatch.manualWaUrl) {
        whatsappReadyLinks.push({
          residentId: row.residentId,
          invoiceId: row.invoiceId,
          residentName: row.residentName,
          phone: row.phone,
          email: recipientEmail,
          invoiceNumber: row.invoiceNumber,
          amountFormatted,
          dueDateFormatted,
          isOverdue,
          messageText: whatsappText,
          manualWaUrl: dispatch.manualWaUrl,
          deliveredVia: dispatch.deliveredVia,
          reason: dispatch.fallbackReason,
        });
      }
    } else {
      const res = await deliverResidentAlertToPhone(dbClient, {
        organizationId: targetOrgId,
        residentUserId: null,
        phone: row.phone,
        whatsappOptIn: row.whatsappOptIn,
        dedupKey,
        previewTitle: statusLine,
        safeBody: `Invoice ${row.invoiceNumber} has a pending balance of ${amountFormatted}.`,
        whatsappText,
        whatsappTemplate: templatePayload,
        previewUrl: true,
        orgWhatsApp: org ?? null,
      });

      if (res.deliveredVia !== "SKIPPED_NO_CONSENT") {
        sentCount++;
      }
      if (res.deliveredVia === "WHATSAPP") {
        whatsappSentCount++;
      } else if (res.deliveredVia !== "SKIPPED_NO_CONSENT") {
        fallbackInAppCount++;
      }

      if (res.manualWaUrl) {
        whatsappReadyLinks.push({
          residentId: row.residentId,
          invoiceId: row.invoiceId,
          residentName: row.residentName,
          phone: row.phone,
          email: recipientEmail,
          invoiceNumber: row.invoiceNumber,
          amountFormatted,
          dueDateFormatted,
          isOverdue,
          messageText: whatsappText,
          manualWaUrl: res.manualWaUrl,
          deliveredVia: res.deliveredVia,
          reason: res.fallbackReason,
        });
      }
    }

    if (input.includeEmail && recipientEmail) {
      const emailRes = await sendRentDueEmail({
        to: recipientEmail,
        fullName: row.residentName,
        propertyName: row.propertyName,
        invoiceNumber: row.invoiceNumber,
        cycleKey: row.cycleKey,
        dueAmountFormatted: amountFormatted,
        dueDateFormatted,
        actionUrl: actionLink,
        viewPdfUrl: pdfUrls.viewUrl,
        downloadPdfUrl: pdfUrls.downloadUrl,
        isOverdue,
      });
      if (emailRes.sent) emailSentCount++;
    }
  });

  return {
    sentCount,
    deduplicatedCount,
    totalOverdue: unpaidRows.length,
    totalMatched: unpaidRows.length,
    whatsappSentCount,
    fallbackInAppCount,
    emailSentCount,
    skippedOptOutCount,
    whatsappReadyLinks,
  };
}

export async function dispatchOverdueReminders(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId: string,
  eventDate = new Date()
) {
  return dispatchBulkRentDueReminders(dbClient, ctx, {
    propertyId,
    scope: "OVERDUE_ONLY",
    eventDate,
  });
}

export async function recordMeterReadingAndSplitBill(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    roomId: string;
    utilityType: "ELECTRICITY" | "WATER" | "GAS";
    billingPeriodKey: string;
    previousReading: number;
    currentReading: number;
    isMeterReset?: boolean;
    resetNote?: string;
    ratePerUnitPaise: number;
    photoStorageKey?: string;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "utility:manage", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  if (input.currentReading < 0 || input.previousReading < 0) {
    throw new AppError("Meter readings cannot be negative", 422);
  }

  let unitsConsumed = input.currentReading - input.previousReading;
  if (unitsConsumed < 0) {
    if (!input.isMeterReset || !input.resetNote?.trim()) {
      throw new AppError(
        "Current reading is less than previous reading. Mark isMeterReset with a documented reset note if the meter rolled over or was replaced.",
        422
      );
    }
    unitsConsumed = input.currentReading;
  }

  const totalChargePaise = unitsConsumed * input.ratePerUnitPaise;

  return dbClient.transaction(async (tx) => {
    const [reading] = await tx
      .insert(utilityMeterReadings)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        roomId: input.roomId,
        utilityType: input.utilityType,
        billingPeriodKey: input.billingPeriodKey,
        previousReading: input.previousReading,
        currentReading: input.currentReading,
        isMeterReset: input.isMeterReset ?? false,
        resetNote: input.resetNote ?? null,
        unitsConsumed,
        ratePerUnitPaise: input.ratePerUnitPaise,
        totalChargePaise,
        photoStorageKey: input.photoStorageKey ?? null,
        billedAt: new Date(),
        recordedByUserId: ctx.userId,
      })
      .returning();

    // Find active stays in this room to split charges fairly by active days
    const roomBeds = await tx
      .select()
      .from(beds)
      .where(eq(beds.roomId, input.roomId));
    const bedIds = roomBeds.map((b) => b.id);

    const activeStays =
      bedIds.length > 0
        ? await tx
            .select()
            .from(stays)
            .where(and(inArray(stays.bedId, bedIds), eq(stays.status, "ACTIVE")))
        : [];

    const allocations: Array<{ residentId: string; stayId: string; sharePaise: number }> = [];

    if (activeStays.length > 0 && totalChargePaise > 0) {
      const [yrStr, moStr] = input.billingPeriodKey.split("-");
      const yr = Number(yrStr) || new Date().getUTCFullYear();
      const mo = Number(moStr) || new Date().getUTCMonth() + 1;
      const { periodStart, periodEnd } = getZonedMonthBounds(yr, mo, property.timezone);

      const weights = activeStays.map((s) => {
        const effStart = s.billingStartDate > periodStart ? s.billingStartDate : periodStart;
        return Math.max(1, inclusiveDayCount(effStart, periodEnd, property.timezone));
      });

      const shares = splitAmountByWeights(totalChargePaise, weights);

      for (let i = 0; i < activeStays.length; i++) {
        const stay = activeStays[i]!;
        const sharePaise = shares[i] ?? 0;
        if (sharePaise <= 0) continue;

        await tx.insert(ledgerEntries).values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: stay.residentId,
          stayId: stay.id,
          accountType: "RECEIVABLE",
          direction: "DEBIT",
          amountPaise: sharePaise,
          referenceType: "UTILITY_SPLIT",
          referenceId: reading!.id,
          description: `${input.utilityType} split (${input.billingPeriodKey}): ${unitsConsumed} units shared across ${activeStays.length} occupant(s) (${weights[i]} day weight)`,
          createdByUserId: ctx.userId,
        });

        allocations.push({
          residentId: stay.residentId,
          stayId: stay.id,
          sharePaise,
        });
      }
    }

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "UTILITY_METER_BILLED",
      entityType: "UtilityMeterReading",
      entityId: reading!.id,
      afterSafe: {
        unitsConsumed,
        totalChargePaise,
        isMeterReset: input.isMeterReset ?? false,
        splitRecipients: allocations.length,
      },
    });

    return { reading: reading!, allocations };
  });
}

export async function getCommandCenterSnapshot(
  dbClient: AppDatabase,
  ctx: AuthContext,
  propertyId?: string
) {
  if (!ctx.organizationId) throw new AppError("Organization required", 400);
  const effectivePropertyId = ctx.propertyId ?? propertyId;

  requirePermission(ctx, "overview:read", {
    organizationId: ctx.organizationId,
    propertyId: effectivePropertyId ?? null,
  });

  const now = new Date();
  const [
    occupancy,
    overdueInvoices,
    openTickets,
    activeHolds,
    pendingCheckouts,
    pendingProofs,
  ] = await Promise.all([
    getPropertyOccupancySummary(
      dbClient,
      ctx.organizationId,
      effectivePropertyId
    ),
    dbClient
      .select({
        totalPaise: invoices.totalPaise,
        paidPaise: invoices.paidPaise,
      })
      .from(invoices)
      .where(
        effectivePropertyId
          ? and(
              eq(invoices.organizationId, ctx.organizationId),
              eq(invoices.propertyId, effectivePropertyId),
              inArray(invoices.status, ["ISSUED", "PARTIAL"]),
              lt(invoices.dueDate, now)
            )
          : and(
              eq(invoices.organizationId, ctx.organizationId),
              inArray(invoices.status, ["ISSUED", "PARTIAL"]),
              lt(invoices.dueDate, now)
            )
      ),
    dbClient
      .select({ priority: maintenanceTickets.priority })
      .from(maintenanceTickets)
      .where(
        effectivePropertyId
          ? and(
              eq(maintenanceTickets.organizationId, ctx.organizationId),
              eq(maintenanceTickets.propertyId, effectivePropertyId),
              ne(maintenanceTickets.status, "CLOSED")
            )
          : and(
              eq(maintenanceTickets.organizationId, ctx.organizationId),
              ne(maintenanceTickets.status, "CLOSED")
            )
      ),
    dbClient
      .select({ id: reservationHolds.id })
      .from(reservationHolds)
      .where(
        effectivePropertyId
          ? and(
              eq(reservationHolds.organizationId, ctx.organizationId),
              eq(reservationHolds.propertyId, effectivePropertyId),
              eq(reservationHolds.status, "ACTIVE")
            )
          : and(
              eq(reservationHolds.organizationId, ctx.organizationId),
              eq(reservationHolds.status, "ACTIVE")
            )
      ),
    dbClient
      .select({ status: checkoutNotices.status })
      .from(checkoutNotices)
      .where(
        effectivePropertyId
          ? and(
              eq(checkoutNotices.organizationId, ctx.organizationId),
              eq(checkoutNotices.propertyId, effectivePropertyId),
              ne(checkoutNotices.status, "COMPLETED")
            )
          : and(
              eq(checkoutNotices.organizationId, ctx.organizationId),
              ne(checkoutNotices.status, "COMPLETED")
            )
      ),
    dbClient
      .select({ id: payments.id })
      .from(payments)
      .where(
        effectivePropertyId
          ? and(
              eq(payments.organizationId, ctx.organizationId),
              eq(payments.propertyId, effectivePropertyId),
              eq(payments.status, "PENDING_VERIFICATION")
            )
          : and(
              eq(payments.organizationId, ctx.organizationId),
              eq(payments.status, "PENDING_VERIFICATION")
            )
      ),
  ]);

  return {
    occupancy,
    overdueCount: overdueInvoices.length,
    overdueAmountPaise: overdueInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.totalPaise - inv.paidPaise),
      0
    ),
    openTicketsCount: openTickets.length,
    emergencyTicketsCount: openTickets.filter((t) => t.priority === "EMERGENCY")
      .length,
    activeHoldsCount: activeHolds.length,
    pendingCheckoutsCount: pendingCheckouts.length,
    disputedCheckoutsCount: pendingCheckouts.filter((c) => c.status === "DISPUTED")
      .length,
    pendingPaymentProofsCount: pendingProofs.length,
    lastRefreshedAt: now.toISOString(),
  };
}
