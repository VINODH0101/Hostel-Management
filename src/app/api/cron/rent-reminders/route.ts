import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { type AuthContext } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { ForbiddenError, handleApiError } from "@/lib/errors";
import { dispatchBulkRentDueReminders } from "@/lib/services/operations";

function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = getEnv().CRON_SECRET?.trim();
  if (!cronSecret) return false;
  const authHeader = request.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;
  const customHeader = request.headers.get("x-cron-secret")?.trim() ?? null;
  return bearer === cronSecret || customHeader === cronSecret;
}

async function runScheduledReminders(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    throw new ForbiddenError("Valid CRON_SECRET authorization is required");
  }

  const url = new URL(request.url);
  const scopeParam = url.searchParams.get("scope");
  const scope = scopeParam === "OVERDUE_ONLY" ? "OVERDUE_ONLY" : "ALL_UNPAID";
  const includeEmail = url.searchParams.get("includeEmail") === "true";

  const orgRows = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(isNull(organizations.archivedAt));

  let totalSent = 0;
  let totalWhatsApp = 0;
  let totalEmail = 0;
  let totalDeduplicated = 0;

  for (const org of orgRows) {
    const systemCtx: AuthContext = {
      userId: "00000000-0000-0000-0000-000000000000",
      email: "cron@hostelops.system",
      fullName: "HostelOps Scheduler",
      preferredLanguage: "en",
      sessionId: "00000000-0000-0000-0000-000000000000",
      activeAssignmentId: "00000000-0000-0000-0000-000000000000",
      activeRole: "HOSTEL_OWNER",
      organizationId: org.id,
      propertyId: null,
      availableAssignments: [],
      supportGrantOrganizationId: null,
    };

    const res = await dispatchBulkRentDueReminders(db, systemCtx, {
      propertyId: null,
      scope,
      includeEmail,
    });
    totalSent += res.sentCount;
    totalWhatsApp += res.whatsappSentCount;
    totalEmail += res.emailSentCount;
    totalDeduplicated += res.deduplicatedCount;
  }

  return NextResponse.json({
    ok: true,
    organizationsProcessed: orgRows.length,
    scope,
    totalSent,
    totalWhatsApp,
    totalEmail,
    totalDeduplicated,
  });
}

export async function GET(request: Request) {
  try {
    return await runScheduledReminders(request);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    return await runScheduledReminders(request);
  } catch (error) {
    return handleApiError(error);
  }
}
