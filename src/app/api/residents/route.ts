import { NextResponse } from "next/server";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  beds,
  organizations,
  properties,
  residentDocuments,
  residents,
  rooms,
  stays,
} from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import {
  dispatchResidentOnboardingWhatsApp,
  onboardingWhatsAppDispatchOptionsSchema,
  resolveAppBaseUrl,
  resolveOnboardingAbsoluteUrl,
  resolveWhatsAppAvailability,
} from "@/lib/notifications/whatsapp";
import { sendResidentOnboardingEmail } from "@/lib/notifications/email";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "resident:read", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const q = url.searchParams.get("q")?.trim();
    const status = url.searchParams.get("status")?.trim();
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const filters = [eq(residents.organizationId, ctx.organizationId)];
    if (propertyId) {
      filters.push(eq(residents.primaryPropertyId, propertyId));
    }
    if (
      status &&
      ["INVITED", "IN_PROGRESS", "SUBMITTED", "VERIFIED", "REJECTED"].includes(status)
    ) {
      filters.push(
        eq(
          residents.onboardingStatus,
          status as "INVITED" | "IN_PROGRESS" | "SUBMITTED" | "VERIFIED" | "REJECTED"
        )
      );
    }
    if (q) {
      const pattern = `%${q}%`;
      filters.push(
        or(
          ilike(residents.fullName, pattern),
          ilike(residents.phone, pattern),
          ilike(residents.email, pattern)
        )!
      );
    }

    const whereClause = and(...filters);

    const [totalRow] = await db
      .select({ value: count() })
      .from(residents)
      .where(whereClause);

    const rows = await db
      .select({
        id: residents.id,
        organizationId: residents.organizationId,
        primaryPropertyId: residents.primaryPropertyId,
        userId: residents.userId,
        fullName: residents.fullName,
        phone: residents.phone,
        email: residents.email,
        emergencyContactName: residents.emergencyContactName,
        emergencyContactPhone: residents.emergencyContactPhone,
        isMinor: residents.isMinor,
        onboardingStatus: residents.onboardingStatus,
        verificationNotes: residents.verificationNotes,
        whatsappOptIn: residents.whatsappOptIn,
        createdAt: residents.createdAt,
        updatedAt: residents.updatedAt,
      })
      .from(residents)
      .where(whereClause)
      .orderBy(desc(residents.createdAt))
      .limit(limit)
      .offset(offset);

    const residentIds = rows.map((r) => r.id);
    const [docs, activeStays, [orgRow]] = await Promise.all([
      residentIds.length > 0
        ? db
            .select()
            .from(residentDocuments)
            .where(
              and(
                eq(residentDocuments.organizationId, ctx.organizationId),
                inArray(residentDocuments.residentId, residentIds)
              )
            )
        : Promise.resolve([]),
      residentIds.length > 0
        ? db
            .select({
              id: stays.id,
              organizationId: stays.organizationId,
              propertyId: stays.propertyId,
              residentId: stays.residentId,
              residentName: residents.fullName,
              bedId: stays.bedId,
              bedCode: beds.bedCode,
              roomNumber: rooms.roomNumber,
              status: stays.status,
              monthlyRentPaise: stays.monthlyRentPaise,
              depositPaise: stays.depositPaise,
              checkInDate: stays.checkInDate,
            })
            .from(stays)
            .innerJoin(residents, eq(stays.residentId, residents.id))
            .innerJoin(beds, eq(stays.bedId, beds.id))
            .innerJoin(rooms, eq(beds.roomId, rooms.id))
            .where(
              and(
                eq(stays.organizationId, ctx.organizationId),
                eq(stays.status, "ACTIVE"),
                inArray(stays.residentId, residentIds)
              )
            )
        : Promise.resolve([]),
      db
        .select({
          whatsappEnabled: organizations.whatsappEnabled,
          whatsappPhoneNumberId: organizations.whatsappPhoneNumberId,
          whatsappBusinessNumber: organizations.whatsappBusinessNumber,
        })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1),
    ]);

    const whatsappAvailability = resolveWhatsAppAvailability(orgRow ?? null);

    return NextResponse.json({
      residents: rows.map((r) => ({
        ...r,
        hasOnboardingLink: r.onboardingStatus !== "VERIFIED",
      })),
      documents: docs,
      activeStays,
      whatsappAvailability: {
        active: whatsappAvailability.active,
        mode: whatsappAvailability.mode,
      },
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createResidentSchema = z
  .object({
    propertyId: z.string().uuid(),
    fullName: z.string().min(2).max(100),
    phone: z.string().min(10).max(15),
    email: z
      .union([z.string().email(), z.literal("")])
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    emergencyContactName: z.string().max(100).optional(),
    emergencyContactPhone: z.string().max(15).optional(),
    isMinor: z.boolean().optional(),
    createPortalAccount: z.boolean().optional(),
    portalPassword: z.string().min(8).optional(),
    sendEmail: z.boolean().optional(),
  })
  .extend(onboardingWhatsAppDispatchOptionsSchema.shape);

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const {
      whatsappPhone,
      sendToRegisteredPhone,
      sendWhatsApp,
      sendEmail,
      ...residentInput
    } = createResidentSchema.parse(await request.json());

    const result = await createOrResumeResidentOnboarding(db, ctx, residentInput);
    const { onboardingToken, ...safeResident } = result.resident;
    const onboardingPath = `/onboarding/${onboardingToken}`;
    const baseUrl = resolveAppBaseUrl(request);
    const onboardingUrl = resolveOnboardingAbsoluteUrl(request, onboardingPath);

    let propertyName: string | null = null;
    if (
      (sendWhatsApp !== false && result.resident.onboardingStatus !== "VERIFIED") ||
      (safeResident.email && sendEmail !== false)
    ) {
      const [prop] = await db
        .select({ name: properties.name })
        .from(properties)
        .where(eq(properties.id, result.resident.primaryPropertyId))
        .limit(1);
      propertyName = prop?.name ?? null;
    }

    let whatsappDispatch = null;
    if (sendWhatsApp !== false && result.resident.onboardingStatus !== "VERIFIED") {
      whatsappDispatch = await dispatchResidentOnboardingWhatsApp(db, {
        organizationId: result.resident.organizationId,
        residentId: result.resident.id,
        residentUserId: result.resident.userId,
        residentName: result.resident.fullName,
        propertyName,
        registeredPhone: result.resident.phone,
        whatsappPhone,
        sendToRegisteredPhone,
        onboardingUrl,
        whatsappOptIn: result.resident.whatsappOptIn,
        dedupSeed: onboardingToken.slice(-8),
      });
    }

    let emailDispatch = null;
    if (safeResident.email && sendEmail !== false) {
      emailDispatch = await sendResidentOnboardingEmail({
        to: safeResident.email,
        fullName: safeResident.fullName,
        propertyName,
        onboardingUrl,
        portalUrl: `${baseUrl.replace(/\/$/, "")}/portal`,
      }).catch(() => ({ sent: false, provider: "fallback_log" as const }));
    }

    return NextResponse.json(
      {
        resumed: result.resumed,
        resident: safeResident,
        onboardingPath,
        whatsappDispatch,
        emailDispatch,
      },
      { status: result.resumed ? 200 : 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
