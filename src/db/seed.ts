import fs from "node:fs";
import { and, eq, inArray, isNull } from "drizzle-orm";

if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}
import { db, getDbClient, type AppDatabase } from "./index";
import {
  announcements,
  beds,
  buildings,
  floors,
  guardianLinks,
  healthSafeguardingCases,
  housekeepingTasks,
  invoiceLineItems,
  invoices,
  leavePasses,
  ledgerEntries,
  maintenanceTickets,
  messSubscriptions,
  organizations,
  organizationSubscriptions,
  payments,
  properties,
  reservationHolds,
  residents,
  roleAssignments,
  rooms,
  roomTypes,
  stays,
  ticketEvents,
  users,
  expenses,
  checkoutNotices,
  depositDeductions,
} from "./schema";
import { runMigrationsOnClient } from "./migrate";
import { hashPassword } from "@/lib/auth/session";
import { getDefaultModulesForMode } from "@/lib/rbac/policies";

export async function seedDemoDatabase(dbClient: AppDatabase = db) {
  const [existingOrg] = await dbClient
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "sapphire-demo"))
    .limit(1);

  const demoPasswordHash = await hashPassword("Demo@1234");
  const verifiedAt = new Date();

  if (existingOrg) {
    // Ensure upgraded demo databases have verified demo emails, sequences, and a second approver.
    const demoEmails = [
      "owner@demo.hostelops.in",
      "director@demo.hostelops.in",
      "admin@demo.hostelops.in",
      "accountant@demo.hostelops.in",
      "warden@demo.hostelops.in",
      "guard@demo.hostelops.in",
      "maintenance@demo.hostelops.in",
      "housekeeping@demo.hostelops.in",
      "mess@demo.hostelops.in",
      "medical@demo.hostelops.in",
      "resident@demo.hostelops.in",
      "rohan@demo.hostelops.in",
      "diya@demo.hostelops.in",
      "guardian@demo.hostelops.in",
      "superadmin@demo.hostelops.in",
    ];
    await dbClient
      .update(users)
      .set({ emailVerifiedAt: verifiedAt })
      .where(and(inArray(users.email, demoEmails), isNull(users.emailVerifiedAt)));

    if ((existingOrg.invoiceSeq ?? 0) < 2 || (existingOrg.receiptSeq ?? 0) < 3) {
      await dbClient
        .update(organizations)
        .set({
          invoiceSeq: Math.max(2, existingOrg.invoiceSeq ?? 0),
          receiptSeq: Math.max(3, existingOrg.receiptSeq ?? 0),
        })
        .where(eq(organizations.id, existingOrg.id));
    }

    const [existingDirector] = await dbClient
      .select()
      .from(users)
      .where(eq(users.email, "director@demo.hostelops.in"))
      .limit(1);

    if (!existingDirector) {
      const [directorUser] = await dbClient
        .insert(users)
        .values({
          email: "director@demo.hostelops.in",
          fullName: "Nandini Deshmukh",
          phone: "9880011220",
          passwordHash: demoPasswordHash,
          emailVerifiedAt: verifiedAt,
        })
        .returning();

      await dbClient.insert(roleAssignments).values({
        userId: directorUser!.id,
        organizationId: existingOrg.id,
        propertyId: null,
        role: "INSTITUTION_ADMIN",
      });
    }

    return { alreadySeeded: true, organizationId: existingOrg.id };
  }

  const [org] = await dbClient
    .insert(organizations)
    .values({
      name: "Sapphire Residency & Campus Group",
      slug: "sapphire-demo",
      contactEmail: "owner@demo.hostelops.in",
      contactPhone: "9880011223",
      gstin: "29AABCS1234F1Z5",
      isDemoData: true,
      invoiceSeq: 2,
      receiptSeq: 3,
    })
    .returning();

  await dbClient.insert(organizationSubscriptions).values({
    organizationId: org!.id,
    tier: "PROFESSIONAL",
    status: "ACTIVE",
    maxBeds: 200,
    maxProperties: 3,
    monthlyPricePaise: 99_900,
  });

  // 2 Properties: Commercial PG + College Hostel
  const [pgProp] = await dbClient
    .insert(properties)
    .values({
      organizationId: org!.id,
      name: "Sapphire Urban PG — Koramangala",
      code: "SAP-BLR",
      mode: "PG",
      addressLine: "42, 4th Block, Koramangala",
      city: "Bengaluru",
      state: "Karnataka",
      noticePeriodDays: 30,
      makerCheckerThresholdPaise: 100_000,
      enabledModules: getDefaultModulesForMode("PG"),
      amenities: ["Wi-Fi", "Power Backup", "Laundry", "CCTV Common Areas"],
    })
    .returning();

  const [campusProp] = await dbClient
    .insert(properties)
    .values({
      organizationId: org!.id,
      name: "Sapphire North Campus Hostel",
      code: "SAP-NCH",
      mode: "COLLEGE_HOSTEL",
      addressLine: "University Link Road, North Campus",
      city: "Jaipur",
      state: "Rajasthan",
      noticePeriodDays: 30,
      makerCheckerThresholdPaise: 100_000,
      enabledModules: getDefaultModulesForMode("COLLEGE_HOSTEL"),
      amenities: ["Mess Hall", "Study Room", "24x7 Warden", "Medical Room"],
    })
    .returning();

  // Buildings & Floors
  const [pgBldg] = await dbClient
    .insert(buildings)
    .values({ organizationId: org!.id, propertyId: pgProp!.id, name: "Emerald Wing" })
    .returning();
  const [pgFloor1] = await dbClient
    .insert(floors)
    .values({
      organizationId: org!.id,
      propertyId: pgProp!.id,
      buildingId: pgBldg!.id,
      label: "1st Floor",
      sortOrder: 1,
    })
    .returning();

  const [campBldg] = await dbClient
    .insert(buildings)
    .values({ organizationId: org!.id, propertyId: campusProp!.id, name: "Block A" })
    .returning();
  const [campFloor1] = await dbClient
    .insert(floors)
    .values({
      organizationId: org!.id,
      propertyId: campusProp!.id,
      buildingId: campBldg!.id,
      label: "1st Floor",
      sortOrder: 1,
    })
    .returning();

  // Room Types
  const [twinType] = await dbClient
    .insert(roomTypes)
    .values({
      organizationId: org!.id,
      propertyId: pgProp!.id,
      name: "Twin Sharing",
      capacity: 2,
      defaultMonthlyRentPaise: 950_000,
      defaultDepositPaise: 1_000_000,
    })
    .returning();
  const [singleAcType] = await dbClient
    .insert(roomTypes)
    .values({
      organizationId: org!.id,
      propertyId: pgProp!.id,
      name: "Single AC Executive",
      capacity: 1,
      defaultMonthlyRentPaise: 1_450_000,
      defaultDepositPaise: 1_500_000,
    })
    .returning();
  const [dormType] = await dbClient
    .insert(roomTypes)
    .values({
      organizationId: org!.id,
      propertyId: campusProp!.id,
      name: "Campus Twin Dorm",
      capacity: 2,
      defaultMonthlyRentPaise: 700_000,
      defaultDepositPaise: 800_000,
    })
    .returning();

  // Rooms
  const [r101, r102, r103, r104] = await dbClient
    .insert(rooms)
    .values([
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        buildingId: pgBldg!.id,
        floorId: pgFloor1!.id,
        roomTypeId: twinType!.id,
        roomNumber: "101",
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        buildingId: pgBldg!.id,
        floorId: pgFloor1!.id,
        roomTypeId: twinType!.id,
        roomNumber: "102",
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        buildingId: pgBldg!.id,
        floorId: pgFloor1!.id,
        roomTypeId: singleAcType!.id,
        roomNumber: "103",
        isAccessible: true,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        buildingId: pgBldg!.id,
        floorId: pgFloor1!.id,
        roomTypeId: twinType!.id,
        roomNumber: "104",
      },
    ])
    .returning();

  const [rn101] = await dbClient
    .insert(rooms)
    .values({
      organizationId: org!.id,
      propertyId: campusProp!.id,
      buildingId: campBldg!.id,
      floorId: campFloor1!.id,
      roomTypeId: dormType!.id,
      roomNumber: "N-101",
    })
    .returning();

  // Beds across all 5 states
  const [b101A, b101B, b102A, , , b103B] = await dbClient
    .insert(beds)
    .values([
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r101!.id,
        bedCode: "101-A",
        status: "OCCUPIED",
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r101!.id,
        bedCode: "101-B",
        status: "OCCUPIED",
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r102!.id,
        bedCode: "102-A",
        status: "RESERVED",
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r102!.id,
        bedCode: "102-B",
        status: "VACANT",
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r103!.id,
        bedCode: "103-A",
        status: "VACANT",
        monthlyRentPaise: 1_450_000,
        depositPaise: 1_500_000,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r103!.id,
        bedCode: "103-B",
        status: "CLEANING",
        monthlyRentPaise: 1_450_000,
        depositPaise: 1_500_000,
        notes: "Turnover cleaning after recent exit",
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r104!.id,
        bedCode: "104-A",
        status: "MAINTENANCE",
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
        notes: "Water seepage repair in progress",
      },
    ])
    .returning();

  const [bn101A] = await dbClient
    .insert(beds)
    .values([
      {
        organizationId: org!.id,
        propertyId: campusProp!.id,
        roomId: rn101!.id,
        bedCode: "N101-A",
        status: "OCCUPIED",
        monthlyRentPaise: 700_000,
        depositPaise: 800_000,
      },
      {
        organizationId: org!.id,
        propertyId: campusProp!.id,
        roomId: rn101!.id,
        bedCode: "N101-B",
        status: "VACANT",
        monthlyRentPaise: 700_000,
        depositPaise: 800_000,
      },
    ])
    .returning();

  // Users across roles
  const userRows = await dbClient
    .insert(users)
    .values([
      { email: "owner@demo.hostelops.in", fullName: "Vikramaditya Rao", phone: "9880011223", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "director@demo.hostelops.in", fullName: "Nandini Deshmukh", phone: "9880011220", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "admin@demo.hostelops.in", fullName: "Sneha Kulkarni", phone: "9880011224", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "accountant@demo.hostelops.in", fullName: "Raghavendra Iyer", phone: "9880011225", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "warden@demo.hostelops.in", fullName: "Prof. Anita Joshi", phone: "9880011226", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "guard@demo.hostelops.in", fullName: "Ramesh Gatekeeper", phone: "9880011227", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "maintenance@demo.hostelops.in", fullName: "Suresh Electrician", phone: "9880011228", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "housekeeping@demo.hostelops.in", fullName: "Lakshmi Housekeeping", phone: "9880011229", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "mess@demo.hostelops.in", fullName: "Chef Murugan", phone: "9880011230", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "medical@demo.hostelops.in", fullName: "Dr. Kavita Menon", phone: "9880011231", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "resident@demo.hostelops.in", fullName: "Aarav Sharma", phone: "9876543210", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "rohan@demo.hostelops.in", fullName: "Rohan Verma", phone: "9876543211", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "diya@demo.hostelops.in", fullName: "Diya Sharma", phone: "9876543212", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "guardian@demo.hostelops.in", fullName: "Sunita Sharma", phone: "9876543213", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
      { email: "superadmin@demo.hostelops.in", fullName: "Platform Super Admin", phone: "9880099999", passwordHash: demoPasswordHash, emailVerifiedAt: verifiedAt },
    ])
    .returning();

  const uByEmail = new Map(userRows.map((u) => [u.email, u]));

  await dbClient.insert(roleAssignments).values([
    { userId: uByEmail.get("owner@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: null, role: "HOSTEL_OWNER" },
    // Secondary role so Owner can demonstrate instant role/context switcher!
    { userId: uByEmail.get("owner@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "WARDEN" },
    // Organization-wide co-approver so >threshold refunds and threshold adjustments complete in demo orgs
    { userId: uByEmail.get("director@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: null, role: "INSTITUTION_ADMIN" },
    { userId: uByEmail.get("admin@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: pgProp!.id, role: "HOSTEL_ADMIN" },
    { userId: uByEmail.get("accountant@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: null, role: "ACCOUNTANT" },
    { userId: uByEmail.get("warden@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "WARDEN" },
    { userId: uByEmail.get("guard@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "SECURITY_STAFF" },
    { userId: uByEmail.get("maintenance@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: pgProp!.id, role: "MAINTENANCE_STAFF" },
    { userId: uByEmail.get("housekeeping@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: pgProp!.id, role: "HOUSEKEEPING_STAFF" },
    { userId: uByEmail.get("mess@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "MESS_STAFF" },
    { userId: uByEmail.get("medical@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "MEDICAL_SAFEGUARDING_OFFICER" },
    { userId: uByEmail.get("resident@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: pgProp!.id, role: "RESIDENT" },
    { userId: uByEmail.get("rohan@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: pgProp!.id, role: "RESIDENT" },
    { userId: uByEmail.get("diya@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: campusProp!.id, role: "RESIDENT" },
    { userId: uByEmail.get("guardian@demo.hostelops.in")!.id, organizationId: org!.id, propertyId: null, role: "PARENT_GUARDIAN" },
    { userId: uByEmail.get("superadmin@demo.hostelops.in")!.id, organizationId: null, propertyId: null, role: "PLATFORM_SUPER_ADMIN" },
  ]);

  // Residents
  const [resAarav, resRohan, resKabir, resDiya, resInvite] = await dbClient
    .insert(residents)
    .values([
      {
        organizationId: org!.id,
        primaryPropertyId: pgProp!.id,
        userId: uByEmail.get("resident@demo.hostelops.in")!.id,
        fullName: "Aarav Sharma",
        phone: "9876543210",
        email: "resident@demo.hostelops.in",
        emergencyContactName: "Rajesh Sharma",
        emergencyContactPhone: "9876500001",
        onboardingStatus: "VERIFIED",
        onboardingToken: "ONB-DEMO-AARAV",
        agreementAcceptedAt: new Date("2026-10-01T00:00:00Z"),
      },
      {
        organizationId: org!.id,
        primaryPropertyId: pgProp!.id,
        userId: uByEmail.get("rohan@demo.hostelops.in")!.id,
        fullName: "Rohan Verma",
        phone: "9876543211",
        email: "rohan@demo.hostelops.in",
        emergencyContactName: "Deepak Verma",
        emergencyContactPhone: "9876500002",
        onboardingStatus: "VERIFIED",
        onboardingToken: "ONB-DEMO-ROHAN",
        agreementAcceptedAt: new Date("2026-09-01T00:00:00Z"),
      },
      {
        organizationId: org!.id,
        primaryPropertyId: pgProp!.id,
        fullName: "Kabir Malhotra",
        phone: "9876543299",
        email: "kabir@example.com",
        emergencyContactName: "Nikhil Malhotra",
        emergencyContactPhone: "9876500003",
        onboardingStatus: "SUBMITTED",
        onboardingToken: "ONB-DEMO-KABIR",
      },
      {
        organizationId: org!.id,
        primaryPropertyId: campusProp!.id,
        userId: uByEmail.get("diya@demo.hostelops.in")!.id,
        fullName: "Diya Sharma",
        phone: "9876543212",
        email: "diya@demo.hostelops.in",
        emergencyContactName: "Sunita Sharma",
        emergencyContactPhone: "9876543213",
        isMinor: true,
        guardianConsentVerified: true,
        onboardingStatus: "VERIFIED",
        onboardingToken: "ONB-DEMO-DIYA",
        agreementAcceptedAt: new Date("2026-08-01T00:00:00Z"),
      },
      {
        organizationId: org!.id,
        primaryPropertyId: pgProp!.id,
        fullName: "Meera Krishnan",
        phone: "9876543288",
        email: "meera@example.com",
        emergencyContactName: "S. Krishnan",
        emergencyContactPhone: "9876500088",
        onboardingStatus: "IN_PROGRESS",
        onboardingToken: "ONB-DEMO-RESUME-01",
      },
    ])
    .returning();

  const ownerId = uByEmail.get("owner@demo.hostelops.in")!.id;
  const accId = uByEmail.get("accountant@demo.hostelops.in")!.id;

  // Stays & Hold
  const [stayAarav, stayRohan, stayDiya] = await dbClient
    .insert(stays)
    .values([
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        residentId: resAarav!.id,
        bedId: b101A!.id,
        status: "ACTIVE",
        checkInDate: new Date("2026-10-01T00:00:00Z"),
        billingStartDate: new Date("2026-10-01T00:00:00Z"),
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
        keysIssued: true,
        rulesAcceptedAt: new Date("2026-10-01T00:00:00Z"),
        createdByUserId: ownerId,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        residentId: resRohan!.id,
        bedId: b101B!.id,
        status: "ACTIVE",
        checkInDate: new Date("2026-09-01T00:00:00Z"),
        billingStartDate: new Date("2026-09-01T00:00:00Z"),
        monthlyRentPaise: 950_000,
        depositPaise: 1_000_000,
        keysIssued: true,
        rulesAcceptedAt: new Date("2026-09-01T00:00:00Z"),
        createdByUserId: ownerId,
      },
      {
        organizationId: org!.id,
        propertyId: campusProp!.id,
        residentId: resDiya!.id,
        bedId: bn101A!.id,
        status: "ACTIVE",
        checkInDate: new Date("2026-08-01T00:00:00Z"),
        billingStartDate: new Date("2026-08-01T00:00:00Z"),
        monthlyRentPaise: 700_000,
        depositPaise: 800_000,
        keysIssued: true,
        rulesAcceptedAt: new Date("2026-08-01T00:00:00Z"),
        createdByUserId: ownerId,
      },
    ])
    .returning();

  await dbClient.insert(reservationHolds).values({
    organizationId: org!.id,
    propertyId: pgProp!.id,
    bedId: b102A!.id,
    residentId: resKabir!.id,
    status: "ACTIVE",
    monthlyRentPaise: 950_000,
    depositPaise: 1_000_000,
    expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
    notes: "Arriving Friday morning",
    createdByUserId: ownerId,
  });

  // Invoices, Payments & Ledger (including deposit liability & pending proof)
  const [invAarav, invRohan] = await dbClient
    .insert(invoices)
    .values([
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        residentId: resAarav!.id,
        stayId: stayAarav!.id,
        invoiceNumber: "INV-202612-001",
        cycleKey: "2026-12",
        cycleType: "MONTHLY",
        periodStart: new Date("2026-12-01T00:00:00Z"),
        periodEnd: new Date("2026-12-31T23:59:59Z"),
        dueDate: new Date("2026-12-05T23:59:59Z"),
        status: "PARTIAL",
        subtotalPaise: 950_000,
        totalPaise: 950_000,
        paidPaise: 500_000,
        issuedByUserId: accId,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        residentId: resRohan!.id,
        stayId: stayRohan!.id,
        invoiceNumber: "INV-202612-002",
        cycleKey: "2026-12",
        cycleType: "MONTHLY",
        periodStart: new Date("2026-12-01T00:00:00Z"),
        periodEnd: new Date("2026-12-31T23:59:59Z"),
        dueDate: new Date("2026-12-05T23:59:59Z"),
        status: "PAID",
        subtotalPaise: 950_000,
        totalPaise: 950_000,
        paidPaise: 950_000,
        issuedByUserId: accId,
      },
    ])
    .returning();

  await dbClient.insert(invoiceLineItems).values([
    {
      invoiceId: invAarav!.id,
      category: "RENT",
      description: "December 2026 Twin Sharing Rent (101-A)",
      amountPaise: 950_000,
    },
    {
      invoiceId: invRohan!.id,
      category: "RENT",
      description: "December 2026 Twin Sharing Rent (101-B)",
      amountPaise: 950_000,
    },
  ]);

  await dbClient.insert(payments).values([
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      receiptNumber: "RCPT-DEP-001",
      method: "UPI",
      status: "SUCCEEDED",
      category: "SECURITY_DEPOSIT",
      amountPaise: 1_000_000,
      netAmountPaise: 1_000_000,
      idempotencyKey: "seed-dep-aarav",
      utrReference: "UPI628191001",
      verifiedByUserId: accId,
      verifiedAt: new Date("2026-10-01T10:00:00Z"),
      paidAt: new Date("2026-10-01T10:00:00Z"),
      createdByUserId: accId,
    },
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      receiptNumber: "RCPT-202612-001",
      method: "UPI",
      status: "SUCCEEDED",
      category: "RENT_DUES",
      amountPaise: 500_000,
      netAmountPaise: 500_000,
      idempotencyKey: "seed-rent-aarav-part1",
      utrReference: "UPI634500112",
      verifiedByUserId: accId,
      verifiedAt: new Date("2026-12-03T11:30:00Z"),
      paidAt: new Date("2026-12-03T11:30:00Z"),
      createdByUserId: accId,
    },
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      receiptNumber: "RCPT-PROOF-002",
      method: "BANK_TRANSFER",
      status: "PENDING_VERIFICATION",
      category: "RENT_DUES",
      amountPaise: 450_000,
      netAmountPaise: 450_000,
      idempotencyKey: "seed-rent-aarav-proof",
      utrReference: "IMPS99112288",
      createdByUserId: resAarav!.userId!,
    },
  ]);

  await dbClient.insert(ledgerEntries).values([
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      accountType: "DEPOSIT_LIABILITY",
      direction: "CREDIT",
      amountPaise: 1_000_000,
      referenceType: "DEPOSIT_RECEIPT",
      referenceId: "RCPT-DEP-001",
      description: "Security deposit collected (101-A)",
      createdByUserId: accId,
    },
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      accountType: "RECEIVABLE",
      direction: "DEBIT",
      amountPaise: 950_000,
      referenceType: "INVOICE",
      referenceId: invAarav!.id,
      description: "December 2026 Rent Invoice (INV-202612-001)",
      createdByUserId: accId,
    },
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resAarav!.id,
      stayId: stayAarav!.id,
      accountType: "RECEIVABLE",
      direction: "CREDIT",
      amountPaise: 500_000,
      referenceType: "PAYMENT",
      referenceId: "RCPT-202612-001",
      description: "Partial UPI Rent Payment (RCPT-202612-001)",
      createdByUserId: accId,
    },
    {
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resRohan!.id,
      stayId: stayRohan!.id,
      accountType: "DEPOSIT_LIABILITY",
      direction: "CREDIT",
      amountPaise: 1_000_000,
      referenceType: "DEPOSIT_RECEIPT",
      referenceId: "RCPT-DEP-ROHAN",
      description: "Security deposit collected (101-B)",
      createdByUserId: accId,
    },
  ]);

  // Checkout notice with disputed ₹2,000 deduction for Rohan
  const [rohanNotice] = await dbClient
    .insert(checkoutNotices)
    .values({
      organizationId: org!.id,
      propertyId: pgProp!.id,
      residentId: resRohan!.id,
      stayId: stayRohan!.id,
      noticeSubmittedAt: new Date("2026-12-01T09:00:00Z"),
      policyNoticeDays: 30,
      expectedDepartureDate: new Date("2026-12-31T09:00:00Z"),
      status: "DISPUTED",
      reason: "Moving to new office location",
      depositHeldPaise: 1_000_000,
      outstandingDuesPaise: 0,
      approvedDeductionsPaise: 0,
      refundablePaise: 1_000_000,
      createdByUserId: resRohan!.userId!,
    })
    .returning();

  await dbClient.insert(depositDeductions).values({
    organizationId: org!.id,
    checkoutNoticeId: rohanNotice!.id,
    category: "DAMAGE",
    description: "Study desk glass replacement",
    amountPaise: 200_000,
    status: "DISPUTED",
    disputeReason: "Crack existed prior to move-in inspection",
    disputedAt: new Date("2026-12-08T12:00:00Z"),
  });

  // Turnover housekeeping task for 103-B (CLEANING)
  await dbClient.insert(housekeepingTasks).values({
    organizationId: org!.id,
    propertyId: pgProp!.id,
    roomId: r103!.id,
    bedId: b103B!.id,
    taskType: "TURNOVER",
    status: "OPEN",
    checklist: [
      { item: "Sanitize mattress & wardrobe", done: true },
      { item: "Deep clean bathroom & AC filter", done: false },
    ],
  });

  // Expenses
  await dbClient.insert(expenses).values({
    organizationId: org!.id,
    propertyId: pgProp!.id,
    category: "ELECTRICITY",
    vendorName: "BESCOM Utility Board",
    amountPaise: 1_850_000, // ₹18,500
    expenseDate: new Date("2026-12-04T00:00:00Z"),
    description: "November common & corridor electricity bill",
    recordedByUserId: accId,
  });

  // Maintenance tickets (1 emergency, 1 assigned)
  const [t1, t2] = await dbClient
    .insert(maintenanceTickets)
    .values([
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r104!.id,
        ticketCode: "TKT-EMG-104",
        category: "PLUMBING",
        priority: "EMERGENCY",
        status: "OPEN",
        title: "Main pipe leak in Room 104 bathroom",
        description: "Continuous water seepage affecting 104-A bed wall.",
        slaDueAt: new Date(Date.now() + 2 * 3600 * 1000),
        createdByUserId: ownerId,
      },
      {
        organizationId: org!.id,
        propertyId: pgProp!.id,
        roomId: r101!.id,
        residentId: resAarav!.id,
        ticketCode: "TKT-ELC-101",
        category: "ELECTRICAL",
        priority: "MEDIUM",
        status: "ASSIGNED",
        title: "Bedside reading lamp flickering",
        description: "Bed 101-A study lamp switch loose.",
        assignedToUserId: uByEmail.get("maintenance@demo.hostelops.in")!.id,
        slaDueAt: new Date(Date.now() + 24 * 3600 * 1000),
        createdByUserId: resAarav!.userId!,
      },
    ])
    .returning();

  await dbClient.insert(ticketEvents).values([
    {
      ticketId: t1!.id,
      actorUserId: ownerId,
      fromStatus: null,
      toStatus: "OPEN",
      comment: "Emergency ticket raised; bed 104-A blocked under MAINTENANCE",
    },
    {
      ticketId: t2!.id,
      actorUserId: ownerId,
      fromStatus: "OPEN",
      toStatus: "ASSIGNED",
      comment: "Assigned to Suresh Electrician",
    },
  ]);

  // Institutional Guardian Link + Leave Pass + Mess + Safeguarding Case
  await dbClient.insert(guardianLinks).values({
    organizationId: org!.id,
    residentId: resDiya!.id,
    guardianUserId: uByEmail.get("guardian@demo.hostelops.in")!.id,
    relationship: "PARENT",
    isVerified: true,
    adultConsentGranted: true,
    canApproveLeave: true,
  });

  await dbClient.insert(leavePasses).values({
    organizationId: org!.id,
    propertyId: campusProp!.id,
    residentId: resDiya!.id,
    stayId: stayDiya!.id,
    passCode: "PASS-DEMO01",
    destination: "Jaipur Home Residence",
    reason: "Weekend family visit",
    plannedExitAt: new Date(Date.now() + 3 * 3600 * 1000),
    expectedReturnAt: new Date(Date.now() + 48 * 3600 * 1000),
    validUntil: new Date(Date.now() + 24 * 3600 * 1000),
    requiresGuardianApproval: true,
    status: "PENDING_GUARDIAN",
  });

  await dbClient.insert(messSubscriptions).values({
    organizationId: org!.id,
    propertyId: campusProp!.id,
    residentId: resDiya!.id,
    planName: "STANDARD_VEG",
    monthlyFeePaise: 350_000,
    allergyInstructions: "Peanut & Tree-nut allergy — strict nut-free prep",
    isActive: true,
  });

  await dbClient.insert(healthSafeguardingCases).values({
    organizationId: org!.id,
    propertyId: campusProp!.id,
    residentId: resDiya!.id,
    caseType: "MEDICAL_ALERT",
    severity: "HIGH",
    title: "Anaphylaxis precaution — Peanut allergy",
    confidentialNotes: "Authorized EpiPen stored in Medical Room Cabinet B.",
    emergencyInstructions: "Administer EpiPen & contact guardian immediately.",
    createdByUserId: uByEmail.get("medical@demo.hostelops.in")!.id,
  });

  await dbClient.insert(announcements).values({
    organizationId: org!.id,
    propertyId: pgProp!.id,
    targetRoles: ["ALL"],
    title: "Solar Water Heater Maintenance — Sunday 10 AM to 12 PM",
    body: "Hot water supply will pause briefly for preventive descaling. Cold water remains unaffected.",
    isUrgent: false,
    createdByUserId: ownerId,
  });

  return {
    alreadySeeded: false,
    organizationId: org!.id,
    resumableOnboardingToken: resInvite!.onboardingToken,
  };
}

async function main() {
  const client = getDbClient();
  await runMigrationsOnClient(client);
  const res = await seedDemoDatabase(client.db);
  console.log("[db:seed] Demo database ready:", res);
  if (client.pool) await client.pool.end();
  if (client.pglite) await client.pglite.close();
}

if (require.main === module) {
  main().catch((err) => {
    console.error("[db:seed] Failed:", err);
    process.exit(1);
  });
}
