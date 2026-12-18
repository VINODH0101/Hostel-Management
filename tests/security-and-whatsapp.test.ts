import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { SignJWT } from "jose";
import type { AppDatabase } from "@/db";
import {
  buildings,
  floors,
  notificationOutbox,
  residents,
  roleAssignments,
  users,
} from "@/db/schema";
import nextConfig from "../next.config";
import manifest from "@/app/manifest";
import { buildAndroidAssetLinks } from "@/lib/pwa/assetlinks";
import {
  ANDROID_APK_CONTENT_TYPE,
  buildAndroidApkDownloadResponse,
  getAndroidApkInfo,
  isSafeApkTargetUrl,
} from "@/lib/pwa/apk";
import {
  buildSignedDocumentUrls,
  createDocumentAccessToken,
  verifyDocumentAccessToken,
} from "@/lib/auth/document-token";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import {
  createPasswordSetupToken,
  validatePasswordSetupToken,
  verifyAndConsumePasswordSetupToken,
} from "@/lib/auth/password-reset";
import { verifyPassword } from "@/lib/auth/session";
import { AppError, ConflictError, ForbiddenError } from "@/lib/errors";
import {
  sendPasswordSetupEmail,
  sendResidentOnboardingEmail,
  sendStaffInviteEmail,
} from "@/lib/notifications/email";
import {
  dispatchDirectResidentWhatsApp,
  dispatchResidentOnboardingWhatsApp,
  notifyGeneratedInvoicesWhatsApp,
  notifyLeavePassDecisionWhatsApp,
  notifyPaymentReceiptWhatsApp,
  notifyTicketUpdateWhatsApp,
  processMetaWhatsAppWebhookEvent,
  resolveAppBaseUrl,
  sendWhatsAppWithFallback,
} from "@/lib/notifications/whatsapp";
import {
  applyForLeavePass,
  guardianDecideLeavePass,
  linkGuardianToResident,
  wardenDecideLeavePass,
} from "@/lib/services/institutional";
import { createRoomWithBeds, checkInResident } from "@/lib/services/beds";
import {
  generateBillingCycleForProperty,
  recordConfirmedPayment,
} from "@/lib/services/finance";
import {
  createMaintenanceTicket,
  dispatchBulkRentDueReminders,
  dispatchOverdueReminders,
  getCommandCenterSnapshot,
  publishAnnouncementAndNotify,
  transitionMaintenanceTicket,
} from "@/lib/services/operations";
import {
  acceptStaffInvitation,
  createPropertyWithHierarchy,
  inviteStaffMember,
  issueEmailVerificationToken,
  registerOrganizationWithOwner,
  updateOrganizationWhatsAppSettings,
  verifyUserEmailByToken,
} from "@/lib/services/organization";
import {
  createOrResumeResidentOnboarding,
  regenerateResidentOnboardingLink,
  resumeOnboardingByToken,
  verifyResidentOnboarding,
} from "@/lib/services/residents";
import { readPrivateUpload, resolveStorageBackend, savePrivateUpload } from "@/lib/storage";
import { detectFileTypeFromBytes } from "@/lib/storage/validation";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Security, Email Verification, Object Storage & WhatsApp Fallback", () => {
  let db: AppDatabase;
  let cleanup: () => Promise<void>;
  const origFetch = globalThis.fetch;
  const origEnvSnapshot = { ...process.env };

  beforeEach(async () => {
    const setup = await createMigratedTestDb();
    db = setup.db;
    cleanup = setup.cleanup;
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    process.env = { ...origEnvSnapshot };
    await cleanup();
  });

  it("enforces overview RBAC, resident ticket property & lifecycle rules, and onboarding link rotation", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Guardian Watch Hostels",
      contactEmail: "owner@gwatch.in",
      contactPhone: "9888811111",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Property A",
      propertyCode: "PWA",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "HSR",
      tier: "PROFESSIONAL",
    });
    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);

    const propB = await createPropertyWithHierarchy(db, ownerCtx, {
      name: "Property B",
      code: "PWB",
      mode: "PG",
      addressLine: "Indiranagar",
      city: "Bengaluru",
      state: "Karnataka",
    });

    // Overview command center forbidden for guardian, resident, and maintenance staff
    const guardianCtx = makeTestCtx(org.owner.id, "PARENT_GUARDIAN", org.org.id);
    const residentUnauthorizedCtx = makeTestCtx(org.owner.id, "RESIDENT", org.org.id);
    const maintCtx = makeTestCtx(org.owner.id, "MAINTENANCE_STAFF", org.org.id, org.property.id);

    await expect(getCommandCenterSnapshot(db, guardianCtx)).rejects.toThrow(ForbiddenError);
    await expect(getCommandCenterSnapshot(db, residentUnauthorizedCtx)).rejects.toThrow(ForbiddenError);
    await expect(getCommandCenterSnapshot(db, maintCtx)).rejects.toThrow(ForbiddenError);

    // Owner allowed
    const snap = await getCommandCenterSnapshot(db, ownerCtx, org.property.id);
    expect(snap.occupancy.physicalCapacity).toBe(0);

    // Resident on Property A
    const [bldgA] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, org.property.id));
    const [floorA] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, org.property.id));
    const roomA = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldgA!.id,
      floorId: floorA!.id,
      roomNumber: "A101",
      roomTypeName: "Twin",
      capacity: 2,
      monthlyRentPaise: 900_000,
      depositPaise: 1_000_000,
    });

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Neha Singh",
      phone: "9777700001",
      email: "neha@gwatch.in",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9777700002",
      createPortalAccount: true,
    });
    await checkInResident(db, ownerCtx, {
      bedId: roomA.beds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
    });

    const resCtx = makeTestCtx(resident.userId!, "RESIDENT", org.org.id, org.property.id);

    // Resident CANNOT create maintenance ticket in Property B
    await expect(
      createMaintenanceTicket(db, resCtx, {
        propertyId: propB.id,
        category: "PLUMBING",
        priority: "MEDIUM",
        title: "Cross-property spoof",
        description: "Should be denied",
      })
    ).rejects.toThrow(ForbiddenError);

    // Resident creates ticket in Property A
    const ticket = await createMaintenanceTicket(db, resCtx, {
      propertyId: org.property.id,
      roomId: roomA.room.id,
      category: "PLUMBING",
      priority: "HIGH",
      title: "Sink leak",
      description: "Bathroom tap leaking",
    });

    // Resident CANNOT close an OPEN ticket before staff resolves it
    await expect(
      transitionMaintenanceTicket(db, resCtx, {
        ticketId: ticket.id,
        nextStatus: "CLOSED",
        comment: "Trying premature close",
      })
    ).rejects.toThrow(ForbiddenError);

    // After staff resolves, resident CAN close it
    await transitionMaintenanceTicket(db, ownerCtx, {
      ticketId: ticket.id,
      nextStatus: "RESOLVED",
      comment: "Replaced washer",
    });
    const closed = await transitionMaintenanceTicket(db, resCtx, {
      ticketId: ticket.id,
      nextStatus: "CLOSED",
      comment: "Confirmed fixed",
    });
    expect(closed.status).toBe("CLOSED");

    // Onboarding link rotation works while non-verified, rejected once verified
    const link1 = await regenerateResidentOnboardingLink(db, ownerCtx, resident.id);
    expect(link1.onboardingPath).toContain("/onboarding/ONB-");

    await db
      .update(residents)
      .set({ onboardingStatus: "VERIFIED" })
      .where(eq(residents.id, resident.id));

    await expect(
      regenerateResidentOnboardingLink(db, ownerCtx, resident.id)
    ).rejects.toThrow(ConflictError);
  });

  it("verifies registration email tokens once, blocks expired tokens, enforces rate limits, and configures security headers", async () => {
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Verified Estates",
      contactEmail: "verify@estates.in",
      contactPhone: "9888822222",
      ownerName: "Owner Verify",
      password: "Password@123",
      propertyName: "Estates One",
      propertyCode: "EST1",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Viman Nagar",
    });

    expect(reg.owner.emailVerifiedAt).toBeNull();
    expect(reg.verificationToken.length).toBeGreaterThan(20);

    // Verify succeeds once
    const verified = await verifyUserEmailByToken(db, reg.verificationToken);
    expect(verified.email).toBe("verify@estates.in");
    expect(verified.emailVerifiedAt).not.toBeNull();

    // Token cannot be reused
    await expect(verifyUserEmailByToken(db, reg.verificationToken)).rejects.toThrow(AppError);

    // Rate limiting blocks past limit with 429
    for (let i = 0; i < 3; i++) {
      await enforceRateLimit(db, {
        action: "test_bucket",
        identifier: "1.2.3.4",
        limit: 3,
        windowMs: 60_000,
      });
    }
    await expect(
      enforceRateLimit(db, {
        action: "test_bucket",
        identifier: "1.2.3.4",
        limit: 3,
        windowMs: 60_000,
      })
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });

    // Resend verification returns null for already verified user
    const reissued = await issueEmailVerificationToken(db, "verify@estates.in");
    expect(reissued).toBeNull();

    // Next.js security headers cover clickjacking, MIME sniffing, CSP, HSTS
    const headersResult = await nextConfig.headers?.();
    const rootRule = headersResult?.[0];
    expect(rootRule?.source).toBe("/:path*");
    const byKey = new Map(rootRule?.headers.map((h) => [h.key, h.value]) ?? []);
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(byKey.get("Strict-Transport-Security")).toContain("max-age=");
    expect(byKey.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  it("supports database fallback, Vercel Blob REST, and S3 SigV4 storage backends", async () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const storageOrg = await registerOrganizationWithOwner(db, {
      orgName: "Storage Org",
      contactEmail: "owner@storageorg.in",
      contactPhone: "9888844444",
      ownerName: "Owner Storage",
      password: "Password@123",
      propertyName: "Storage House",
      propertyCode: "STR1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "Indiranagar",
    });
    const orgId = storageOrg.org.id;

    // 1. Database fallback storage
    process.env.UPLOAD_STORAGE = "database";
    expect(resolveStorageBackend()).toBe("database");
    const dbSaved = await savePrivateUpload(
      orgId,
      "kyc",
      { name: "doc.png", type: "image/png", buffer: validPng },
      db
    );
    expect(dbSaved.storageKey.startsWith("db:")).toBe(true);
    const dbRead = await readPrivateUpload(dbSaved.storageKey, db);
    expect(dbRead.equals(validPng)).toBe(true);

    // 2. Vercel Blob REST backend (mocked fetch)
    process.env.UPLOAD_STORAGE = "vercel-blob";
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
    expect(resolveStorageBackend()).toBe("vercel-blob");

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("blob.vercel-storage.com") && init?.method === "PUT") {
        return new Response(
          JSON.stringify({ url: "https://test-store.private.blob.vercel-storage.com/k.png" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(validPng, { status: 200 });
    }) as typeof fetch;

    const blobSaved = await savePrivateUpload(
      orgId,
      "kyc",
      { name: "doc.png", type: "image/png", buffer: validPng },
      db
    );
    expect(blobSaved.storageKey.startsWith("blob:")).toBe(true);
    const blobRead = await readPrivateUpload(blobSaved.storageKey, db);
    expect(blobRead.equals(validPng)).toBe(true);

    // 3. S3 SigV4 backend (mocked fetch verifying AWS4-HMAC-SHA256 signature header)
    process.env.UPLOAD_STORAGE = "s3";
    process.env.S3_BUCKET = "hostelops-kyc";
    process.env.S3_REGION = "ap-south-1";
    process.env.S3_ACCESS_KEY_ID = "AKIAIOSFODNN7EXAMPLE";
    process.env.S3_SECRET_ACCESS_KEY = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    delete process.env.S3_ENDPOINT;
    expect(resolveStorageBackend()).toBe("s3");

    let sawSigV4 = false;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (headers.get("Authorization")?.startsWith("AWS4-HMAC-SHA256 ")) {
        sawSigV4 = true;
      }
      if (init?.method === "PUT") {
        return new Response("", { status: 200 });
      }
      return new Response(validPng, { status: 200 });
    }) as typeof fetch;

    const s3Saved = await savePrivateUpload(
      orgId,
      "kyc",
      { name: "doc.png", type: "image/png", buffer: validPng },
      db
    );
    expect(sawSigV4).toBe(true);
    expect(s3Saved.storageKey.startsWith("s3:")).toBe(true);
    const s3Read = await readPrivateUpload(s3Saved.storageKey, db);
    expect(s3Read.equals(validPng)).toBe(true);
  });

  it("delivers via Meta WhatsApp Cloud API when linked/configured and falls back to IN_APP when unavailable", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Messaging Hostels",
      contactEmail: "owner@messaging.in",
      contactPhone: "9888833333",
      ownerName: "Owner Msg",
      password: "Password@123",
      propertyName: "Msg Hostel",
      propertyCode: "MSG1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "BTM",
    });
    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);

    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, org.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, org.property.id));
    const room = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "M101",
      roomTypeName: "Twin",
      capacity: 2,
      monthlyRentPaise: 900_000,
      depositPaise: 1_000_000,
    });

    const { resident: rOptIn } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Opted In User",
      phone: "9812345670",
      email: "optin@messaging.in",
      emergencyContactName: "P1",
      emergencyContactPhone: "9812345671",
      createPortalAccount: true,
    });
    await checkInResident(db, ownerCtx, {
      bedId: room.beds[0]!.id,
      residentId: rOptIn.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-10-01T00:00:00Z"),
      backdateAuthorizationReason: "Overdue invoice setup",
    });

    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-10-01T06:00:00Z"),
      dueInDays: 5,
    });

    // Scenario 1: WhatsApp Cloud API NOT configured -> automatic IN_APP fallback with wa.me link
    delete process.env.WHATSAPP_CLOUD_API_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;

    const fallbackRun = await dispatchOverdueReminders(
      db,
      ownerCtx,
      org.property.id,
      new Date("2026-10-15T10:00:00Z")
    );
    expect(fallbackRun.sentCount).toBe(1);
    expect(fallbackRun.whatsappSentCount).toBe(0);
    expect(fallbackRun.fallbackInAppCount).toBe(1);

    const [fallbackOutbox] = await db
      .select()
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.recipientUserId, rOptIn.userId!),
          eq(notificationOutbox.channel, "IN_APP")
        )
      );
    expect(fallbackOutbox?.status).toBe("FALLBACK_IN_APP");
    expect((fallbackOutbox?.deliveryMetadata as { manualWaUrl?: string } | null)?.manualWaUrl).toContain(
      "https://wa.me/919812345670"
    );

    // Scenario 2: Configure & Link WhatsApp -> dispatches over Graph API and stores wamid
    await updateOrganizationWhatsAppSettings(db, ownerCtx, {
      whatsappEnabled: true,
      whatsappPhoneNumberId: "10987654321",
      whatsappBusinessNumber: "+919888833333",
    });
    process.env.WHATSAPP_CLOUD_API_TOKEN = "meta-test-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "10987654321";

    let graphCalls = 0;
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes("graph.facebook.com")) {
        graphCalls++;
        return new Response(
          JSON.stringify({ messages: [{ id: "wamid.HBgMOTE5ODEyMzQ1Njcw" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const liveRun = await dispatchOverdueReminders(
      db,
      ownerCtx,
      org.property.id,
      new Date("2026-10-16T10:00:00Z")
    );
    expect(graphCalls).toBe(1);
    expect(liveRun.whatsappSentCount).toBe(1);
    expect(liveRun.fallbackInAppCount).toBe(0);

    // Scenario 3: Meta Graph API outage (500) -> falls back to IN_APP transparently
    globalThis.fetch = (async () => {
      return new Response(JSON.stringify({ error: { message: "Meta rate limit" } }), {
        status: 500,
      });
    }) as typeof fetch;

    const outageDispatch = await sendWhatsAppWithFallback(db, {
      organizationId: org.org.id,
      recipientUserId: rOptIn.userId!,
      recipientPhone: rOptIn.phone,
      whatsappOptIn: true,
      dedupKey: "OUTAGE_TEST:1",
      previewTitle: "Urgent Notice",
      safeBody: "Water maintenance",
      orgWhatsApp: {
        whatsappEnabled: true,
        whatsappPhoneNumberId: "10987654321",
        whatsappBusinessNumber: "+919888833333",
      },
    });
    expect(outageDispatch.deliveredVia).toBe("IN_APP_FALLBACK");
    expect(outageDispatch.status).toBe("FALLBACK_IN_APP");

    // Scenario 4: Announcement with sendWhatsApp=true while resident opted out
    await db
      .update(residents)
      .set({ whatsappOptIn: false })
      .where(eq(residents.id, rOptIn.id));
    await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: org.property.id,
      targetRoles: ["RESIDENT"],
      title: "Gate curfew reminder",
      body: "Main gate closes at 11 PM IST",
      isUrgent: false,
      sendWhatsApp: true,
    });
    // Ensure at least one IN_APP record exists for the announcement without throwing
    const allOutbox = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.recipientUserId, rOptIn.userId!));
    expect(allOutbox.some((n) => n.safeBody === "Gate curfew reminder")).toBe(true);
  });

  it("dispatches resident onboarding links to a dedicated WhatsApp number and/or registered phone without requiring portal userId", async () => {
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Dual Phone Hostels",
      contactEmail: "owner@dualphoneready.in",
      contactPhone: "9877700001",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Maple Wings",
      propertyCode: "MW01",
      mode: "PG",
      city: "Jaipur",
      state: "Rajasthan",
      addressLine: "C-Scheme",
    });

    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    // Resident invited without email -> userId is null
    const invited = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Kabir Malhotra",
      phone: "9811223344",
      createPortalAccount: false,
    });
    expect(invited.resident.userId).toBeNull();

    const onboardingUrl = `https://hostelops.test/onboarding/${invited.resident.onboardingToken}`;

    // 1. Fallback mode (Cloud API not configured): prepares separate wa.me links for both numbers
    const fallbackDual = await dispatchResidentOnboardingWhatsApp(db, {
      organizationId: reg.org.id,
      residentId: invited.resident.id,
      residentUserId: invited.resident.userId,
      residentName: invited.resident.fullName,
      propertyName: reg.property.name,
      registeredPhone: invited.resident.phone,
      whatsappPhone: "9899887766",
      sendToRegisteredPhone: true,
      onboardingUrl,
      dedupSeed: "fallback-dual",
    });
    expect(fallbackDual.cloudApiActive).toBe(false);
    expect(fallbackDual.mode).toBe("IN_APP_FALLBACK");
    expect(fallbackDual.deliveries).toHaveLength(2);
    expect(fallbackDual.deliveries.map((d) => d.target)).toEqual([
      "WHATSAPP",
      "REGISTERED",
    ]);
    expect(fallbackDual.deliveries[0]!.normalizedPhone).toBe("919899887766");
    expect(fallbackDual.deliveries[0]!.deliveredVia).toBe("MANUAL_LINK_READY");
    expect(fallbackDual.deliveries[0]!.manualWaUrl).toContain("https://wa.me/919899887766");
    expect(fallbackDual.deliveries[1]!.normalizedPhone).toBe("919811223344");
    expect(fallbackDual.deliveries[1]!.manualWaUrl).toContain("https://wa.me/919811223344");

    // 2. Identical normalized numbers deduplicate to 1 target
    const deduplicated = await dispatchResidentOnboardingWhatsApp(db, {
      organizationId: reg.org.id,
      residentId: invited.resident.id,
      residentUserId: null,
      residentName: invited.resident.fullName,
      registeredPhone: "9811223344",
      whatsappPhone: "+91 98112 23344",
      sendToRegisteredPhone: true,
      onboardingUrl,
      dedupSeed: "dedup-check",
    });
    expect(deduplicated.deliveries).toHaveLength(1);
    expect(deduplicated.deliveries[0]!.target).toBe("WHATSAPP");

    // 3. Live Cloud API mode dispatches to both distinct numbers safely with null userId
    await updateOrganizationWhatsAppSettings(db, ownerCtx, {
      whatsappEnabled: true,
      whatsappPhoneNumberId: "10987654321",
      whatsappBusinessNumber: "+919877700001",
    });
    process.env.WHATSAPP_CLOUD_API_TOKEN = "meta-test-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "10987654321";

    const recipientsSent: string[] = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { to?: string };
      if (payload.to) recipientsSent.push(payload.to);
      return new Response(
        JSON.stringify({ messages: [{ id: `wamid.${recipientsSent.length}` }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const liveDual = await dispatchResidentOnboardingWhatsApp(db, {
      organizationId: reg.org.id,
      residentId: invited.resident.id,
      residentUserId: null,
      residentName: invited.resident.fullName,
      propertyName: reg.property.name,
      registeredPhone: "9811223344",
      whatsappPhone: "9899887766",
      sendToRegisteredPhone: true,
      onboardingUrl,
      dedupSeed: "live-dual",
    });
    expect(liveDual.cloudApiActive).toBe(true);
    expect(liveDual.deliveries).toHaveLength(2);
    expect(liveDual.deliveries.every((d) => d.deliveredVia === "WHATSAPP")).toBe(true);
    expect(recipientsSent).toEqual(["919899887766", "919811223344"]);

    // 4. WhatsApp-only toggle sends strictly to WhatsApp number
    recipientsSent.length = 0;
    const whatsappOnly = await dispatchResidentOnboardingWhatsApp(db, {
      organizationId: reg.org.id,
      residentId: invited.resident.id,
      residentUserId: null,
      residentName: invited.resident.fullName,
      registeredPhone: "9811223344",
      whatsappPhone: "9899887766",
      sendToRegisteredPhone: false,
      onboardingUrl,
      dedupSeed: "wa-only",
    });
    expect(whatsappOnly.deliveries).toHaveLength(1);
    expect(recipientsSent).toEqual(["919899887766"]);

    // 5. Direct WhatsApp alerts & announcements deliver to verified/valid registered phones
    recipientsSent.length = 0;
    const directDispatch = await dispatchDirectResidentWhatsApp(db, {
      organizationId: reg.org.id,
      residentId: invited.resident.id,
      residentUserId: null,
      registeredPhone: "9811223344",
      whatsappPhone: "9811223344",
      sendToRegisteredPhone: true,
      messageText: "Water maintenance scheduled from 2 PM to 4 PM.",
      dedupSeed: "direct-1",
    });
    expect(directDispatch.cloudApiActive).toBe(true);
    expect(recipientsSent).toEqual(["919811223344"]);

    const notice = (await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: reg.property.id,
      targetRoles: ["ALL"],
      title: "Water Tank Cleaning",
      body: "Supply pauses between 2 PM and 4 PM today.",
      isUrgent: true,
      sendWhatsApp: true,
    })) as { whatsappStats?: { whatsappReadyLinks: Array<{ phone: string; manualWaUrl: string }> } };
    expect(
      notice.whatsappStats?.whatsappReadyLinks.some(
        (l) => l.phone === "9811223344" && l.manualWaUrl.includes("Water%20Tank%20Cleaning")
      )
    ).toBe(true);
  });

  it("provisions resident portal login during onboarding and sends WhatsApp rent bill & receipt links", async () => {
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Full Flow Hostels",
      contactEmail: "owner@fullflow.in",
      contactPhone: "9877700010",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Cedar Court",
      propertyCode: "CED1",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Kothrud",
    });
    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, reg.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, reg.property.id));
    const room = await createRoomWithBeds(db, ownerCtx, {
      propertyId: reg.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "C101",
      roomTypeName: "Single",
      capacity: 1,
      monthlyRentPaise: 1_000_000,
      depositPaise: 1_000_000,
    });

    // 1. Add resident with Name + Phone only
    const created = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Neha Kapoor",
      phone: "9811199988",
      createPortalAccount: true,
    });
    expect(created.resident.userId).toBeNull();

    // 2. Resident fills Email + Password in Express Onboarding -> creates portal login automatically
    const completed = await resumeOnboardingByToken(
      db,
      created.resident.onboardingToken,
      {
        email: "neha@resident.in",
        portalPassword: "NehaPass@2026",
        acceptAgreement: true,
        submitForVerification: true,
      }
    );
    expect(completed.userId).toBeTruthy();

    const [portalUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, completed.userId!));
    expect(portalUser?.email).toBe("neha@resident.in");
    expect(portalUser?.emailVerifiedAt).not.toBeNull();
    expect(await verifyPassword("NehaPass@2026", portalUser!.passwordHash)).toBe(true);

    // 3. Check-in + Monthly Rent Bill -> sends WhatsApp message containing portal payment link
    await checkInResident(db, ownerCtx, {
      residentId: completed.id,
      bedId: room.beds[0]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Cycle setup",
    });
    const billing = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: reg.property.id,
      cycleDate: new Date("2026-12-02T00:00:00Z"),
    });

    await updateOrganizationWhatsAppSettings(db, ownerCtx, {
      whatsappEnabled: true,
      whatsappPhoneNumberId: "10987654321",
      whatsappBusinessNumber: "+919877700010",
    });
    process.env.WHATSAPP_CLOUD_API_TOKEN = "meta-test-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "10987654321";

    const dispatchedTexts: string[] = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        text?: { body?: string };
      };
      if (payload.text?.body) dispatchedTexts.push(payload.text.body);
      return new Response(
        JSON.stringify({ messages: [{ id: `wamid.${dispatchedTexts.length}` }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const billWa = await notifyGeneratedInvoicesWhatsApp(
      db,
      "https://app.hostelops.in",
      billing.createdInvoiceIds
    );
    expect(billWa.whatsappSentCount).toBe(1);
    expect(dispatchedTexts[0]).toContain("https://app.hostelops.in/portal");

    // 4. Rent Payment Confirmed -> sends WhatsApp Receipt link automatically
    const paid = await recordConfirmedPayment(db, ownerCtx, {
      residentId: completed.id,
      amountPaise: 1_000_000,
      method: "UPI",
      idempotencyKey: "pay-neha-dec",
    });
    const receiptWa = await notifyPaymentReceiptWhatsApp(
      db,
      "https://app.hostelops.in",
      paid.payment.id
    );
    expect(receiptWa.deliveredVia).toBe("WHATSAPP");
    expect(receiptWa.receiptNumber).toBe(paid.payment.receiptNumber);
    expect(dispatchedTexts[1]).toContain(paid.payment.receiptNumber);
    expect(dispatchedTexts[1]).toContain(
      `https://app.hostelops.in/api/payments/${paid.payment.id}/receipt`
    );
  });

  it("sends bulk rent due reminders, bulk notices to no-login residents, Meta templates, and resident onboarding emails", async () => {
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Bulk Reach Hostels",
      contactEmail: "owner@bulkreach.in",
      contactPhone: "9877700020",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Lotus PG",
      propertyCode: "LOT1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "HSR Sector 2",
    });
    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, reg.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, reg.property.id));
    const room = await createRoomWithBeds(db, ownerCtx, {
      propertyId: reg.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "L101",
      roomTypeName: "Triple",
      capacity: 3,
      monthlyRentPaise: 900_000,
      depositPaise: 900_000,
    });

    // Resident 1: Portal-linked with email
    const rPortal = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Asha Mehta",
      phone: "9811100001",
      email: "asha@bulkreach.in",
      createPortalAccount: true,
    });
    // Resident 2: Phone-only (userId === null), unpaid
    const rPhoneOnly = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Vikram Rao",
      phone: "9811100002",
      createPortalAccount: false,
    });
    // Resident 3: Portal-linked, will pay before bulk reminder (must be auto-suppressed)
    const rPaid = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Meena Nair",
      phone: "9811100003",
      email: "meena@bulkreach.in",
      createPortalAccount: true,
    });

    await checkInResident(db, ownerCtx, {
      residentId: rPortal.resident.id,
      bedId: room.beds[0]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Test cycle",
    });
    await checkInResident(db, ownerCtx, {
      residentId: rPhoneOnly.resident.id,
      bedId: room.beds[1]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Test cycle",
    });
    await checkInResident(db, ownerCtx, {
      residentId: rPaid.resident.id,
      bedId: room.beds[2]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Test cycle",
    });

    const billing = await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: reg.property.id,
      cycleDate: new Date("2026-12-01T06:00:00Z"),
      dueInDays: 10,
    });
    expect(billing.createdCount).toBe(3);

    // Mark Meena's invoice PAID so bulk rent reminder auto-suppresses her
    await recordConfirmedPayment(db, ownerCtx, {
      residentId: rPaid.resident.id,
      amountPaise: 900_000,
      method: "UPI",
      idempotencyKey: "paid-meena-dec",
    });

    await updateOrganizationWhatsAppSettings(db, ownerCtx, {
      whatsappEnabled: true,
      whatsappPhoneNumberId: "10987654321",
      whatsappBusinessNumber: "+919877700020",
    });
    process.env.WHATSAPP_CLOUD_API_TOKEN = "meta-test-token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "10987654321";
    process.env.WHATSAPP_RENT_TEMPLATE_NAME = "pg_rent_reminder_v1";

    const sentPayloads: Array<{ to?: string; type?: string; template?: { name?: string } }> = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        to?: string;
        type?: string;
        template?: { name?: string };
      };
      sentPayloads.push(payload);
      return new Response(
        JSON.stringify({ messages: [{ id: `wamid.bulk.${sentPayloads.length}` }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    // 1. Bulk rent due reminder (ALL_UNPAID, before dueDate!) reaches BOTH portal + phone-only unpaid residents using Meta template
    const bulkRent = await dispatchBulkRentDueReminders(db, ownerCtx, {
      propertyId: null,
      scope: "ALL_UNPAID",
      includeEmail: true,
      eventDate: new Date("2026-12-03T10:00:00Z"),
    });
    expect(bulkRent.totalMatched).toBe(2);
    expect(bulkRent.whatsappSentCount).toBe(2);
    expect(bulkRent.emailSentCount).toBe(1); // Asha has email; Vikram does not; Meena skipped as PAID
    expect(sentPayloads.map((p) => p.to).sort()).toEqual(["919811100001", "919811100002"]);
    expect(sentPayloads.every((p) => p.type === "template" && p.template?.name === "pg_rent_reminder_v1")).toBe(true);

    // 2. Bulk announcement sends Cloud API messages to BOTH portal residents AND no-login residents
    delete process.env.WHATSAPP_RENT_TEMPLATE_NAME;
    sentPayloads.length = 0;
    const ann = (await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: null,
      targetRoles: ["RESIDENT"],
      title: "Power Backup Maintenance",
      body: "Generator testing between 3 PM and 4 PM today.",
      isUrgent: false,
      sendWhatsApp: true,
    })) as {
      whatsappStats?: {
        totalTargeted: number;
        whatsappSentCount: number;
      };
    };
    expect(ann.whatsappStats?.totalTargeted).toBe(3);
    expect(ann.whatsappStats?.whatsappSentCount).toBe(3);
    expect(sentPayloads.map((p) => p.to).sort()).toEqual([
      "919811100001",
      "919811100002",
      "919811100003",
    ]);

    // 3. Onboarding email helper dispatches cleanly alongside phone invite
    const emailRes = await sendResidentOnboardingEmail({
      to: "asha@bulkreach.in",
      fullName: "Asha Mehta",
      propertyName: "Lotus PG",
      onboardingUrl: "https://app.hostelops.in/onboarding/ONB-123",
      portalUrl: "https://app.hostelops.in/portal",
    });
    expect(emailRes.sent).toBe(true);

    // 4. Meta webhook updates delivery status (READ) and processes STOP/START opt-out
    const [sentNotice] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.recipientUserId, rPortal.resident.userId!))
      .limit(1);
    expect(sentNotice?.externalMessageId).toBeTruthy();

    const webhookStopRes = await processMetaWhatsAppWebhookEvent(db, {
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: sentNotice!.externalMessageId!,
                    status: "read",
                    timestamp: "1765800000",
                  },
                ],
                messages: [
                  {
                    from: "919811100002",
                    type: "text",
                    text: { body: "STOP" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(webhookStopRes.updatedStatuses).toBe(1);
    expect(webhookStopRes.updatedOptIns).toBe(1);

    const [updatedOutbox] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, sentNotice!.id));
    expect(updatedOutbox?.readAt).not.toBeNull();
    expect(
      (updatedOutbox?.deliveryMetadata as { metaDeliveryState?: string } | null)
        ?.metaDeliveryState
    ).toBe("READ");

    const [optedOutResident] = await db
      .select()
      .from(residents)
      .where(eq(residents.id, rPhoneOnly.resident.id));
    expect(optedOutResident?.whatsappOptIn).toBe(false);
  });

  it("supports single-use portal password setup/reset, staff invite password updates on existing users, and direct resident KYC verification without uploaded document", async () => {
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Sapphire Hostels",
      contactEmail: "owner@sapphire.in",
      contactPhone: "9810010010",
      ownerName: "Owner Sapphire",
      password: "Password@123",
      propertyName: "Sapphire Block A",
      propertyCode: "SPH1",
      mode: "PG",
      city: "Hyderabad",
      state: "Telangana",
      addressLine: "Gachibowli",
    });
    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    // 1. Single-use self-service password setup/reset token
    const setupToken = await createPasswordSetupToken(reg.owner, 2);
    const preview = await validatePasswordSetupToken(db, setupToken);
    expect(preview.email).toBe("owner@sapphire.in");

    const consumed = await verifyAndConsumePasswordSetupToken(
      db,
      setupToken,
      "NewOwnerPass@99"
    );
    expect(consumed.email).toBe("owner@sapphire.in");

    const [updatedOwner] = await db
      .select()
      .from(users)
      .where(eq(users.id, reg.owner.id));
    expect(await verifyPassword("NewOwnerPass@99", updatedOwner!.passwordHash)).toBe(true);
    expect(updatedOwner?.emailVerifiedAt).not.toBeNull();
    // Replaying consumed token must fail immediately
    await expect(
      verifyAndConsumePasswordSetupToken(db, setupToken, "AnotherPass@123")
    ).rejects.toThrow(AppError);

    // 2. Staff invite updates password cleanly even if an existing user row is present
    await db.insert(users).values({
      email: "warden.existing@sapphire.in",
      fullName: "Existing Warden",
      passwordHash: "stale-hash",
    });
    const staffInvite = await inviteStaffMember(db, ownerCtx, {
      email: "warden.existing@sapphire.in",
      fullName: "Existing Warden",
      role: "WARDEN",
      propertyId: reg.property.id,
    });
    const accepted = await acceptStaffInvitation(
      db,
      staffInvite.token,
      "StaffSecret@2026"
    );
    expect(await verifyPassword("StaffSecret@2026", accepted.user.passwordHash)).toBe(true);
    expect(accepted.user.emailVerifiedAt).not.toBeNull();

    const staffEmailRes = await sendStaffInviteEmail({
      to: accepted.user.email,
      fullName: accepted.user.fullName,
      roleLabel: "Warden",
      organizationName: reg.org.name,
      propertyName: reg.property.name,
      inviteUrl: `https://app.hostelops.in/invite/${staffInvite.token}`,
    });
    const resetEmailRes = await sendPasswordSetupEmail({
      to: accepted.user.email,
      fullName: accepted.user.fullName,
      resetUrl: "https://app.hostelops.in/reset-password?token=demo",
    });
    expect(staffEmailRes.sent).toBe(true);
    expect(resetEmailRes.sent).toBe(true);

    // 3. Resident completes onboarding without doc upload & desk verifies KYC directly
    const invited = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Kavya Nair",
      phone: "9822233344",
      email: "kavya@sapphire.in",
      createPortalAccount: false,
    });
    expect(invited.resident.userId).toBeNull();

    const submitted = await resumeOnboardingByToken(
      db,
      invited.resident.onboardingToken,
      {
        email: "kavya@sapphire.in",
        portalPassword: "KavyaPortal@2026",
        acceptAgreement: true,
        submitForVerification: true,
      }
    );
    expect(submitted.onboardingStatus).toBe("SUBMITTED");
    expect(submitted.userId).toBeTruthy();

    const verified = await verifyResidentOnboarding(
      db,
      ownerCtx,
      submitted.id,
      "VERIFIED",
      "Physical Aadhaar verified at reception"
    );
    expect(verified.onboardingStatus).toBe("VERIFIED");
    expect(verified.verificationNotes).toBe("Physical Aadhaar verified at reception");

    const secondResident = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Arjun Rao",
      phone: "9822233355",
      email: "arjun@sapphire.in",
    });
    await resumeOnboardingByToken(db, secondResident.resident.onboardingToken, {
      acceptAgreement: true,
      submitForVerification: true,
    });
    await expect(
      verifyResidentOnboarding(db, ownerCtx, secondResident.resident.id, "REJECTED", "")
    ).rejects.toThrow(AppError);

    const rejected = await verifyResidentOnboarding(
      db,
      ownerCtx,
      secondResident.resident.id,
      "REJECTED",
      "Please enter guardian contact phone"
    );
    expect(rejected.onboardingStatus).toBe("REJECTED");
  });

  it("resolves forwarded and canonical deployment origins instead of leaking localhost", () => {
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    try {
      delete process.env.NEXT_PUBLIC_APP_URL;
      const proxiedReq = new Request("http://localhost:3000/api/auth/resend-verification", {
        headers: {
          "x-forwarded-host": "hostelops-live.vercel.app",
          "x-forwarded-proto": "https",
        },
      });
      expect(resolveAppBaseUrl(proxiedReq)).toBe("https://hostelops-live.vercel.app");

      const hostOnlyReq = new Request("http://localhost:3000/api/auth/register", {
        headers: { host: "portal.myhostel.in" },
      });
      expect(resolveAppBaseUrl(hostOnlyReq)).toBe("https://portal.myhostel.in");

      process.env.NEXT_PUBLIC_APP_URL = "https://app.myhostel.in/";
      expect(resolveAppBaseUrl(proxiedReq)).toBe("https://app.myhostel.in");
    } finally {
      if (prevAppUrl === undefined) {
        delete process.env.NEXT_PUBLIC_APP_URL;
      } else {
        process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
      }
    }
  });

  it("dispatches notice, signed PDF invoice, receipt, and ticket links to registered users via email", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.EMAIL_FROM = "HostelOps <noreply@mail.hostelops.in>";

    const sentEmails: Array<{ to: string[]; subject: string; html: string; text: string }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("api.resend.com/emails") && init?.body) {
        sentEmails.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: `email_${sentEmails.length}` }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Email Links Hostels",
      contactEmail: "owner@emaillinks.in",
      contactPhone: "9877790001",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Emerald Heights",
      propertyCode: "EMH1",
      mode: "PG",
      city: "Hyderabad",
      state: "Telangana",
      addressLine: "Madhapur",
    });
    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    const [bldg] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, reg.property.id));
    const [floor] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, reg.property.id));
    const room = await createRoomWithBeds(db, ownerCtx, {
      propertyId: reg.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "401",
      roomTypeName: "Single",
      capacity: 1,
      monthlyRentPaise: 900_000,
      depositPaise: 900_000,
    });
    const r = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Meera Krishnan",
      phone: "9811190002",
      email: "meera@emaillinks.in",
      createPortalAccount: true,
    });
    await checkInResident(db, ownerCtx, {
      residentId: r.resident.id,
      bedId: room.beds[0]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Test cycle",
      monthlyRentPaise: 900_000,
      depositPaise: 900_000,
    });

    // 1. Publishing notice sends portal links to registered users
    const noticeRes = (await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: reg.property.id,
      targetRoles: ["ALL"],
      title: "Elevator Maintenance",
      body: "Lift A will be serviced between 2 PM and 3 PM.",
      isUrgent: true,
      sendWhatsApp: false,
      sendEmail: true,
      appBaseUrl: "https://app.hostelops.in",
    })) as { emailStats?: { totalWithEmail: number; emailSentCount: number } };
    expect(noticeRes.emailStats?.emailSentCount).toBe(2);
    const residentNotice = sentEmails.find((e) => e.to[0] === "meera@emaillinks.in");
    expect(residentNotice?.text).toContain("https://app.hostelops.in/portal");
    const ownerNotice = sentEmails.find((e) => e.to[0] === "owner@emaillinks.in");
    expect(ownerNotice?.text).toContain("https://app.hostelops.in/communications");

    // 2. Invoice reminder email contains signed view + download PDF URLs that verify cleanly
    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: reg.property.id,
      cycleDate: new Date("2026-12-01T10:00:00Z"),
    });
    sentEmails.length = 0;
    const bulkRes = await dispatchBulkRentDueReminders(db, ownerCtx, {
      propertyId: reg.property.id,
      scope: "ALL_UNPAID",
      includeEmail: true,
      appBaseUrl: "https://app.hostelops.in",
      eventDate: new Date("2026-12-05T10:00:00Z"),
    });
    expect(bulkRes.emailSentCount).toBe(1);
    const invEmail = sentEmails[0]!;
    expect(invEmail.text).toContain("/api/invoices/");
    expect(invEmail.text).toContain("view=1");
    const invTokenMatch = invEmail.text.match(/\/api\/invoices\/([^/]+)\/pdf\?token=([^&\s]+)/);
    expect(invTokenMatch).toBeTruthy();
    const invClaims = await verifyDocumentAccessToken(
      decodeURIComponent(invTokenMatch![2]!),
      "INVOICE",
      invTokenMatch![1]!
    );
    expect(invClaims.organizationId).toBe(reg.org.id);

    // Token scope rejects mismatched entity ID or document type
    await expect(
      verifyDocumentAccessToken(
        decodeURIComponent(invTokenMatch![2]!),
        "RECEIPT",
        invTokenMatch![1]!
      )
    ).rejects.toThrow(AppError);

    // 3. Payment receipt triggers signed receipt PDF email + WhatsApp link
    sentEmails.length = 0;
    const pay = await recordConfirmedPayment(db, ownerCtx, {
      residentId: r.resident.id,
      amountPaise: 900_000,
      method: "UPI",
      idempotencyKey: "pay-meera-dec",
    });
    const rcptNotify = await notifyPaymentReceiptWhatsApp(
      db,
      "https://app.hostelops.in",
      pay.payment.id
    );
    expect(rcptNotify.emailSent).toBe(true);
    const rcptEmail = sentEmails.find((e) => e.to[0] === "meera@emaillinks.in");
    expect(rcptEmail?.text).toContain(`/api/payments/${pay.payment.id}/receipt?token=`);
    const rcptUrls = await buildSignedDocumentUrls(
      "https://app.hostelops.in",
      "RECEIPT",
      pay.payment.id,
      reg.org.id
    );
    const rcptToken = new URL(rcptUrls.downloadUrl).searchParams.get("token")!;
    expect(
      (await verifyDocumentAccessToken(rcptToken, "RECEIPT", pay.payment.id)).organizationId
    ).toBe(reg.org.id);

    // Direct standalone token check rejects arbitrary token
    const badToken = await createDocumentAccessToken({
      documentType: "INVOICE",
      entityId: "00000000-0000-0000-0000-000000000001",
      organizationId: reg.org.id,
    });
    await expect(
      verifyDocumentAccessToken(badToken, "INVOICE", "00000000-0000-0000-0000-000000000002")
    ).rejects.toThrow(AppError);

    // 4. Ticket update also emails registered user with portal link
    sentEmails.length = 0;
    const resCtx = makeTestCtx(r.resident.userId!, "RESIDENT", reg.org.id, reg.property.id);
    const ticket = await createMaintenanceTicket(db, resCtx, {
      propertyId: reg.property.id,
      roomId: room.room.id,
      category: "ELECTRICAL",
      priority: "HIGH",
      title: "Switch spark",
      description: "Bedroom socket loose",
    });
    await transitionMaintenanceTicket(db, ownerCtx, {
      ticketId: ticket.id,
      nextStatus: "RESOLVED",
      comment: "Replaced socket safely",
    });
    await notifyTicketUpdateWhatsApp(
      db,
      "https://app.hostelops.in",
      ticket.id,
      "RESOLVED",
      "Replaced socket safely"
    );
    expect(sentEmails.some((e) => e.to[0] === "meera@emaillinks.in" && e.text.includes("https://app.hostelops.in/portal"))).toBe(true);
  });

  it("enforces email link security, XSS escaping, deduplication, property isolation, and status gates across all notifications", async () => {
    process.env.RESEND_API_KEY = "re_test_edge_key";
    process.env.EMAIL_FROM = "HostelOps <noreply@mail.hostelops.in>";

    const sentEmails: Array<{ to: string[]; subject: string; html: string; text: string }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("api.resend.com/emails") && init?.body) {
        sentEmails.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: `edge_${sentEmails.length}` }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    // 1. Expired, empty, malformed, and wrong-entity PDF tokens must reject cleanly
    await expect(verifyDocumentAccessToken("", "INVOICE", "id-1")).rejects.toThrow(AppError);
    await expect(verifyDocumentAccessToken("   ", "INVOICE", "id-1")).rejects.toThrow(AppError);
    await expect(verifyDocumentAccessToken("not.a.jwt", "RECEIPT", "id-1")).rejects.toThrow(AppError);

    const expiredJwt = await new SignJWT({
      purpose: "document_access",
      docType: "INVOICE",
      entityId: "inv-expired",
      orgId: "org-1",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("-10s")
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET || "dev-hostel-ops-secret-change-in-production-32chars"));
    await expect(verifyDocumentAccessToken(expiredJwt, "INVOICE", "inv-expired")).rejects.toThrow(AppError);

    // 2. Setup two properties, guardian, inactive user, multi-role user & user.email-only resident
    const reg = await registerOrganizationWithOwner(db, {
      orgName: "Edge Guard Hostels",
      contactEmail: "owner@edgeguard.in",
      contactPhone: "9877788001",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Prop Alpha",
      propertyCode: "ALPH",
      mode: "SCHOOL_BOARDING",
      city: "Jaipur",
      state: "Rajasthan",
      addressLine: "C-Scheme",
    });
    const ownerCtx = makeTestCtx(reg.owner.id, "HOSTEL_OWNER", reg.org.id);

    const propB = await createPropertyWithHierarchy(db, ownerCtx, {
      name: "Prop Beta",
      code: "BETA",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Baner",
    });

    // Multi-role owner gets deduplicated, plus inactive user must not be emailed, plus guardian + propB staff
    await db.insert(roleAssignments).values({
      userId: reg.owner.id,
      organizationId: reg.org.id,
      propertyId: reg.property.id,
      role: "WARDEN",
    });

    const [inactiveUser] = await db
      .insert(users)
      .values({
        email: "inactive@edgeguard.in",
        fullName: "Inactive Staff",
        passwordHash: "hash",
        isActive: false,
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: inactiveUser!.id,
      organizationId: reg.org.id,
      propertyId: reg.property.id,
      role: "WARDEN",
    });

    const [propBStaff] = await db
      .insert(users)
      .values({
        email: "staffb@edgeguard.in",
        fullName: "Beta Staff",
        passwordHash: "hash",
        isActive: true,
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: propBStaff!.id,
      organizationId: reg.org.id,
      propertyId: propB.id,
      role: "WARDEN",
    });

    const [guardianUser] = await db
      .insert(users)
      .values({
        email: "guardian@edgeguard.in",
        fullName: "Guardian Sunita",
        passwordHash: "hash",
        isActive: true,
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: guardianUser!.id,
      organizationId: reg.org.id,
      propertyId: reg.property.id,
      role: "PARENT_GUARDIAN",
    });

    const [bldgA] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.propertyId, reg.property.id));
    const [floorA] = await db
      .select()
      .from(floors)
      .where(eq(floors.propertyId, reg.property.id));
    const roomA = await createRoomWithBeds(db, ownerCtx, {
      propertyId: reg.property.id,
      buildingId: bldgA!.id,
      floorId: floorA!.id,
      roomNumber: "A101",
      roomTypeName: "Double",
      capacity: 2,
      monthlyRentPaise: 800_000,
      depositPaise: 800_000,
    });

    // Portal resident with email stored ONLY on users.email (residents.email cleared)
    const rUserOnly = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Nikhil Joshi",
      phone: "9811188002",
      email: "nikhil@edgeguard.in",
      isMinor: true,
      createPortalAccount: true,
    });
    await db
      .update(residents)
      .set({ email: null })
      .where(eq(residents.id, rUserOnly.resident.id));

    // Pending onboarding resident (no userId, email only on residents)
    const rNoUser = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: reg.property.id,
      fullName: "Tanvi Verma",
      phone: "9811188003",
      email: "tanvi@edgeguard.in",
      createPortalAccount: false,
    });

    await checkInResident(db, ownerCtx, {
      residentId: rUserOnly.resident.id,
      bedId: roomA.beds[0]!.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-12-01T00:00:00Z"),
      backdateAuthorizationReason: "Edge test",
    });

    // 3. sendEmail: false sends zero emails
    sentEmails.length = 0;
    const silentAnn = (await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: reg.property.id,
      targetRoles: ["ALL"],
      title: "Silent notice",
      body: "In-app only update",
      sendWhatsApp: false,
      sendEmail: false,
      appBaseUrl: "https://app.hostelops.in",
    })) as { emailStats?: unknown };
    expect(silentAnn.emailStats).toBeUndefined();
    expect(sentEmails.length).toBe(0);

    // 4. Notice XSS escaping, role routing, dedup, inactive & property B exclusion
    await publishAnnouncementAndNotify(db, ownerCtx, {
      propertyId: reg.property.id,
      targetRoles: ["ALL"],
      title: "<script>alert(1)</script>",
      body: "Water check at <b>5 PM</b>",
      isUrgent: true,
      sendWhatsApp: false,
      sendEmail: true,
      appBaseUrl: "https://app.hostelops.in",
    });

    const recipients = sentEmails.map((e) => e.to[0]).sort();
    expect(recipients).toEqual([
      "guardian@edgeguard.in",
      "nikhil@edgeguard.in",
      "owner@edgeguard.in",
      "tanvi@edgeguard.in",
    ]);
    expect(recipients).not.toContain("inactive@edgeguard.in");
    expect(recipients).not.toContain("staffb@edgeguard.in");

    const ownerMail = sentEmails.find((e) => e.to[0] === "owner@edgeguard.in")!;
    expect(ownerMail.html).not.toContain("<script>");
    expect(ownerMail.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(ownerMail.text).toContain("https://app.hostelops.in/communications");
    expect(sentEmails.find((e) => e.to[0] === "guardian@edgeguard.in")!.text).toContain(
      "https://app.hostelops.in/guardian"
    );
    expect(sentEmails.find((e) => e.to[0] === "nikhil@edgeguard.in")!.text).toContain(
      "https://app.hostelops.in/portal"
    );
    expect(sentEmails.find((e) => e.to[0] === "tanvi@edgeguard.in")!.text).toContain(
      `/onboarding/${rNoUser.resident.onboardingToken}`
    );

    // 5. user.email fallback on invoice reminder + daily deduplication
    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: reg.property.id,
      cycleDate: new Date("2026-12-01T00:00:00Z"),
    });
    sentEmails.length = 0;
    const firstBulk = await dispatchBulkRentDueReminders(db, ownerCtx, {
      propertyId: reg.property.id,
      scope: "ALL_UNPAID",
      includeEmail: true,
      appBaseUrl: "https://app.hostelops.in",
      eventDate: new Date("2026-12-05T10:00:00Z"),
    });
    expect(firstBulk.emailSentCount).toBe(1);
    expect(sentEmails[0]!.to[0]).toBe("nikhil@edgeguard.in");
    expect(sentEmails[0]!.text).toContain("Download PDF:");

    const secondBulk = await dispatchBulkRentDueReminders(db, ownerCtx, {
      propertyId: reg.property.id,
      scope: "ALL_UNPAID",
      includeEmail: true,
      appBaseUrl: "https://app.hostelops.in",
      eventDate: new Date("2026-12-05T10:00:00Z"),
    });
    expect(secondBulk.deduplicatedCount).toBe(1);
    expect(secondBulk.emailSentCount).toBe(0);

    // 6. Pending payment does not fire receipt email
    sentEmails.length = 0;
    const pendingPay = await recordConfirmedPayment(db, ownerCtx, {
      residentId: rUserOnly.resident.id,
      amountPaise: 100_000,
      method: "UPI",
      idempotencyKey: "pending-utr-edge",
      utrReference: "UTR-EDGE-PENDING",
      asProofPending: true,
    });
    const skippedRcpt = await notifyPaymentReceiptWhatsApp(
      db,
      "https://app.hostelops.in",
      pendingPay.payment.id
    );
    expect(skippedRcpt.deliveredVia).toBe("SKIPPED");
    expect(skippedRcpt.emailSent).toBe(false);
    expect(sentEmails.length).toBe(0);

    // 7. Ticket & Leave pass status gates
    const resCtx = makeTestCtx(
      rUserOnly.resident.userId!,
      "RESIDENT",
      reg.org.id,
      reg.property.id
    );
    const tkt = await createMaintenanceTicket(db, resCtx, {
      propertyId: reg.property.id,
      roomId: roomA.room.id,
      category: "PLUMBING",
      priority: "MEDIUM",
      title: "Tap drip",
      description: "Bathroom sink tap dripping",
    });
    sentEmails.length = 0;
    await notifyTicketUpdateWhatsApp(
      db,
      "https://app.hostelops.in",
      tkt.id,
      "CLOSED",
      "Ignored status"
    );
    expect(sentEmails.length).toBe(0);

    await linkGuardianToResident(db, ownerCtx, {
      residentId: rUserOnly.resident.id,
      guardianUserId: guardianUser!.id,
      relationship: "PARENT",
      isVerified: true,
    });
    const leavePass = await applyForLeavePass(db, resCtx, {
      residentId: rUserOnly.resident.id,
      destination: "Home",
      reason: "Family dinner",
      plannedExitAt: new Date(Date.now() + 60_000),
      expectedReturnAt: new Date(Date.now() + 24 * 3600_000),
    });
    await notifyLeavePassDecisionWhatsApp(
      db,
      "https://app.hostelops.in",
      leavePass.id
    );
    expect(sentEmails.length).toBe(0); // Still PENDING_GUARDIAN

    const [wardenUser] = await db
      .insert(users)
      .values({
        email: "warden.alpha@edgeguard.in",
        fullName: "Alpha Warden",
        passwordHash: "hash",
        isActive: true,
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: wardenUser!.id,
      organizationId: reg.org.id,
      propertyId: reg.property.id,
      role: "WARDEN",
    });
    const gCtx = makeTestCtx(guardianUser!.id, "PARENT_GUARDIAN", reg.org.id);
    const wCtx = makeTestCtx(wardenUser!.id, "WARDEN", reg.org.id, reg.property.id);
    await guardianDecideLeavePass(db, gCtx, leavePass.id, "APPROVE");
    await wardenDecideLeavePass(db, wCtx, leavePass.id, "APPROVE");
    await notifyLeavePassDecisionWhatsApp(
      db,
      "https://app.hostelops.in",
      leavePass.id
    );
    expect(
      sentEmails.some(
        (e) =>
          e.to[0] === "nikhil@edgeguard.in" &&
          e.text.includes("Open Gate Pass & QR") &&
          e.text.includes("https://app.hostelops.in/portal")
      )
    ).toBe(true);
  });

  it("exposes Android PWA manifest, valid PNG launcher icons, strict /sw.js headers, and Digital Asset Links", async () => {
    const mf = manifest();
    expect(mf.display).toBe("standalone");
    expect(mf.start_url).toBe("/");
    expect(mf.icons?.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(mf.icons?.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(mf.icons?.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);

    for (const iconFile of [
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
      "apple-touch-icon.png",
    ]) {
      const buf = fs.readFileSync(path.join(process.cwd(), "public", "icons", iconFile));
      expect(detectFileTypeFromBytes(buf)?.mimeType).toBe("image/png");
    }

    expect(buildAndroidAssetLinks({ packageName: "", fingerprintsRaw: "" })).toEqual([]);
    expect(
      buildAndroidAssetLinks({
        packageName: "in.hostelops.app",
        fingerprintsRaw: "not-a-valid-sha256",
      })
    ).toEqual([]);

    const validFp =
      "aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99";
    const assetLinks = buildAndroidAssetLinks({
      packageName: "in.hostelops.app",
      fingerprintsRaw: `${validFp}, bad-entry`,
    });
    expect(assetLinks).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "in.hostelops.app",
          sha256_cert_fingerprints: [validFp.toUpperCase()],
        },
      },
    ]);

    const headerSets = await nextConfig.headers?.();
    const globalRule = headerSets?.find((h) => h.source === "/:path*");
    const swRule = headerSets?.find((h) => h.source === "/sw.js");
    const globalCsp =
      globalRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    expect(globalCsp).toContain("worker-src 'self'");
    expect(swRule?.headers.find((h) => h.key === "Cache-Control")?.value).toBe(
      "no-cache, no-store, must-revalidate"
    );
    expect(swRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value).toBe(
      "default-src 'self'; script-src 'self'"
    );
  });

  it("resolves and serves Android APK downloads safely via external URL, local public/downloads binary, or 404 when unpublished", async () => {
    expect(isSafeApkTargetUrl("https://github.com/org/repo/releases/download/v1/HostelOps-Android.apk")).toBe(true);
    expect(isSafeApkTargetUrl("/downloads/hostelops-android.apk")).toBe(true);
    expect(isSafeApkTargetUrl("http://insecure.example/app.apk")).toBe(false);
    expect(isSafeApkTargetUrl("//evil.example/app.apk")).toBe(false);
    expect(isSafeApkTargetUrl("javascript:alert(1)")).toBe(false);

    const tmpPublicDir = fs.mkdtempSync(path.join(os.tmpdir(), "hostelops-apk-"));
    try {
      const missingInfo = getAndroidApkInfo({ envUrl: "", publicDir: tmpPublicDir });
      expect(missingInfo.available).toBe(false);
      expect(missingInfo.source).toBe("none");

      const missingRes = await buildAndroidApkDownloadResponse(
        "https://app.hostelops.in/api/downloads/android",
        missingInfo
      );
      expect(missingRes.status).toBe(404);
      expect(missingRes.headers.get("cache-control")).toBe("no-store");
      const missingBody = (await missingRes.json()) as {
        error?: { code?: string };
      };
      expect(missingBody.error?.code).toBe("APK_NOT_PUBLISHED");

      const externalInfo = getAndroidApkInfo({
        envUrl: "https://github.com/org/repo/releases/latest/download/HostelOps-Android.apk",
        publicDir: tmpPublicDir,
      });
      expect(externalInfo.available).toBe(true);
      expect(externalInfo.source).toBe("external_url");
      const redirectRes = await buildAndroidApkDownloadResponse(
        "https://app.hostelops.in/api/downloads/android",
        externalInfo
      );
      expect(redirectRes.status).toBe(302);
      expect(redirectRes.headers.get("location")).toBe(
        "https://github.com/org/repo/releases/latest/download/HostelOps-Android.apk"
      );

      const downloadsDir = path.join(tmpPublicDir, "downloads");
      fs.mkdirSync(downloadsDir, { recursive: true });
      const fakeApkBytes = Buffer.from("PK\x03\x04hostelops-android-binary");
      fs.writeFileSync(path.join(downloadsDir, "hostelops-android.apk"), fakeApkBytes);

      const localInfo = getAndroidApkInfo({ envUrl: "", publicDir: tmpPublicDir });
      expect(localInfo.available).toBe(true);
      expect(localInfo.source).toBe("local_file");
      expect(localInfo.sizeBytes).toBe(fakeApkBytes.byteLength);

      const downloadRes = await buildAndroidApkDownloadResponse(
        "https://app.hostelops.in/api/downloads/android",
        localInfo
      );
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get("content-type")).toBe(ANDROID_APK_CONTENT_TYPE);
      expect(downloadRes.headers.get("content-disposition")).toBe(
        'attachment; filename="HostelOps-Android.apk"'
      );
      expect(downloadRes.headers.get("x-content-type-options")).toBe("nosniff");
      const servedBytes = Buffer.from(await downloadRes.arrayBuffer());
      expect(servedBytes.equals(fakeApkBytes)).toBe(true);
    } finally {
      fs.rmSync(tmpPublicDir, { recursive: true, force: true });
    }
  });
});
