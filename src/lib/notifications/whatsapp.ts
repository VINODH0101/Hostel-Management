import { and, eq, ilike, inArray } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import {
  invoices,
  leavePasses,
  maintenanceTickets,
  notificationOutbox,
  organizations,
  payments,
  properties,
  residents,
  users,
} from "@/db/schema";
import { buildSignedDocumentUrls } from "@/lib/auth/document-token";
import { formatDateIN } from "@/lib/date";
import { getEnv } from "@/lib/env";
import { formatINR } from "@/lib/money";
import {
  sendActivityNotificationEmail,
  sendPaymentReceiptEmail,
} from "./email";
import {
  buildResidentOnboardingInviteMessage,
  buildWhatsAppChatUrl,
  normalizeWhatsAppDigits,
  type ResidentOnboardingTargetDelivery,
  type ResidentOnboardingWhatsAppDispatch,
} from "./whatsapp-links";

export type {
  ResidentOnboardingTargetDelivery,
  ResidentOnboardingWhatsAppDispatch,
};

export const optionalWhatsAppPhoneSchema = z
  .union([z.string().min(10).max(18), z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : null));

export const onboardingWhatsAppDispatchOptionsSchema = z.object({
  whatsappPhone: optionalWhatsAppPhoneSchema,
  sendToRegisteredPhone: z.boolean().optional(),
  sendWhatsApp: z.boolean().optional(),
});

export function resolveAppBaseUrl(request: Request): string {
  const configured = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const isLocalConfigured =
    !configured ||
    configured.includes("://localhost") ||
    configured.includes("://127.0.0.1");
  if (!isLocalConfigured) {
    return configured;
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  if (hostHeader) {
    const proto = request.url.startsWith("https://")
      ? "https"
      : hostHeader.startsWith("localhost") || hostHeader.startsWith("127.0.0.1")
        ? "http"
        : forwardedProto;
    return `${proto}://${hostHeader}`;
  }

  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.origin && reqUrl.origin !== "null") {
      return reqUrl.origin;
    }
  } catch {
    // fallback to configured app URL
  }
  return configured;
}

export function resolveOnboardingAbsoluteUrl(
  request: Request,
  onboardingPath: string
): string {
  const cleanPath = onboardingPath.startsWith("/") ? onboardingPath : `/${onboardingPath}`;
  return `${resolveAppBaseUrl(request)}${cleanPath}`;
}

export type OrgWhatsAppSettings = {
  whatsappEnabled: boolean;
  whatsappPhoneNumberId: string | null;
  whatsappBusinessNumber: string | null;
};

export function normalizeWhatsAppPhone(
  phone: string | null | undefined,
  defaultCountryCode?: string
): string | null {
  return normalizeWhatsAppDigits(
    phone,
    defaultCountryCode ?? getEnv().WHATSAPP_DEFAULT_COUNTRY_CODE
  );
}

export function buildWhatsAppManualFallbackUrl(
  phone: string | null | undefined,
  message: string
): string | null {
  return buildWhatsAppChatUrl(phone, message, getEnv().WHATSAPP_DEFAULT_COUNTRY_CODE);
}

export function resolveWhatsAppAvailability(org?: OrgWhatsAppSettings | null): {
  cloudApiConfigured: boolean;
  orgLinked: boolean;
  active: boolean;
  phoneNumberId: string | null;
  mode: "CLOUD_API" | "IN_APP_FALLBACK";
} {
  const env = getEnv();
  const token = env.WHATSAPP_CLOUD_API_TOKEN;
  const phoneNumberId =
    org?.whatsappPhoneNumberId?.trim() || env.WHATSAPP_PHONE_NUMBER_ID?.trim() || null;
  const cloudApiConfigured = Boolean(token && phoneNumberId);
  const orgLinked = org ? org.whatsappEnabled : true;
  const active = Boolean(cloudApiConfigured && orgLinked);

  return {
    cloudApiConfigured,
    orgLinked,
    active,
    phoneNumberId,
    mode: active ? "CLOUD_API" : "IN_APP_FALLBACK",
  };
}

export type WhatsAppTemplatePayload = {
  name: string;
  languageCode?: string;
  bodyParams: string[];
};

export type WhatsAppDispatchResult = {
  deliveredVia: "WHATSAPP" | "IN_APP_FALLBACK" | "DEDUPLICATED" | "SKIPPED_NO_CONSENT";
  status: string;
  externalMessageId?: string | null;
  manualWaUrl?: string | null;
  fallbackReason?: string;
};

/**
 * Processes items in bounded concurrent batches so bulk WhatsApp / email runs
 * stay fast without flooding Meta Cloud API rate limits.
 */
export async function runInBatches<T, R>(
  items: readonly T[],
  batchSize: number,
  handler: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  const step = Math.max(1, batchSize);
  for (let i = 0; i < items.length; i += step) {
    const slice = items.slice(i, i + step);
    const chunkResults = await Promise.all(
      slice.map((item, offset) => handler(item, i + offset))
    );
    results.push(...chunkResults);
  }
  return results;
}

/**
 * Sends a WhatsApp message via Meta Cloud API when configured & opted-in;
 * falls back gracefully to IN_APP notification when WhatsApp is unavailable.
 */
export async function sendWhatsAppWithFallback(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    recipientUserId: string;
    recipientPhone?: string | null;
    whatsappOptIn?: boolean;
    dedupKey: string;
    previewTitle: string;
    safeBody: string;
    whatsappTextOverride?: string;
    whatsappTemplate?: WhatsAppTemplatePayload | null;
    previewUrl?: boolean;
    orgWhatsApp?: OrgWhatsAppSettings | null;
  }
): Promise<WhatsAppDispatchResult> {
  const [existing] = await dbClient
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.organizationId, input.organizationId),
        eq(notificationOutbox.dedupKey, input.dedupKey)
      )
    )
    .limit(1);

  if (existing) {
    return { deliveredVia: "DEDUPLICATED", status: "DEDUPLICATED" };
  }

  const normalizedPhone = normalizeWhatsAppPhone(input.recipientPhone);
  const outgoingBody =
    input.whatsappTextOverride?.trim() || `${input.previewTitle}\n\n${input.safeBody}`;
  const manualWaUrl = buildWhatsAppManualFallbackUrl(
    input.recipientPhone,
    outgoingBody
  );
  const availability = resolveWhatsAppAvailability(input.orgWhatsApp);

  if (input.whatsappOptIn === false) {
    await dbClient
      .insert(notificationOutbox)
      .values({
        organizationId: input.organizationId,
        recipientUserId: input.recipientUserId,
        channel: "IN_APP",
        dedupKey: input.dedupKey,
        previewTitle: input.previewTitle,
        safeBody: input.safeBody,
        status: "SENT",
        failureReason: "Resident opted out of WhatsApp; delivered via in-app notice",
        deliveryMetadata: {
          intendedChannel: "WHATSAPP",
          fallback: true,
          reason: "NO_WHATSAPP_CONSENT",
        },
      })
      .onConflictDoNothing();

    return {
      deliveredVia: "IN_APP_FALLBACK",
      status: "FALLBACK_IN_APP",
      manualWaUrl: null,
      fallbackReason: "Resident opted out of WhatsApp; delivered in-app",
    };
  }

  if (availability.active && normalizedPhone && availability.phoneNumberId) {
    const metaResult = await dispatchMetaMessage({
      phoneNumberId: availability.phoneNumberId,
      toPhone: normalizedPhone,
      body: outgoingBody,
      previewUrl: input.previewUrl,
      template: input.whatsappTemplate,
    });

    if (metaResult.ok) {
      await dbClient
        .insert(notificationOutbox)
        .values({
          organizationId: input.organizationId,
          recipientUserId: input.recipientUserId,
          channel: "WHATSAPP",
          dedupKey: input.dedupKey,
          previewTitle: input.previewTitle,
          safeBody: input.safeBody,
          status: "SENT",
          externalMessageId: metaResult.externalMessageId,
          deliveryMetadata: {
            provider: "meta_cloud_api",
            to: normalizedPhone,
            manualWaUrl,
            ...(input.whatsappTemplate ? { templateName: input.whatsappTemplate.name } : {}),
          },
        })
        .onConflictDoNothing();

      return {
        deliveredVia: "WHATSAPP",
        status: "SENT",
        externalMessageId: metaResult.externalMessageId,
        manualWaUrl,
      };
    }

    await recordInAppFallbackOutbox(dbClient, {
      organizationId: input.organizationId,
      recipientUserId: input.recipientUserId,
      dedupKey: input.dedupKey,
      previewTitle: input.previewTitle,
      safeBody: input.safeBody,
      failureReason: metaResult.errorReason,
      manualWaUrl,
    });

    return {
      deliveredVia: "IN_APP_FALLBACK",
      status: "FALLBACK_IN_APP",
      manualWaUrl,
      fallbackReason: metaResult.errorReason,
    };
  }

  const fallbackReason = !availability.cloudApiConfigured
    ? "WhatsApp Cloud API not configured; delivered via in-app fallback"
    : !availability.orgLinked
      ? "Organization WhatsApp integration disabled; delivered via in-app fallback"
      : "No valid WhatsApp phone number for recipient; delivered via in-app fallback";

  await recordInAppFallbackOutbox(dbClient, {
    organizationId: input.organizationId,
    recipientUserId: input.recipientUserId,
    dedupKey: input.dedupKey,
    previewTitle: input.previewTitle,
    safeBody: input.safeBody,
    failureReason: fallbackReason,
    manualWaUrl,
  });

  return {
    deliveredVia: "IN_APP_FALLBACK",
    status: "FALLBACK_IN_APP",
    manualWaUrl,
    fallbackReason,
  };
}

/**
 * Shared Meta WhatsApp Cloud API dispatcher supporting both Utility templates
 * (for cold outbound reminders/notices outside 24h windows) and free-form text.
 */
async function postMetaWhatsAppPayload(
  phoneNumberId: string,
  payload: Record<string, unknown>
): Promise<
  | { ok: true; externalMessageId: string | null }
  | { ok: false; errorReason: string }
> {
  const env = getEnv();
  if (!env.WHATSAPP_CLOUD_API_TOKEN) {
    return {
      ok: false,
      errorReason: "WhatsApp Cloud API token is not configured",
    };
  }

  try {
    const url = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_CLOUD_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        messages?: Array<{ id?: string }>;
      };
      return { ok: true, externalMessageId: json.messages?.[0]?.id ?? null };
    }

    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      errorReason: `WhatsApp Cloud API returned ${res.status}: ${errText.slice(0, 120)}`,
    };
  } catch (error) {
    return {
      ok: false,
      errorReason:
        error instanceof Error
          ? `WhatsApp unavailable (${error.message}); fell back to in-app`
          : "WhatsApp unavailable; fell back to in-app",
    };
  }
}

async function postMetaWhatsAppText(input: {
  phoneNumberId: string;
  toPhone: string;
  body: string;
  previewUrl?: boolean;
}) {
  return postMetaWhatsAppPayload(input.phoneNumberId, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.toPhone,
    type: "text",
    text: {
      preview_url: Boolean(input.previewUrl),
      body: input.body,
    },
  });
}

async function dispatchMetaMessage(input: {
  phoneNumberId: string;
  toPhone: string;
  body: string;
  previewUrl?: boolean;
  template?: WhatsAppTemplatePayload | null;
}) {
  if (input.template?.name?.trim()) {
    const langCode =
      input.template.languageCode?.trim() || getEnv().WHATSAPP_TEMPLATE_LANGUAGE || "en";
    return postMetaWhatsAppPayload(input.phoneNumberId, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.toPhone,
      type: "template",
      template: {
        name: input.template.name.trim(),
        language: { code: langCode },
        components: [
          {
            type: "body",
            parameters: input.template.bodyParams.map((text) => ({
              type: "text",
              text,
            })),
          },
        ],
      },
    });
  }

  return postMetaWhatsAppText({
    phoneNumberId: input.phoneNumberId,
    toPhone: input.toPhone,
    body: input.body,
    previewUrl: input.previewUrl,
  });
}

async function recordInAppFallbackOutbox(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    recipientUserId: string;
    dedupKey: string;
    previewTitle: string;
    safeBody: string;
    failureReason: string;
    manualWaUrl: string | null;
  }
) {
  await dbClient
    .insert(notificationOutbox)
    .values({
      organizationId: input.organizationId,
      recipientUserId: input.recipientUserId,
      channel: "IN_APP",
      dedupKey: input.dedupKey,
      previewTitle: input.previewTitle,
      safeBody: input.safeBody,
      status: "FALLBACK_IN_APP",
      failureReason: input.failureReason,
      deliveryMetadata: {
        intendedChannel: "WHATSAPP",
        fallback: true,
        manualWaUrl: input.manualWaUrl,
      },
    })
    .onConflictDoNothing();
}

async function dispatchMultiTargetWhatsApp(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    residentId: string;
    residentUserId?: string | null;
    registeredPhone: string;
    whatsappPhone?: string | null;
    sendToRegisteredPhone?: boolean;
    messageText: string;
    previewTitle: string;
    outboxSafeBodyBuilder: (phone: string) => string;
    previewUrl: boolean;
    whatsappOptIn?: boolean;
    orgWhatsApp?: OrgWhatsAppSettings | null;
    dedupPrefix: string;
  }
): Promise<ResidentOnboardingWhatsAppDispatch> {
  let orgWhatsApp = input.orgWhatsApp;
  if (!orgWhatsApp) {
    const [orgRow] = await dbClient
      .select({
        whatsappEnabled: organizations.whatsappEnabled,
        whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
        whatsappBusinessNumber: organizations.whatsappBusinessNumber,
      })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1);
    orgWhatsApp = orgRow ?? null;
  }

  const availability = resolveWhatsAppAvailability(orgWhatsApp);
  const targets: Array<{
    target: "WHATSAPP" | "REGISTERED";
    phone: string;
    normalizedPhone: string;
  }> = [];

  const normWhatsapp = normalizeWhatsAppPhone(input.whatsappPhone);
  const normRegistered = normalizeWhatsAppPhone(input.registeredPhone);

  if (normWhatsapp && input.whatsappPhone?.trim()) {
    targets.push({
      target: "WHATSAPP",
      phone: input.whatsappPhone.trim(),
      normalizedPhone: normWhatsapp,
    });
  }

  const includeRegistered = input.sendToRegisteredPhone ?? true;
  if (includeRegistered && normRegistered && normRegistered !== normWhatsapp) {
    targets.push({
      target: "REGISTERED",
      phone: input.registeredPhone.trim(),
      normalizedPhone: normRegistered,
    });
  }

  const deliveries: ResidentOnboardingTargetDelivery[] = [];

  for (const item of targets) {
    const manualWaUrl = buildWhatsAppManualFallbackUrl(item.phone, input.messageText);

    if (input.whatsappOptIn === false) {
      deliveries.push({
        target: item.target,
        phone: item.phone,
        normalizedPhone: item.normalizedPhone,
        deliveredVia: "SKIPPED_NO_CONSENT",
        externalMessageId: null,
        manualWaUrl,
        reason: "Resident opted out of automated WhatsApp messages",
      });
      continue;
    }

    if (availability.active && availability.phoneNumberId) {
      const metaResult = await postMetaWhatsAppText({
        phoneNumberId: availability.phoneNumberId,
        toPhone: item.normalizedPhone,
        body: input.messageText,
        previewUrl: input.previewUrl,
      });

      if (metaResult.ok) {
        if (input.residentUserId) {
          await dbClient
            .insert(notificationOutbox)
            .values({
              organizationId: input.organizationId,
              recipientUserId: input.residentUserId,
              channel: "WHATSAPP",
              dedupKey: `${input.dedupPrefix}:${item.normalizedPhone}`,
              previewTitle: input.previewTitle,
              safeBody: input.outboxSafeBodyBuilder(item.phone),
              status: "SENT",
              externalMessageId: metaResult.externalMessageId,
              deliveryMetadata: {
                provider: "meta_cloud_api",
                target: item.target,
                to: item.normalizedPhone,
                manualWaUrl,
              },
            })
            .onConflictDoNothing();
        }

        deliveries.push({
          target: item.target,
          phone: item.phone,
          normalizedPhone: item.normalizedPhone,
          deliveredVia: "WHATSAPP",
          externalMessageId: metaResult.externalMessageId,
          manualWaUrl,
        });
        continue;
      }

      deliveries.push({
        target: item.target,
        phone: item.phone,
        normalizedPhone: item.normalizedPhone,
        deliveredVia: "MANUAL_LINK_READY",
        externalMessageId: null,
        manualWaUrl,
        reason: metaResult.errorReason,
      });
      continue;
    }

    deliveries.push({
      target: item.target,
      phone: item.phone,
      normalizedPhone: item.normalizedPhone,
      deliveredVia: "MANUAL_LINK_READY",
      externalMessageId: null,
      manualWaUrl,
      reason: !availability.cloudApiConfigured
        ? "One-click WhatsApp link ready (connect free Meta Cloud API for auto-send)"
        : "WhatsApp auto-send disabled for organization; one-click WhatsApp link ready",
    });
  }

  return {
    cloudApiActive: availability.active,
    mode: availability.mode,
    messageText: input.messageText,
    deliveries,
  };
}

/**
 * Dispatches a resident's private onboarding invite to a dedicated WhatsApp number
 * and/or their registered mobile phone, deduplicating identical numbers and working
 * safely even before the resident has a portal user account (`residentUserId === null`).
 */
export async function dispatchResidentOnboardingWhatsApp(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    residentId: string;
    residentUserId?: string | null;
    residentName: string;
    propertyName?: string | null;
    registeredPhone: string;
    whatsappPhone?: string | null;
    sendToRegisteredPhone?: boolean;
    onboardingUrl: string;
    whatsappOptIn?: boolean;
    orgWhatsApp?: OrgWhatsAppSettings | null;
    dedupSeed?: string;
  }
): Promise<ResidentOnboardingWhatsAppDispatch> {
  const messageText = buildResidentOnboardingInviteMessage({
    residentName: input.residentName,
    propertyName: input.propertyName,
    onboardingUrl: input.onboardingUrl,
  });

  return dispatchMultiTargetWhatsApp(dbClient, {
    organizationId: input.organizationId,
    residentId: input.residentId,
    residentUserId: input.residentUserId,
    registeredPhone: input.registeredPhone,
    whatsappPhone: input.whatsappPhone,
    sendToRegisteredPhone: input.sendToRegisteredPhone,
    messageText,
    previewTitle: "Resident onboarding invite",
    outboxSafeBodyBuilder: (phone) => `Onboarding invite prepared for ${phone}`,
    previewUrl: true,
    whatsappOptIn: input.whatsappOptIn,
    orgWhatsApp: input.orgWhatsApp,
    dedupPrefix: `onboarding:${input.residentId}:${input.dedupSeed ?? "latest"}`,
  });
}

/**
 * Sends a direct WhatsApp message/reminder to a verified resident's registered mobile
 * and/or an alternate WhatsApp number (auto-sends via Meta Cloud API when connected,
 * or generates 1-click WhatsApp chat links cleanly).
 */
export async function dispatchDirectResidentWhatsApp(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    residentId: string;
    residentUserId?: string | null;
    registeredPhone: string;
    whatsappPhone?: string | null;
    sendToRegisteredPhone?: boolean;
    messageText: string;
    whatsappOptIn?: boolean;
    dedupSeed?: string;
  }
): Promise<ResidentOnboardingWhatsAppDispatch> {
  return dispatchMultiTargetWhatsApp(dbClient, {
    organizationId: input.organizationId,
    residentId: input.residentId,
    residentUserId: input.residentUserId,
    registeredPhone: input.registeredPhone,
    whatsappPhone: input.whatsappPhone,
    sendToRegisteredPhone: input.sendToRegisteredPhone,
    messageText: input.messageText,
    previewTitle: "Direct WhatsApp message",
    outboxSafeBodyBuilder: (phone) =>
      `Sent to ${phone}: ${input.messageText.slice(0, 120)}`,
    previewUrl: false,
    whatsappOptIn: input.whatsappOptIn,
    dedupPrefix: `direct:${input.residentId}:${input.dedupSeed ?? "msg"}`,
  });
}

export async function deliverResidentAlertToPhone(
  dbClient: AppDatabase,
  input: {
    organizationId: string;
    residentUserId: string | null;
    phone: string;
    whatsappOptIn: boolean;
    dedupKey: string;
    previewTitle: string;
    safeBody: string;
    whatsappText: string;
    whatsappTemplate?: WhatsAppTemplatePayload | null;
    orgWhatsApp?: OrgWhatsAppSettings | null;
    previewUrl?: boolean;
  }
): Promise<{
  deliveredVia: string;
  manualWaUrl: string | null;
  fallbackReason?: string;
}> {
  if (input.residentUserId) {
    const res = await sendWhatsAppWithFallback(dbClient, {
      organizationId: input.organizationId,
      recipientUserId: input.residentUserId,
      recipientPhone: input.phone,
      whatsappOptIn: input.whatsappOptIn,
      dedupKey: input.dedupKey,
      previewTitle: input.previewTitle,
      safeBody: input.safeBody,
      whatsappTextOverride: input.whatsappText,
      whatsappTemplate: input.whatsappTemplate,
      previewUrl: input.previewUrl,
      orgWhatsApp: input.orgWhatsApp,
    });
    return {
      deliveredVia: res.deliveredVia,
      manualWaUrl: res.manualWaUrl ?? null,
      fallbackReason: res.fallbackReason,
    };
  }

  if (input.whatsappOptIn === false) {
    return {
      deliveredVia: "SKIPPED_NO_CONSENT",
      manualWaUrl: null,
      fallbackReason: "Resident opted out of WhatsApp",
    };
  }

  const manualWaUrl = buildWhatsAppManualFallbackUrl(input.phone, input.whatsappText);
  let orgWhatsApp = input.orgWhatsApp;
  if (!orgWhatsApp) {
    const [orgRow] = await dbClient
      .select({
        whatsappEnabled: organizations.whatsappEnabled,
        whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
        whatsappBusinessNumber: organizations.whatsappBusinessNumber,
      })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1);
    orgWhatsApp = orgRow ?? null;
  }

  const availability = resolveWhatsAppAvailability(orgWhatsApp);
  const normPhone = normalizeWhatsAppPhone(input.phone);
  if (availability.active && normPhone && availability.phoneNumberId) {
    const metaResult = await dispatchMetaMessage({
      phoneNumberId: availability.phoneNumberId,
      toPhone: normPhone,
      body: input.whatsappText,
      previewUrl: input.previewUrl,
      template: input.whatsappTemplate,
    });
    if (metaResult.ok) {
      return { deliveredVia: "WHATSAPP", manualWaUrl };
    }
    return {
      deliveredVia: "MANUAL_LINK_READY",
      manualWaUrl,
      fallbackReason: metaResult.errorReason,
    };
  }
  return {
    deliveredVia: "MANUAL_LINK_READY",
    manualWaUrl,
    fallbackReason: !availability.cloudApiConfigured
      ? "One-click WhatsApp link ready (connect Meta Cloud API for auto-send)"
      : !availability.orgLinked
        ? "Organization WhatsApp auto-send disabled"
        : "Invalid or incomplete mobile number",
  };
}

export type WhatsAppReadyBatchItem = {
  residentId?: string;
  invoiceId?: string;
  residentName: string;
  phone: string;
  email?: string | null;
  invoiceNumber?: string;
  amountFormatted?: string;
  dueDateFormatted?: string;
  isOverdue?: boolean;
  messageText?: string;
  manualWaUrl: string;
  deliveredVia: string;
  reason?: string;
};

export async function notifyGeneratedInvoicesWhatsApp(
  dbClient: AppDatabase,
  appBaseUrl: string,
  invoiceIds: string[]
): Promise<{
  whatsappSentCount: number;
  whatsappReadyLinks: WhatsAppReadyBatchItem[];
}> {
  if (invoiceIds.length === 0) {
    return { whatsappSentCount: 0, whatsappReadyLinks: [] };
  }

  const rows = await dbClient
    .select({
      invoiceId: invoices.id,
      residentId: residents.id,
      organizationId: invoices.organizationId,
      invoiceNumber: invoices.invoiceNumber,
      cycleKey: invoices.cycleKey,
      totalPaise: invoices.totalPaise,
      paidPaise: invoices.paidPaise,
      dueDate: invoices.dueDate,
      residentName: residents.fullName,
      residentUserId: residents.userId,
      phone: residents.phone,
      email: residents.email,
      whatsappOptIn: residents.whatsappOptIn,
      onboardingToken: residents.onboardingToken,
      onboardingStatus: residents.onboardingStatus,
      propertyName: properties.name,
    })
    .from(invoices)
    .innerJoin(residents, eq(invoices.residentId, residents.id))
    .innerJoin(properties, eq(invoices.propertyId, properties.id))
    .where(inArray(invoices.id, invoiceIds));

  if (rows.length === 0) {
    return { whatsappSentCount: 0, whatsappReadyLinks: [] };
  }

  const [orgRow] = await dbClient
    .select({
      whatsappEnabled: organizations.whatsappEnabled,
      whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
      whatsappBusinessNumber: organizations.whatsappBusinessNumber,
    })
    .from(organizations)
    .where(eq(organizations.id, rows[0]!.organizationId))
    .limit(1);

  const env = getEnv();
  const rentTemplateName = env.WHATSAPP_RENT_TEMPLATE_NAME?.trim() || null;
  const cleanBase = appBaseUrl.replace(/\/$/, "");
  let whatsappSentCount = 0;
  const whatsappReadyLinks: WhatsAppReadyBatchItem[] = [];

  await runInBatches(rows, 5, async (row) => {
    const duePaise = Math.max(0, row.totalPaise - row.paidPaise);
    if (duePaise <= 0) return;

    const actionLink = row.residentUserId
      ? `${cleanBase}/portal`
      : row.onboardingToken && row.onboardingStatus !== "VERIFIED"
        ? `${cleanBase}/onboarding/${row.onboardingToken}`
        : `${cleanBase}/portal`;

    const amountFormatted = formatINR(duePaise);
    const dueDateFormatted = formatDateIN(row.dueDate);
    const safeBody = `${row.invoiceNumber} (${row.cycleKey}): ${amountFormatted} due by ${dueDateFormatted}.`;
    const pdfUrls = await buildSignedDocumentUrls(
      cleanBase,
      "INVOICE",
      row.invoiceId,
      row.organizationId
    );
    const whatsappText = row.residentUserId
      ? `Rent & Fee Bill Ready — ${row.propertyName}\n\nHello ${row.residentName}, your bill ${row.invoiceNumber} (${row.cycleKey}) of ${amountFormatted} is due by ${dueDateFormatted}.\n\nView Invoice PDF:\n${pdfUrls.viewUrl}\n\nPay online via UPI & view receipts here:\n${actionLink}`
      : `Rent & Fee Bill Ready — ${row.propertyName}\n\nHello ${row.residentName}, your bill ${row.invoiceNumber} (${row.cycleKey}) of ${amountFormatted} is due by ${dueDateFormatted}.\n\nView Invoice PDF:\n${pdfUrls.viewUrl}\n\nSet your portal password & pay online here:\n${actionLink}`;

    const res = await deliverResidentAlertToPhone(dbClient, {
      organizationId: row.organizationId,
      residentUserId: row.residentUserId,
      phone: row.phone,
      whatsappOptIn: row.whatsappOptIn,
      dedupKey: `INVOICE_WA:${row.invoiceId}`,
      previewTitle: `Rent Bill Ready (${row.cycleKey})`,
      safeBody,
      whatsappText,
      whatsappTemplate: rentTemplateName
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
        : null,
      orgWhatsApp: orgRow ?? null,
      previewUrl: true,
    });

    if (res.deliveredVia === "WHATSAPP") whatsappSentCount++;
    if (res.manualWaUrl) {
      whatsappReadyLinks.push({
        residentId: row.residentId,
        invoiceId: row.invoiceId,
        residentName: row.residentName,
        phone: row.phone,
        email: row.email,
        invoiceNumber: row.invoiceNumber,
        amountFormatted,
        dueDateFormatted,
        isOverdue: false,
        messageText: whatsappText,
        manualWaUrl: res.manualWaUrl,
        deliveredVia: res.deliveredVia,
        reason: res.fallbackReason,
      });
    }
  });

  return { whatsappSentCount, whatsappReadyLinks };
}

export async function notifyPaymentReceiptWhatsApp(
  dbClient: AppDatabase,
  appBaseUrl: string,
  paymentId: string
): Promise<{
  deliveredVia: string;
  manualWaUrl: string | null;
  phone: string | null;
  receiptNumber: string | null;
  residentName: string | null;
  emailSent?: boolean;
}> {
  const [row] = await dbClient
    .select({
      paymentId: payments.id,
      organizationId: payments.organizationId,
      receiptNumber: payments.receiptNumber,
      amountPaise: payments.amountPaise,
      method: payments.method,
      status: payments.status,
      residentName: residents.fullName,
      residentUserId: residents.userId,
      residentEmail: residents.email,
      userEmail: users.email,
      phone: residents.phone,
      whatsappOptIn: residents.whatsappOptIn,
      propertyName: properties.name,
    })
    .from(payments)
    .innerJoin(residents, eq(payments.residentId, residents.id))
    .leftJoin(users, eq(residents.userId, users.id))
    .innerJoin(properties, eq(payments.propertyId, properties.id))
    .where(eq(payments.id, paymentId))
    .limit(1);

  if (!row || row.status !== "SUCCEEDED") {
    return {
      deliveredVia: "SKIPPED",
      manualWaUrl: null,
      phone: null,
      receiptNumber: null,
      residentName: null,
      emailSent: false,
    };
  }

  const cleanBase = appBaseUrl.replace(/\/$/, "");
  const pdfUrls = await buildSignedDocumentUrls(
    cleanBase,
    "RECEIPT",
    row.paymentId,
    row.organizationId
  );
  const receiptUrl = pdfUrls.viewUrl;
  const portalUrl = `${cleanBase}/portal`;
  const amountFormatted = formatINR(row.amountPaise);
  const safeBody = `Receipt ${row.receiptNumber} for ${amountFormatted} confirmed via ${row.method}.`;
  const whatsappText = `Payment Receipt Confirmed — ${row.propertyName}\n\nThank you ${row.residentName}! We received ${amountFormatted} (${row.method}).\nReceipt No: ${row.receiptNumber}\n\nView PDF Receipt:\n${receiptUrl}\n\nResident Portal:\n${portalUrl}`;

  const res = await deliverResidentAlertToPhone(dbClient, {
    organizationId: row.organizationId,
    residentUserId: row.residentUserId,
    phone: row.phone,
    whatsappOptIn: row.whatsappOptIn,
    dedupKey: `RECEIPT_WA:${row.paymentId}`,
    previewTitle: `Payment Receipt ${row.receiptNumber}`,
    safeBody,
    whatsappText,
    previewUrl: true,
  });

  const recipientEmail = row.residentEmail ?? row.userEmail;
  let emailSent = false;
  if (recipientEmail) {
    const emailRes = await sendPaymentReceiptEmail({
      to: recipientEmail,
      fullName: row.residentName,
      propertyName: row.propertyName,
      receiptNumber: row.receiptNumber,
      amountFormatted,
      method: row.method,
      viewPdfUrl: pdfUrls.viewUrl,
      downloadPdfUrl: pdfUrls.downloadUrl,
      portalUrl,
    }).catch(() => ({ sent: false }));
    emailSent = emailRes.sent;
  }

  return {
    ...res,
    phone: row.phone,
    receiptNumber: row.receiptNumber,
    residentName: row.residentName,
    emailSent,
  };
}

export async function notifyTicketUpdateWhatsApp(
  dbClient: AppDatabase,
  appBaseUrl: string,
  ticketId: string,
  nextStatus: string,
  comment: string
): Promise<void> {
  if (nextStatus !== "ASSIGNED" && nextStatus !== "IN_PROGRESS" && nextStatus !== "RESOLVED") {
    return;
  }

  const [row] = await dbClient
    .select({
      organizationId: maintenanceTickets.organizationId,
      ticketCode: maintenanceTickets.ticketCode,
      title: maintenanceTickets.title,
      residentName: residents.fullName,
      residentUserId: residents.userId,
      residentEmail: residents.email,
      userEmail: users.email,
      phone: residents.phone,
      whatsappOptIn: residents.whatsappOptIn,
      propertyName: properties.name,
    })
    .from(maintenanceTickets)
    .innerJoin(residents, eq(maintenanceTickets.residentId, residents.id))
    .leftJoin(users, eq(residents.userId, users.id))
    .innerJoin(properties, eq(maintenanceTickets.propertyId, properties.id))
    .where(eq(maintenanceTickets.id, ticketId))
    .limit(1);

  if (!row) return;

  const cleanBase = appBaseUrl.replace(/\/$/, "");
  const statusWord = nextStatus.replace(/_/g, " ").toLowerCase();
  const safeBody = `Ticket ${row.ticketCode} is now ${statusWord}: ${comment}`;
  await deliverResidentAlertToPhone(dbClient, {
    organizationId: row.organizationId,
    residentUserId: row.residentUserId,
    phone: row.phone,
    whatsappOptIn: row.whatsappOptIn,
    dedupKey: `TICKET_WA:${ticketId}:${nextStatus}`,
    previewTitle: `Maintenance Update (${row.ticketCode})`,
    safeBody,
    whatsappText: `Maintenance Update — ${row.propertyName}\n\nTicket ${row.ticketCode} (${row.title}) is now ${statusWord}.\nNote: ${comment}\n\nPortal: ${cleanBase}/portal`,
    previewUrl: false,
  });

  const recipientEmail = row.residentEmail ?? row.userEmail;
  if (recipientEmail) {
    await sendActivityNotificationEmail({
      to: recipientEmail,
      fullName: row.residentName,
      subject: `Maintenance Update (${row.ticketCode}) — ${row.propertyName}`,
      message: `Your maintenance ticket ${row.ticketCode} (${row.title}) at ${row.propertyName} is now ${statusWord}.\n\nUpdate note: ${comment}`,
      actionLabel: "View Ticket in Portal",
      actionUrl: `${cleanBase}/portal`,
    }).catch(() => null);
  }
}

export async function notifyLeavePassDecisionWhatsApp(
  dbClient: AppDatabase,
  appBaseUrl: string,
  passId: string
): Promise<void> {
  const [row] = await dbClient
    .select({
      organizationId: leavePasses.organizationId,
      passCode: leavePasses.passCode,
      destination: leavePasses.destination,
      status: leavePasses.status,
      residentUserId: residents.userId,
      residentName: residents.fullName,
      residentEmail: residents.email,
      userEmail: users.email,
      phone: residents.phone,
      whatsappOptIn: residents.whatsappOptIn,
    })
    .from(leavePasses)
    .innerJoin(residents, eq(leavePasses.residentId, residents.id))
    .leftJoin(users, eq(residents.userId, users.id))
    .where(eq(leavePasses.id, passId))
    .limit(1);

  if (!row || (row.status !== "APPROVED" && row.status !== "REJECTED" && row.status !== "REVOKED")) {
    return;
  }

  const cleanBase = appBaseUrl.replace(/\/$/, "");
  const statusWord = row.status.toLowerCase();
  const whatsappText =
    row.status === "APPROVED"
      ? `Gate Pass Approved — ${row.passCode}\n\nHello ${row.residentName}, your leave pass for ${row.destination} is approved. Show your QR pass at the gate from Resident Portal:\n${cleanBase}/portal`
      : `Gate Pass Update — ${row.passCode}\n\nHello ${row.residentName}, your leave pass for ${row.destination} has been ${statusWord}. Check Resident Portal for details:\n${cleanBase}/portal`;

  await deliverResidentAlertToPhone(dbClient, {
    organizationId: row.organizationId,
    residentUserId: row.residentUserId,
    phone: row.phone,
    whatsappOptIn: row.whatsappOptIn,
    dedupKey: `LEAVE_WA:${passId}:${row.status}`,
    previewTitle: `Gate Pass ${row.passCode} ${statusWord}`,
    safeBody: `Leave pass ${row.passCode} (${row.destination}) is ${statusWord}.`,
    whatsappText,
    previewUrl: true,
  });

  const recipientEmail = row.residentEmail ?? row.userEmail;
  if (recipientEmail) {
    await sendActivityNotificationEmail({
      to: recipientEmail,
      fullName: row.residentName,
      subject: `Gate Pass ${row.passCode} ${statusWord.toUpperCase()} — HostelOps`,
      message:
        row.status === "APPROVED"
          ? `Your leave & exit pass ${row.passCode} for ${row.destination} is approved. Open your Resident Portal to display your QR code at the gate.`
          : `Your leave pass ${row.passCode} for ${row.destination} has been ${statusWord}. Check Resident Portal for details.`,
      actionLabel:
        row.status === "APPROVED" ? "Open Gate Pass & QR" : "View Leave Status",
      actionUrl: `${cleanBase}/portal`,
    }).catch(() => null);
  }
}

export type MetaWebhookPayload = {
  entry?: Array<{
    changes?: Array<{
      value?: {
        statuses?: Array<{
          id?: string;
          status?: string;
          timestamp?: string;
          errors?: Array<{ title?: string; message?: string; code?: number }>;
        }>;
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
};

/**
 * Processes Meta WhatsApp Cloud API delivery status updates (`sent`/`delivered`/`read`/`failed`)
 * and inbound `STOP`/`START` opt-out replies safely against `notification_outbox` and `residents`.
 */
export async function processMetaWhatsAppWebhookEvent(
  dbClient: AppDatabase,
  payload: MetaWebhookPayload
): Promise<{
  receivedEntries: number;
  updatedStatuses: number;
  updatedOptIns: number;
}> {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  let updatedStatuses = 0;
  let updatedOptIns = 0;

  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;

      for (const st of value.statuses ?? []) {
        if (!st.id || !st.status) continue;
        const normalizedStatus = st.status.toUpperCase();
        const mappedOutboxStatus =
          normalizedStatus === "FAILED" ? "FAILED" : "SENT";
        const failureReason =
          normalizedStatus === "FAILED"
            ? st.errors?.[0]?.message ||
              st.errors?.[0]?.title ||
              "Meta Cloud API delivery failed"
            : null;

        const [existing] = await dbClient
          .select({
            id: notificationOutbox.id,
            deliveryMetadata: notificationOutbox.deliveryMetadata,
          })
          .from(notificationOutbox)
          .where(eq(notificationOutbox.externalMessageId, st.id))
          .limit(1);

        if (existing) {
          await dbClient
            .update(notificationOutbox)
            .set({
              status: mappedOutboxStatus,
              failureReason,
              readAt: normalizedStatus === "READ" ? new Date() : undefined,
              deliveryMetadata: {
                ...(existing.deliveryMetadata ?? {}),
                metaDeliveryState: normalizedStatus,
                metaStatusUpdatedAt: st.timestamp ?? new Date().toISOString(),
              },
            })
            .where(eq(notificationOutbox.id, existing.id));
          updatedStatuses++;
        }
      }

      for (const msg of value.messages ?? []) {
        const fromDigits = normalizeWhatsAppPhone(msg.from);
        const bodyUpper = msg.text?.body?.trim().toUpperCase();
        if (!fromDigits || !bodyUpper) continue;

        const isStop =
          bodyUpper === "STOP" ||
          bodyUpper === "UNSUBSCRIBE" ||
          bodyUpper === "OPTOUT" ||
          bodyUpper === "OPT OUT";
        const isStart =
          bodyUpper === "START" ||
          bodyUpper === "SUBSCRIBE" ||
          bodyUpper === "OPTIN" ||
          bodyUpper === "OPT IN";

        if (!isStop && !isStart) continue;

        const trailingDigits = fromDigits.slice(-10);
        const candidateResidents = await dbClient
          .select({
            id: residents.id,
            phone: residents.phone,
            whatsappOptIn: residents.whatsappOptIn,
          })
          .from(residents)
          .where(ilike(residents.phone, `%${trailingDigits}`));

        const nextOptIn = isStart;
        for (const resRow of candidateResidents) {
          if (normalizeWhatsAppPhone(resRow.phone) === fromDigits) {
            if (resRow.whatsappOptIn !== nextOptIn) {
              await dbClient
                .update(residents)
                .set({ whatsappOptIn: nextOptIn, updatedAt: new Date() })
                .where(eq(residents.id, resRow.id));
              updatedOptIns++;
            }
          }
        }
      }
    }
  }

  return {
    receivedEntries: entries.length,
    updatedStatuses,
    updatedOptIns,
  };
}
