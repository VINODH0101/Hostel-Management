import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { verifyAndScanGatePass } from "@/lib/services/institutional";

const scanSchema = z.object({
  passCode: z.string().min(4),
  action: z.enum(["EXIT", "RETURN"]),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = scanSchema.parse(await request.json());
    const pass = await verifyAndScanGatePass(db, ctx, body.passCode, body.action);
    return NextResponse.json({ leavePass: pass });
  } catch (error) {
    return handleApiError(error);
  }
}
