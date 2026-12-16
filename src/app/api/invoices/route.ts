import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { invoices, properties, residents, users } from "@/db/schema";
import { buildSignedDocumentUrls } from "@/lib/auth/document-token";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { formatDateIN } from "@/lib/date";
import { getEnv } from "@/lib/env";
import { AppError, handleApiError } from "@/lib/errors";
import { formatINR } from "@/lib/money";
import { sendRentDueEmail } from "@/lib/notifications/email";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import {
  notifyGeneratedInvoicesWhatsApp,
  resolveAppBaseUrl,
  runInBatches,
} from "@/lib/notifications/whatsapp";
import { generateBillingCycleForProperty } from "@/lib/services/finance";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const { page, limit, offset } = parsePagination(url, 50, 100);

    if (ctx.activeRole === "RESIDENT") {
      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.userId, ctx.userId))
        .limit(1);
      if (!resident) {
        return NextResponse.json({
          invoices: [],
          pagination: buildPaginationMeta(page, limit, 0),
        });
      }
      const whereClause = eq(invoices.residentId, resident.id);
      const [totalRow] = await db
        .select({ value: count() })
        .from(invoices)
        .where(whereClause);
      const rows = await db
        .select()
        .from(invoices)
        .where(whereClause)
        .orderBy(desc(invoices.issuedAt))
        .limit(limit)
        .offset(offset);
      return NextResponse.json({
        invoices: rows,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      });
    }

    requirePermission(ctx, "invoice:read", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const whereClause = propertyId
      ? and(
          eq(invoices.organizationId, ctx.organizationId),
          eq(invoices.propertyId, propertyId)
        )
      : eq(invoices.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(invoices)
      .where(whereClause);

    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        residentId: invoices.residentId,
        residentName: residents.fullName,
        propertyId: invoices.propertyId,
        cycleKey: invoices.cycleKey,
        cycleType: invoices.cycleType,
        dueDate: invoices.dueDate,
        status: invoices.status,
        totalPaise: invoices.totalPaise,
        paidPaise: invoices.paidPaise,
        issuedAt: invoices.issuedAt,
      })
      .from(invoices)
      .innerJoin(residents, eq(invoices.residentId, residents.id))
      .where(whereClause)
      .orderBy(desc(invoices.issuedAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      invoices: rows,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const generateSchema = z.object({
  propertyId: z.string().uuid(),
  cycleDate: z.string().optional(),
  cycleType: z.enum(["MONTHLY", "QUARTERLY", "SEMESTER", "ANNUAL"]).optional(),
  dueInDays: z.number().int().min(1).max(30).optional(),
  extraChargePaise: z.number().int().min(0).optional(),
  extraChargeLabel: z.string().max(120).optional(),
  sendEmail: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = generateSchema.parse(await request.json());
    const result = await generateBillingCycleForProperty(db, ctx, {
      ...body,
      cycleDate: body.cycleDate ? new Date(body.cycleDate) : undefined,
    });
    const baseUrl = resolveAppBaseUrl(request);
    const whatsappSummary = await notifyGeneratedInvoicesWhatsApp(
      db,
      baseUrl,
      result.createdInvoiceIds
    ).catch(() => ({ whatsappSentCount: 0, whatsappReadyLinks: [] }));

    let emailSentCount = 0;
    const env = getEnv();
    const shouldSendEmails =
      body.sendEmail === true ||
      (body.sendEmail !== false && Boolean(env.RESEND_API_KEY && env.EMAIL_FROM));

    if (shouldSendEmails && result.createdInvoiceIds.length > 0) {
      const invRows = await db
        .select({
          invoiceId: invoices.id,
          organizationId: invoices.organizationId,
          invoiceNumber: invoices.invoiceNumber,
          cycleKey: invoices.cycleKey,
          totalPaise: invoices.totalPaise,
          paidPaise: invoices.paidPaise,
          dueDate: invoices.dueDate,
          residentName: residents.fullName,
          residentUserId: residents.userId,
          residentEmail: residents.email,
          userEmail: users.email,
          onboardingToken: residents.onboardingToken,
          onboardingStatus: residents.onboardingStatus,
          propertyName: properties.name,
        })
        .from(invoices)
        .innerJoin(residents, eq(invoices.residentId, residents.id))
        .leftJoin(users, eq(residents.userId, users.id))
        .innerJoin(properties, eq(invoices.propertyId, properties.id))
        .where(inArray(invoices.id, result.createdInvoiceIds));

      const cleanBase = baseUrl.replace(/\/$/, "");
      await runInBatches(invRows, 5, async (row) => {
        const recipientEmail = row.residentEmail ?? row.userEmail;
        const duePaise = Math.max(0, row.totalPaise - row.paidPaise);
        if (!recipientEmail || duePaise <= 0) return;
        const actionUrl = row.residentUserId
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
        const emailRes = await sendRentDueEmail({
          to: recipientEmail,
          fullName: row.residentName,
          propertyName: row.propertyName,
          invoiceNumber: row.invoiceNumber,
          cycleKey: row.cycleKey,
          dueAmountFormatted: formatINR(duePaise),
          dueDateFormatted: formatDateIN(row.dueDate),
          actionUrl,
          viewPdfUrl: pdfUrls.viewUrl,
          downloadPdfUrl: pdfUrls.downloadUrl,
          isNewInvoice: true,
          isOverdue: false,
        }).catch(() => ({ sent: false }));
        if (emailRes.sent) emailSentCount++;
      });
    }

    return NextResponse.json(
      { ...result, whatsappSummary, emailSentCount },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
