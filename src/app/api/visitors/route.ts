import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { visitorLogs } from "@/db/schema";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { buildPaginationMeta, parsePagination } from "@/lib/pagination";
import { logVisitorActivity } from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    requirePermission(ctx, "visitor:manage", {
      organizationId: ctx.organizationId,
    });
    if (!ctx.organizationId) throw new AppError("Organization required", 400);

    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    const openOnly = url.searchParams.get("openOnly") === "true";
    const { page, limit, offset } = parsePagination(url, 50, 100);

    const whereClause = and(
      eq(visitorLogs.organizationId, ctx.organizationId),
      propertyId ? eq(visitorLogs.propertyId, propertyId) : undefined,
      openOnly ? inArray(visitorLogs.status, ["CHECKED_IN", "EXPECTED"]) : undefined
    );

    const [totalRow] = await db
      .select({ value: count() })
      .from(visitorLogs)
      .where(whereClause);

    const logs = await db
      .select()
      .from(visitorLogs)
      .where(whereClause)
      .orderBy(desc(visitorLogs.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json({
      visitors: logs,
      pagination: buildPaginationMeta(page, limit, Number(totalRow?.value ?? 0)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const visitorSchema = z.object({
  propertyId: z.string().uuid(),
  residentId: z.string().uuid().nullable().optional(),
  visitorName: z.string().min(2).max(100),
  visitorPhone: z.string().min(8).max(15),
  purpose: z.string().min(2).max(200),
  idRefMasked: z.string().max(40).optional(),
  action: z.enum(["CHECK_IN", "DENY", "CHECK_OUT"]),
  visitorLogId: z.string().uuid().optional(),
  denialReason: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = visitorSchema.parse(await request.json());
    const visitor = await logVisitorActivity(db, ctx, body);
    return NextResponse.json({ visitor }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
