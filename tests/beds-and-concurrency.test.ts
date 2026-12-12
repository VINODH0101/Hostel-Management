import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { beds, buildings, floors, housekeepingTasks } from "@/db/schema";
import { ConflictError } from "@/lib/errors";
import { registerOrganizationWithOwner } from "@/lib/services/organization";
import {
  cancelReservationHold,
  checkInResident,
  createRoomWithBeds,
  getPropertyOccupancySummary,
  reserveBed,
  transferResidentBed,
  updateBedStatus,
} from "@/lib/services/beds";
import { createOrResumeResidentOnboarding } from "@/lib/services/residents";
import { createMigratedTestDb, makeTestCtx } from "./helpers/test-db";

describe("Phase 2: Beds, capacity reconciliation, concurrency & atomic transfer", () => {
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

  async function seedPropertyWithTwoRooms() {
    const org = await registerOrganizationWithOwner(db, {
      orgName: "Banyan Hostels",
      contactEmail: "owner@banyan.in",
      contactPhone: "9876511111",
      ownerName: "Owner",
      password: "Password@123",
      propertyName: "Banyan Main",
      propertyCode: "BYN1",
      mode: "PRIVATE_HOSTEL",
      city: "Bengaluru",
      state: "Karnataka",
      addressLine: "HSR Layout",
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

    const r1 = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "101",
      roomTypeName: "Twin Sharing",
      capacity: 2,
      monthlyRentPaise: 800_000, // ₹8,000
      depositPaise: 1_000_000, // ₹10,000
    });

    const r2 = await createRoomWithBeds(db, ownerCtx, {
      propertyId: org.property.id,
      buildingId: bldg!.id,
      floorId: floor!.id,
      roomNumber: "102",
      roomTypeName: "Single AC",
      capacity: 2,
      monthlyRentPaise: 1_200_000, // ₹12,000
      depositPaise: 1_000_000,
    });

    return { org, ownerCtx, r1, r2 };
  }

  it("separates physical capacity from sellable capacity and blocks maintenance beds", async () => {
    const { org, ownerCtx, r1 } = await seedPropertyWithTwoRooms();
    const bedA = r1.beds[0]!;
    const bedB = r1.beds[1]!;

    await updateBedStatus(db, ownerCtx, bedB.id, "MAINTENANCE", "Broken window latch");

    const summary = await getPropertyOccupancySummary(
      db,
      org.org.id,
      org.property.id
    );
    expect(summary.physicalCapacity).toBe(4);
    expect(summary.sellableCapacity).toBe(3); // excludes 1 MAINTENANCE bed
    expect(summary.maintenanceCount).toBe(1);

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Neha Gupta",
      phone: "9811112222",
      emergencyContactName: "Parent",
      emergencyContactPhone: "9811112223",
    });

    await expect(
      checkInResident(db, ownerCtx, {
        bedId: bedB.id,
        residentId: resident.id,
        keysIssued: true,
        rulesAccepted: true,
      })
    ).rejects.toThrow(ConflictError);

    // Hold and cancel on vacant bedA
    const hold = await reserveBed(db, ownerCtx, {
      bedId: bedA.id,
      residentId: resident.id,
    });
    expect(hold.status).toBe("ACTIVE");

    await cancelReservationHold(db, ownerCtx, hold.id, "Resident changed date");
    const [reloadedBedA] = await db
      .select()
      .from(beds)
      .where(eq(beds.id, bedA.id));
    expect(reloadedBedA?.status).toBe("VACANT");
  });

  it("permits exactly one winner on concurrent bed allocation race", async () => {
    const { org, ownerCtx, r1 } = await seedPropertyWithTwoRooms();
    const contestedBed = r1.beds[0]!;

    const res1 = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Resident One",
      phone: "9000000001",
      emergencyContactName: "EC1",
      emergencyContactPhone: "9000000011",
    });
    const res2 = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Resident Two",
      phone: "9000000002",
      emergencyContactName: "EC2",
      emergencyContactPhone: "9000000022",
    });

    const results = await Promise.allSettled([
      reserveBed(db, ownerCtx, {
        bedId: contestedBed.id,
        residentId: res1.resident.id,
      }),
      reserveBed(db, ownerCtx, {
        bedId: contestedBed.id,
        residentId: res2.resident.id,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it("rolls back failed transfer cleanly and executes valid transfer with proration & turnover", async () => {
    const { org, ownerCtx, r1, r2 } = await seedPropertyWithTwoRooms();
    const bed101A = r1.beds[0]!;
    const bed102A = r2.beds[0]!;
    const blockedBed102B = r2.beds[1]!;

    await updateBedStatus(db, ownerCtx, blockedBed102B.id, "MAINTENANCE", "AC servicing");

    const { resident } = await createOrResumeResidentOnboarding(db, ownerCtx, {
      propertyId: org.property.id,
      fullName: "Vikram Singh",
      phone: "9111222333",
      emergencyContactName: "Father",
      emergencyContactPhone: "9111222334",
    });

    const stay = await checkInResident(db, ownerCtx, {
      bedId: bed101A.id,
      residentId: resident.id,
      keysIssued: true,
      rulesAccepted: true,
      checkInDate: new Date("2026-11-01T00:00:00Z"),
      backdateAuthorizationReason: "Test historical check-in for mid-month transfer",
    });

    // Attempt transfer to MAINTENANCE bed -> fails and preserves original stay
    await expect(
      transferResidentBed(db, ownerCtx, {
        stayId: stay.id,
        targetBedId: blockedBed102B.id,
        effectiveDate: new Date("2026-11-16T00:00:00Z"),
        reason: "Upgrade to AC",
      })
    ).rejects.toThrow(ConflictError);

    // Valid transfer on Nov 16 (15 remaining days of 30) from ₹8,000 to ₹12,000
    const transferred = await transferResidentBed(db, ownerCtx, {
      stayId: stay.id,
      targetBedId: bed102A.id,
      effectiveDate: new Date("2026-11-16T00:00:00Z"),
      reason: "Upgraded to Single AC",
    });

    expect(transferred.closedOldStay.status).toBe("TRANSFERRED");
    expect(transferred.newStay.status).toBe("ACTIVE");
    // Differential ₹4,000 * (15/30) = ₹2,000 = 200,000 paise
    expect(transferred.prorationAdjustmentPaise).toBe(200_000);

    // Old bed must be CLEANING with a turnover task, NOT sellable VACANT
    const [oldBedReloaded] = await db
      .select()
      .from(beds)
      .where(eq(beds.id, bed101A.id));
    expect(oldBedReloaded?.status).toBe("CLEANING");

    const tasks = await db
      .select()
      .from(housekeepingTasks)
      .where(eq(housekeepingTasks.bedId, bed101A.id));
    expect(tasks).toHaveLength(1);
  });
});
