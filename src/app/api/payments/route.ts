import { NextResponse } from "next/server";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { payments, residents } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import {
  notifyPaymentReceiptWhatsApp,
  resolveAppBaseUrl,
} from "@/lib/notifications/whatsapp";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { resolvePaymentGatewayCapabilities } from "@/lib/payments/gateway";
import {
  createOnlineGatewayCheckout,
  recordConfirmedPayment,
} from "@/lib/services/finance";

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
          payments: [],
          pagination: buildPaginationMeta(page, limit, 0),
          gatewayCapabilities: resolvePaymentGatewayCapabilities(),
        });
      }
      const whereClause = eq(payments.residentId, resident.id);
      const [totalRow] = await db
        .select({ value: count() })
        .from(payments)
        .where(whereClause);
      const rows = await db
        .select()
        .from(payments)
        .where(whereClause)
        .orderBy(desc(payments.createdAt))
        .limit(limit)
        .offset(offset);
      return NextResponse.json({
        payments: rows,
        pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
        gatewayCapabilities: resolvePaymentGatewayCapabilities(),
      });
    }

    requirePermission(ctx, "payment:read", {
      organizationId: ctx.organizationId,
      propertyId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const whereClause = propertyId
      ? and(
          eq(payments.organizationId, ctx.organizationId),
          eq(payments.propertyId, propertyId)
        )
      : eq(payments.organizationId, ctx.organizationId);

    const [totalRow] = await db
      .select({ value: count() })
      .from(payments)
      .where(whereClause);

    const rows = await db
      .select({
        id: payments.id,
        receiptNumber: payments.receiptNumber,
        residentId: payments.residentId,
        residentName: residents.fullName,
        propertyId: payments.propertyId,
        method: payments.method,
        status: payments.status,
        category: payments.category,
        amountPaise: payments.amountPaise,
        gatewayFeePaise: payments.gatewayFeePaise,
        netAmountPaise: payments.netAmountPaise,
        utrReference: payments.utrReference,
        gatewayOrderId: payments.gatewayOrderId,
        gatewayPaymentId: payments.gatewayPaymentId,
        paidAt: payments.paidAt,
        reversedAt: payments.reversedAt,
        reversalReason: payments.reversalReason,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(residents, eq(payments.residentId, residents.id))
      .where(whereClause)
      .orderBy(desc(payments.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      payments: rows,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
      gatewayCapabilities: resolvePaymentGatewayCapabilities(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const createPaymentSchema = z.object({
  mode: z.enum(["OFFLINE_OR_PROOF", "ONLINE_GATEWAY_ORDER"]).default("OFFLINE_OR_PROOF"),
  residentId: z.string().uuid(),
  stayId: z.string().uuid().nullable().optional(),
  amountPaise: z.number().int().positive(),
  method: z.enum(["UPI", "CARD", "NETBANKING", "CASH", "BANK_TRANSFER"]),
  category: z.enum(["RENT_DUES", "SECURITY_DEPOSIT", "ADVANCE"]).optional(),
  idempotencyKey: z.string().min(4).max(120),
  utrReference: z.string().max(120).optional(),
  targetInvoiceId: z.string().uuid().optional(),
  asProofPending: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createPaymentSchema.parse(await request.json());

    if (body.mode === "ONLINE_GATEWAY_ORDER") {
      if (body.method === "CASH" || body.method === "BANK_TRANSFER") {
        throw new AppError("Online order requires UPI, CARD, or NETBANKING", 422);
      }
      const { payment, gatewayCheckout } = await createOnlineGatewayCheckout(
        db,
        ctx,
        {
          residentId: body.residentId,
          stayId: body.stayId,
          amountPaise: body.amountPaise,
          method: body.method,
          idempotencyKey: body.idempotencyKey,
        }
      );
      return NextResponse.json({ payment, gatewayCheckout }, { status: 201 });
    }

    const result = await recordConfirmedPayment(db, ctx, body);
    const whatsappReceipt =
      result.payment.status === "SUCCEEDED"
        ? await notifyPaymentReceiptWhatsApp(
            db,
            resolveAppBaseUrl(request),
            result.payment.id
          ).catch(() => null)
        : null;

    return NextResponse.json(
      { ...result, whatsappReceipt },
      { status: result.idempotentReplay ? 200 : 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
