import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { dryRunMigration, parseCsvText } from "@/lib/services/migration";

const dryRunSchema = z.object({
  propertyId: z.string().uuid(),
  csvText: z.string().min(1),
  columnMapping: z.record(z.string(), z.string()).optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = dryRunSchema.parse(await request.json());
    const rows = parseCsvText(body.csvText);
    const result = await dryRunMigration(db, ctx, {
      propertyId: body.propertyId,
      rows,
      columnMapping: body.columnMapping,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
