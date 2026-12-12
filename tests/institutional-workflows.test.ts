import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  buildings,
  floors,
  roleAssignments,
  users,
} from "@/db/schema";
import { AppError, ConflictError, ForbiddenError } from "@/lib/errors";
import { registerOrganizationWithOwner } from "@/lib/services/organization";
import { checkInResident, createRoomWithBeds } from "@/lib/services/beds";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";
import {
  createMaintenanceTicket,
  dispatchOverdueReminders,
  recordMeterReadingAndSplitBill,
  transitionMaintenanceTicket,
} from "@/lib/services/operations";
import {
  generateBillingCycleForProperty,
  getResidentLedgerSummary,
} from "@/lib/services/finance";
import {
  applyForLeavePass,
  guardianDecideLeavePass,
  linkGuardianToResident,
  recordRollCallAttendance,
  revokeGuardianLink,
  verifyAndScanGatePass,
  wardenDecideLeavePass,
} from "@/lib/services/institutional";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Phases 6 & 7: Maintenance, Reminders, Utilities, Attendance, QR Gate Passes & Guardians", () => {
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

  it("handles minor/guardian leave approval, single-use QR gate exit, revocation & attendance exclusion", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Scholars Campus",
      contactEmail: "owner@scholars.in",
      contactPhone: "9840011111",
      ownerName: "Campus Director",
      password: "Password@123",
      propertyName: "Girls Dorm 1",
      propertyCode: "GD1",
      mode: "SCHOOL_BOARDING",
      city: "Jaipur",
      state: "Rajasthan",
      addressLine: "Malviya Nagar",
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
      roomNumber: "A1",
      roomTypeName: "Dorm",
      capacity: 2,
      monthlyRentPaise: 600_000,
      depositPaise: 500_000,
    });

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Diya Sharma",
      phone: "9840022222",
      email: "diya@scholars.in",
      emergencyContactName: "Sunita Sharma",
      emergencyContactPhone: "9840033333",
      isMinor: true,
      createPortalAccount: true,
    });
    await checkInResident(db, ownerCtx, {
      bedId: room.beds[0]!.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
    });

    const [guardianUser] = await db
      .insert(users)
      .values({
        email: "sunita@scholars.in",
        fullName: "Sunita Sharma",
        passwordHash: "hash",
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: guardianUser!.id,
      organizationId: org.org.id,
      role: "PARENT_GUARDIAN",
    });

    const [wardenUser] = await db
      .insert(users)
      .values({
        email: "warden@scholars.in",
        fullName: "Warden Verma",
        passwordHash: "hash",
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: wardenUser!.id,
      organizationId: org.org.id,
      propertyId: org.property.id,
      role: "WARDEN",
    });

    const [guardUser] = await db
      .insert(users)
      .values({
        email: "guard@scholars.in",
        fullName: "Gate Security",
        passwordHash: "hash",
      })
      .returning();
    await db.insert(roleAssignments).values({
      userId: guardUser!.id,
      organizationId: org.org.id,
      propertyId: org.property.id,
      role: "SECURITY_STAFF",
    });

    const link = await linkGuardianToResident(db, ownerCtx, {
      residentId: resident.id,
      guardianUserId: guardianUser!.id,
      relationship: "PARENT",
      isVerified: true,
    });

    const resCtx = makeTestCtx(resident.userId!, "RESIDENT", org.org.id);
    const guardianCtx = makeTestCtx(guardianUser!.id, "PARENT_GUARDIAN", org.org.id);
    const wardenCtx = makeTestCtx(
      wardenUser!.id,
      "WARDEN",
      org.org.id,
      org.property.id
    );
    const guardCtx = makeTestCtx(
      guardUser!.id,
      "SECURITY_STAFF",
      org.org.id,
      org.property.id
    );

    const pass = await applyForLeavePass(db, resCtx, {
      residentId: resident.id,
      destination: "Home visit",
      reason: "Weekend family event",
      plannedExitAt: new Date(Date.now() + 60_000),
      expectedReturnAt: new Date(Date.now() + 48 * 3600_000),
    });
    expect(pass.status).toBe("PENDING_GUARDIAN");

    // Warden cannot approve before guardian approves
    await expect(
      wardenDecideLeavePass(db, wardenCtx, pass.id, "APPROVE")
    ).rejects.toThrow(ConflictError);

    await guardianDecideLeavePass(db, guardianCtx, pass.id, "APPROVE");
    const approved = await wardenDecideLeavePass(db, wardenCtx, pass.id, "APPROVE");
    expect(approved.pass.status).toBe("APPROVED");
    expect(approved.qrSvgDataUrl).toContain("data:image/png;base64");

    // Attendance marks resident as APPROVED_LEAVE instead of ABSENT
    const rollCall = await recordRollCallAttendance(db, wardenCtx, {
      propertyId: org.property.id,
      sessionDate: "2026-12-12",
      sessionSlot: "EVENING",
      marks: [{ residentId: resident.id, status: "ABSENT" }],
    });
    expect(rollCall.unexplainedMissingCount).toBe(0);
    expect(rollCall.marks[0]?.status).toBe("APPROVED_LEAVE");

    // Gate pass EXIT works once; second EXIT scan rejected!
    const exited = await verifyAndScanGatePass(
      db,
      guardCtx,
      approved.pass.passCode,
      "EXIT"
    );
    expect(exited.status).toBe("EXITED");

    await expect(
      verifyAndScanGatePass(db, guardCtx, approved.pass.passCode, "EXIT")
    ).rejects.toThrow(ConflictError);

    const returned = await verifyAndScanGatePass(
      db,
      guardCtx,
      approved.pass.passCode,
      "RETURN"
    );
    expect(returned.status).toBe("RETURNED");

    // Revoked guardian cannot approve future passes
    await revokeGuardianLink(db, ownerCtx, link.id, "Guardian changed");
    const pass2 = await applyForLeavePass(db, resCtx, {
      residentId: resident.id,
      destination: "City",
      reason: "Exam",
      plannedExitAt: new Date(Date.now() + 60_000),
      expectedReturnAt: new Date(Date.now() + 4 * 3600_000),
    });
    await expect(
      guardianDecideLeavePass(db, guardianCtx, pass2.id, "APPROVE")
    ).rejects.toThrow(ForbiddenError);
  });

  it("enforces meter reset validation, fair split, emergency ticket routing, and deduplicated reminders", async () => {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Apex PG",
      contactEmail: "owner@apex.in",
      contactPhone: "9850011111",
      ownerName: "Apex Owner",
      password: "Password@123",
      propertyName: "Apex Residency",
      propertyCode: "APX1",
      mode: "PG",
      city: "Noida",
      state: "UP",
      addressLine: "Sector 62",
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
      roomNumber: "301",
      roomTypeName: "Double",
      capacity: 2,
      monthlyRentPaise: 900_000,
      depositPaise: 900_000,
    });

    const r1 = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Arjun Das",
      phone: "9850022221",
      email: "arjun@apex.in",
      emergencyContactName: "P1",
      emergencyContactPhone: "9850022229",
      createPortalAccount: true,
    });
    const r2 = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Manish Roy",
      phone: "9850022222",
      email: "manish@apex.in",
      emergencyContactName: "P2",
      emergencyContactPhone: "9850022228",
      createPortalAccount: true,
    });

    await checkInResident(db, ownerCtx, {
      bedId: room.beds[0]!.id,
      residentId: r1.resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-10-01T00:00:00Z"),
      backdateAuthorizationReason: "Existing resident",
    });
    await checkInResident(db, ownerCtx, {
      bedId: room.beds[1]!.id,
      residentId: r2.resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-11-16T00:00:00Z"),
      backdateAuthorizationReason: "Mid-month joiner",
    });

    // Reject negative meter reading without reset
    await expect(
      recordMeterReadingAndSplitBill(db, ownerCtx, {
        propertyId: org.property.id,
        roomId: room.room.id,
        utilityType: "ELECTRICITY",
        billingPeriodKey: "2026-11",
        previousReading: 1200,
        currentReading: 150,
        ratePerUnitPaise: 1000, // ₹10/unit
      })
    ).rejects.toThrow(AppError);

    // Documented meter reset succeeds & splits 150 * ₹10 = ₹1,500 across 30-day & 15-day occupants
    const util = await recordMeterReadingAndSplitBill(db, ownerCtx, {
      propertyId: org.property.id,
      roomId: room.room.id,
      utilityType: "ELECTRICITY",
      billingPeriodKey: "2026-11",
      previousReading: 1200,
      currentReading: 150,
      isMeterReset: true,
      resetNote: "Replaced faulty sub-meter",
      ratePerUnitPaise: 1000,
    });
    expect(util.reading.totalChargePaise).toBe(150_000);
    expect(
      util.allocations.reduce((s, a) => s + a.sharePaise, 0)
    ).toBe(150_000);

    // Emergency maintenance ticket alerts owner + reopen increments reopenedCount
    const resCtx = makeTestCtx(r1.resident.userId!, "RESIDENT", org.org.id);
    const ticket = await createMaintenanceTicket(db, resCtx, {
      propertyId: org.property.id,
      roomId: room.room.id,
      residentId: r1.resident.id,
      category: "ELECTRICAL",
      priority: "EMERGENCY",
      title: "Short circuit spark in switchboard",
      description: "Smoke smelling from main socket",
    });
    expect(ticket.priority).toBe("EMERGENCY");

    await transitionMaintenanceTicket(db, ownerCtx, {
      ticketId: ticket.id,
      nextStatus: "RESOLVED",
      comment: "Replaced MCB",
    });
    const reopened = await transitionMaintenanceTicket(db, resCtx, {
      ticketId: ticket.id,
      nextStatus: "REOPENED",
      comment: "Socket still tripping",
    });
    expect(reopened.reopenedCount).toBe(1);

    // Generate overdue invoice & test reminder deduplication
    await generateBillingCycleForProperty(db, ownerCtx, {
      propertyId: org.property.id,
      cycleDate: new Date("2026-11-01T00:00:00Z"),
      dueInDays: 5,
    });
    const rem1 = await dispatchOverdueReminders(
      db,
      ownerCtx,
      org.property.id,
      new Date("2026-11-20T00:00:00Z")
    );
    const rem2 = await dispatchOverdueReminders(
      db,
      ownerCtx,
      org.property.id,
      new Date("2026-11-20T00:00:00Z")
    );
    expect(rem1.sentCount).toBe(2);
    expect(rem2.sentCount).toBe(0);
    expect(rem2.deduplicatedCount).toBe(2);

    const ledger1 = await getResidentLedgerSummary(db, org.org.id, r1.resident.id);
    expect(ledger1.outstandingBalancePaise).toBeGreaterThan(900_000);
  });
});
