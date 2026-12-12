import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import {
  createHealthSafeguardingRecord,
  listHealthSafeguardingRecords,
} from "@/lib/services/institutional";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId");
    if (!propertyId) throw new AppError("propertyId required", 400);

    const justification =
      url.searchParams.get("justification") ?? "Authorized officer review";
    const cases = await listHealthSafeguardingRecords(
      db,
      ctx,
      propertyId,
      justification
    );
    return NextResponse.json({ cases });
  } catch (error) {
    return handleApiError(error);
  }
}

const createCaseSchema = z.object({
  propertyId: z.string().uuid(),
  residentId: z.string().uuid(),
  caseType: z.enum(["MEDICAL_ALERT", "INCIDENT", "SAFEGUARDING"]),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  title: z.string().min(3).max(160),
  confidentialNotes: z.string().min(3).max(2000),
  emergencyInstructions: z.string().max(1000).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = createCaseSchema.parse(await request.json());
    const record = await createHealthSafeguardingRecord(db, ctx, body);
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
