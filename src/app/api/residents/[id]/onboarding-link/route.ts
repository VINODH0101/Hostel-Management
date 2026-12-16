import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { properties, residents } from "@/db/schema";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  dispatchResidentOnboardingWhatsApp,
  onboardingWhatsAppDispatchOptionsSchema,
  resolveOnboardingAbsoluteUrl,
} from "@/lib/notifications/whatsapp";
import { regenerateResidentOnboardingLink } from "@/lib/services/residents";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const options = onboardingWhatsAppDispatchOptionsSchema.parse(rawBody ?? {});

    const result = await regenerateResidentOnboardingLink(db, ctx, id);
    const [resident] = await db
      .select({
        id: residents.id,
        organizationId: residents.organizationId,
        primaryPropertyId: residents.primaryPropertyId,
        userId: residents.userId,
        fullName: residents.fullName,
        phone: residents.phone,
        whatsappOptIn: residents.whatsappOptIn,
      })
      .from(residents)
      .where(eq(residents.id, result.residentId))
      .limit(1);

    if (!resident) {
      return NextResponse.json(result);
    }

    const [prop] = await db
      .select({ name: properties.name })
      .from(properties)
      .where(eq(properties.id, resident.primaryPropertyId))
      .limit(1);

    const onboardingUrl = resolveOnboardingAbsoluteUrl(
      request,
      result.onboardingPath
    );

    const whatsappDispatch =
      options.sendWhatsApp === false
        ? null
        : await dispatchResidentOnboardingWhatsApp(db, {
            organizationId: resident.organizationId,
            residentId: resident.id,
            residentUserId: resident.userId,
            residentName: resident.fullName,
            propertyName: prop?.name ?? null,
            registeredPhone: resident.phone,
            whatsappPhone: options.whatsappPhone,
            sendToRegisteredPhone: options.sendToRegisteredPhone,
            onboardingUrl,
            whatsappOptIn: resident.whatsappOptIn,
            dedupSeed: crypto.randomUUID().slice(0, 8),
          });

    return NextResponse.json({
      ...result,
      residentName: resident.fullName,
      registeredPhone: resident.phone,
      propertyName: prop?.name ?? null,
      whatsappDispatch,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
