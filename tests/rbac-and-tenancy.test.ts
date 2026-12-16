import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  roleAssignments,
  sensitiveAccessAuditLogs,
  users,
} from "@/db/schema";
import {
  createUserSession,
  requirePermission,
  resolveAuthFromToken,
} from "@/lib/auth/session";
import { ForbiddenError, QuotaExceededError } from "@/lib/errors";
import {
  acceptStaffInvitation,
  archiveProperty,
  createPropertyWithHierarchy,
  getStaffInvitationPreview,
  inviteStaffMember,
  registerOrganizationWithOwner,
  revokeStaffAccess,
  revokeStaffInvitation,
  updateOrganizationSubscription,
} from "@/lib/services/organization";
import { createRoomWithBeds } from "@/lib/services/beds";
import {
  createOrResumeResidentOnboarding,
  authorizeResidentDocumentRead,
  attachResidentDocument,
} from "@/lib/services/residents";
import {
  createHealthSafeguardingRecord,
  listHealthSafeguardingRecords,
} from "@/lib/services/institutional";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Phase 1: Multi-tenancy, RBAC, session revocation & clinical isolation", () => {
  let db: AppDatabase;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const setup = await createMigratedTestDb();
    db = setup.db;
    cleanup = setup.cleanup;
  });

  afterEach(async () => {
    await cleanup();
  });

  it("isolates organizations and blocks cross-tenant access", async () => {
    const orgA = await registerOrganizationWithOwner(db, {
      orgName: "Alpha Hostels",
      contactEmail: "owner-a@alpha.in",
      contactPhone: "9876543210",
      ownerName: "Owner A",
      password: "Password@123",
      propertyName: "Alpha One",
      propertyCode: "ALP1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "Koramangala 4th Block",
    });

    const orgB = await registerOrganizationWithOwner(db, {
      orgName: "Beta Living",
      contactEmail: "owner-b@beta.in",
      contactPhone: "9876543219",
      ownerName: "Owner B",
      password: "Password@123",
      propertyName: "Beta One",
      propertyCode: "BET1",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Viman Nagar",
    });

    const ctxB = makeTestCtx(orgB.owner.id, "HOSTEL_OWNER", orgB.org.id);
    await expect(
      archiveProperty(db, ctxB, orgA.property.id, "Unauthorized cross-tenant archive")
    ).rejects.toThrow(ForbiddenError);
  });

  it("immediately invalidates existing sessions when staff access is revoked", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Sunrise Stays",
      contactEmail: "owner@sunrise.in",
      contactPhone: "9876500001",
      ownerName: "Sunrise Owner",
      password: "Password@123",
      propertyName: "Sunrise Main",
      propertyCode: "SUN1",
      mode: "PRIVATE_HOSTEL",
      city: "Hyderabad",
      state: "Telangana",
      addressLine: "Madhapur",
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const invite = await inviteStaffMember(db, ownerCtx, {
      email: "warden@sunrise.in",
      fullName: "Warden Kumar",
      role: "WARDEN",
      propertyId: org.property.id,
    });

    const accepted = await acceptStaffInvitation(db, invite.token, "Warden@123");
    const { token } = await createUserSession(accepted.user.id, accepted.assignment.id, undefined, db);

    // Valid before revocation
    const resolvedBefore = await resolveAuthFromToken(token, db);
    expect(resolvedBefore?.activeRole).toBe("WARDEN");

    // Revoke staff assignment
    await revokeStaffAccess(db, ownerCtx, accepted.assignment.id, "Left duty");

    // Existing token must fail immediately
    const resolvedAfter = await resolveAuthFromToken(token, db);
    expect(resolvedAfter).toBeNull();
  });

  it("denies Hostel Owner access to clinical safeguarding records while auditing officer reads", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Campus Care",
      contactEmail: "owner@campus.in",
      contactPhone: "9876500011",
      ownerName: "Campus Owner",
      password: "Password@123",
      propertyName: "North Dorm",
      propertyCode: "ND1",
      mode: "COLLEGE_HOSTEL",
      city: "Chennai",
      state: "Tamil Nadu",
      addressLine: "Guindy",
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Rohan Verma",
      phone: "9988776655",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9988776600",
    });

    const [officer] = await db
      .insert(users)
      .values({
        email: "nurse@campus.in",
        fullName: "Dr. Meera",
        passwordHash: "hash",
      })
      .returning();

    await db.insert(roleAssignments).values({
      userId: officer!.id,
      organizationId: org.org.id,
      propertyId: org.property.id,
      role: "MEDICAL_SAFEGUARDING_OFFICER",
    });

    const officerCtx = makeTestCtx(
      officer!.id,
      "MEDICAL_SAFEGUARDING_OFFICER",
      org.org.id,
      org.property.id
    );

    const record = await createHealthSafeguardingRecord(db, officerCtx, {
      propertyId: org.property.id,
      residentId: resident.id,
      caseType: "MEDICAL_ALERT",
      severity: "HIGH",
      title: "Severe peanut allergy",
      confidentialNotes: "Keep EpiPen in warden clinic locker",
    });
    expect(record.id).toBeTruthy();

    // Owner cannot read clinical records
    await expect(
      listHealthSafeguardingRecords(db, ownerCtx, org.property.id, "Owner curiosity")
    ).rejects.toThrow(ForbiddenError);

    // Officer can read and triggers SensitiveAccessAuditLog
    const list = await listHealthSafeguardingRecords(
      db,
      officerCtx,
      org.property.id,
      "Emergency drill check"
    );
    expect(list).toHaveLength(1);

    const audits = await db
      .select()
      .from(sensitiveAccessAuditLogs)
      .where(eq(sensitiveAccessAuditLogs.organizationId, org.org.id));
    expect(audits).toHaveLength(2); // 1 CREATE + 1 READ
  });

  it("blocks Maintenance Staff from downloading resident identity documents", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Metro PG",
      contactEmail: "owner@metro.in",
      contactPhone: "9876500022",
      ownerName: "Metro Owner",
      password: "Password@123",
      propertyName: "Metro Block 1",
      propertyCode: "MP1",
      mode: "PG",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "Indiranagar",
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);
    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Kiran Rao",
      phone: "9123456780",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9123456781",
    });

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const doc = await attachResidentDocument(db, {
      residentId: resident.id,
      docType: "COLLEGE_ID",
      originalFilename: "id.png",
      mimeType: "image/png",
      buffer: validPng,
      actorCtx: ownerCtx,
    });

    await expect(
      attachResidentDocument(db, {
        residentId: resident.id,
        docType: "AADHAAR_MASKED",
        originalFilename: "evil.png",
        mimeType: "image/png",
        buffer: Buffer.from("<html><script>alert(1)</script></html>"),
        actorCtx: ownerCtx,
      })
    ).rejects.toThrow();

    const maintCtx = makeTestCtx(
      "00000000-0000-0000-0000-000000000099",
      "MAINTENANCE_STAFF",
      org.org.id,
      org.property.id
    );

    await expect(authorizeResidentDocumentRead(db, maintCtx, doc.id)).rejects.toThrow(
      ForbiddenError
    );
  });

  it("enforces subscription bed limits and preserves export access when suspended", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Quota Hostels",
      contactEmail: "owner@quota.in",
      contactPhone: "9876500033",
      ownerName: "Quota Owner",
      password: "Password@123",
      propertyName: "Quota One",
      propertyCode: "QU1",
      mode: "PG",
      city: "Pune",
      state: "Maharashtra",
      addressLine: "Kothrud",
      tier: "FREE", // max 10 beds, 1 property
    });

    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);

    // Adding 2nd property on FREE tier fails
    await expect(
      createPropertyWithHierarchy(db, ownerCtx, {
        name: "Second Property",
        code: "QU2",
        mode: "PG",
        city: "Pune",
        state: "Maharashtra",
        addressLine: "Baner",
      })
    ).rejects.toThrow(QuotaExceededError);

    // Suspended subscription blocks bed creation but preserves export:read permission
    const [superAdmin] = await db
      .insert(users)
      .values({
        email: "super@hostelops.in",
        fullName: "Super Admin",
        passwordHash: "hash",
      })
      .returning();
    const superCtx = makeTestCtx(
      superAdmin!.id,
      "PLATFORM_SUPER_ADMIN",
      null
    );
    await updateOrganizationSubscription(db, superCtx, {
      organizationId: org.org.id,
      tier: "FREE",
      status: "SUSPENDED_READ_ONLY",
    });

    await expect(
      createRoomWithBeds(db, ownerCtx, {
        propertyId: org.property.id,
        buildingId: "00000000-0000-0000-0000-000000000000",
        floorId: "00000000-0000-0000-0000-000000000000",
        roomNumber: "101",
        roomTypeName: "Double",
        capacity: 2,
        monthlyRentPaise: 700_000,
        depositPaise: 1_000_000,
      })
    ).rejects.toThrow(QuotaExceededError);

    // Export remains allowed even in SUSPENDED_READ_ONLY
    expect(() =>
      requirePermission(ownerCtx, "export:read", { organizationId: org.org.id })
    ).not.toThrow();
  });

  it("supports minimal resident quick-invite (Name + Phone) and staff invite preview, refresh, and cancel", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Express PG",
      contactEmail: "owner@expresspg.in",
      contactPhone: "9876543210",
      ownerName: "Express Owner",
      password: "Password@123",
      propertyName: "Main Wing",
      propertyCode: "EXP1",
      mode: "PG",
      city: "Jaipur",
      state: "Rajasthan",
      addressLine: "MI Road",
    });
    const ownerCtx = makeTestCtx(org.owner.id, "HOSTEL_OWNER", org.org.id);

    // Quick-invite resident with only fullName and phone (emergency contact optional)
    const invitedRes = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Devansh Joshi",
      phone: "9812345678",
    });
    expect(invitedRes.resident.emergencyContactName).toBe("");
    expect(invitedRes.resident.onboardingStatus).toBe("INVITED");

    // Create & refresh staff invite without duplicate pending rows
    const inv1 = await inviteStaffMember(db, ownerCtx, {
      email: "frontdesk@expresspg.in",
      fullName: "Riya Sen",
      role: "WARDEN",
      propertyId: org.property.id,
    });
    const inv2 = await inviteStaffMember(db, ownerCtx, {
      email: "frontdesk@expresspg.in",
      fullName: "Riya Sen-Patel",
      role: "HOSTEL_ADMIN",
      propertyId: org.property.id,
    });
    expect(inv2.id).toBe(inv1.id);
    expect(inv2.token).not.toBe(inv1.token);

    const preview = await getStaffInvitationPreview(db, inv2.token);
    expect(preview.fullName).toBe("Riya Sen-Patel");
    expect(preview.organizationName).toBe("Express PG");
    expect(preview.propertyName).toBe("Main Wing");
    expect(preview.roleLabel).toBe("Hostel Administrator");

    await revokeStaffInvitation(db, ownerCtx, inv2.id);
    await expect(getStaffInvitationPreview(db, inv2.token)).rejects.toThrow();
  });
});
