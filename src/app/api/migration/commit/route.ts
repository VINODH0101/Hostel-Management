import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { commitMigrationBatch, parseCsvText } from "@/lib/services/migration";

const commitSchema = z.object({
  propertyId: z.string().uuid(),
  idempotencyKey: z.string().min(4).max(120),
  sourceRegisterName: z.string().min(2).max(120),
  asOfDate: z.string().min(4),
  csvText: z.string().min(1),
  columnMapping: z.record(z.string(), z.string()).optional(),
  skipInvalidRows: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = commitSchema.parse(await request.json());
    const rows = parseCsvText(body.csvText);
    const result = await commitMigrationBatch(db, ctx, {
      propertyId: body.propertyId,
      idempotencyKey: body.idempotencyKey,
      sourceRegisterName: body.sourceRegisterName,
      asOfDate: new Date(body.asOfDate),
      rows,
      columnMapping: body.columnMapping,
      skipInvalidRows: body.skipInvalidRows,
    });
    return NextResponse.json(result, { status: result.idempotentReplay ? 200 : 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
