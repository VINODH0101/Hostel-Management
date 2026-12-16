import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  notifyLeavePassDecisionWhatsApp,
  resolveAppBaseUrl,
} from "@/lib/notifications/whatsapp";
import {
  guardianDecideLeavePass,
  wardenDecideLeavePass,
} from "@/lib/services/institutional";

const decideSchema = z.object({
  actor: z.enum(["GUARDIAN", "WARDEN"]),
  decision: z.enum(["APPROVE", "REJECT", "REVOKE"]),
  reason: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const body = decideSchema.parse(await request.json());

    if (body.actor === "GUARDIAN") {
      if (body.decision === "REVOKE") {
        return NextResponse.json(
          { error: { code: "BAD_REQUEST", message: "Guardians can approve or reject" } },
          { status: 400 }
        );
      }
      const pass = await guardianDecideLeavePass(
        db,
        ctx,
        id,
        body.decision,
        body.reason
      );
      if (body.decision === "REJECT") {
        await notifyLeavePassDecisionWhatsApp(
          db,
          resolveAppBaseUrl(request),
          pass.id
        ).catch(() => null);
      }
      return NextResponse.json({ leavePass: pass });
    }

    const result = await wardenDecideLeavePass(
      db,
      ctx,
      id,
      body.decision,
      body.reason
    );
    await notifyLeavePassDecisionWhatsApp(
      db,
      resolveAppBaseUrl(request),
      result.pass.id
    ).catch(() => null);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
