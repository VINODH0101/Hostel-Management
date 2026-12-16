import crypto from "node:crypto";
import Papa from "papaparse";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  beds,
  invoiceLineItems,
  invoices,
  ledgerEntries,
  migrationBatches,
  properties,
  residents,
  stays,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requirePermission, type AuthContext } from "@/lib/auth/session";
import { getMonthCycleKey } from "@/lib/date";
import { AppError, ConflictError, NotFoundError } from "@/lib/errors";
import { rupeesToPaise } from "@/lib/money";
import { nextSequentialDocumentNumber } from "./sequences";

export type MigrationRawRow = Record<string, string | undefined>;

export type MigrationValidatedRow = {
  rowNumber: number;
  fullName: string;
  phone: string;
  email: string | null;
  emergencyContactName: string;
  emergencyContactPhone: string;
  bedCode: string;
  bedId: string;
  monthlyRentPaise: number;
  depositHeldPaise: number;
  openingDuePaise: number;
  checkInDate: Date;
};

export type MigrationInvalidRow = {
  rowNumber: number;
  raw: MigrationRawRow;
  errors: string[];
};

export type MigrationDryRunResult = {
  propertyId: string;
  totalRows: number;
  validRows: MigrationValidatedRow[];
  invalidRows: MigrationInvalidRow[];
  totals: {
    monthlyRentPaise: number;
    depositHeldPaise: number;
    openingDuePaise: number;
  };
};

export const MIGRATION_CSV_TEMPLATE = [
  "fullName,phone,email,emergencyContactName,emergencyContactPhone,bedCode,monthlyRentRupees,depositHeldRupees,openingDueRupees,checkInDate",
  "Aarav Sharma,9876543210,aarav@example.com,Rajesh Sharma,9876500001,101-A,8500,10000,0,2026-11-01",
  "Priya Nair,9876543211,priya@example.com,Meera Nair,9876500002,101-B,8500,10000,2500,2026-11-05",
].join("\n");

export function parseCsvText(csvText: string): MigrationRawRow[] {
  const parsed = Papa.parse<MigrationRawRow>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  return parsed.data;
}

export async function dryRunMigration(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    rows: MigrationRawRow[];
    columnMapping?: Record<string, string>;
  }
): Promise<MigrationDryRunResult> {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "migration:run", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  const propertyBeds = await dbClient
    .select()
    .from(beds)
    .where(eq(beds.propertyId, property.id));
  const bedByCode = new Map(propertyBeds.map((b) => [b.bedCode.toUpperCase(), b]));

  const existingResidents = await dbClient
    .select()
    .from(residents)
    .where(eq(residents.organizationId, property.organizationId));
  const existingPhones = new Set(existingResidents.map((r) => r.phone.trim()));

  const seenPhones = new Set<string>();
  const seenBeds = new Set<string>();
  const validRows: MigrationValidatedRow[] = [];
  const invalidRows: MigrationInvalidRow[] = [];

  const mapVal = (row: MigrationRawRow, field: string): string => {
    const mappedCol = input.columnMapping?.[field] ?? field;
    return (row[mappedCol] ?? "").trim();
  };

  input.rows.forEach((row, index) => {
    const rowNumber = index + 2; // CSV header is row 1
    const errors: string[] = [];

    const fullName = mapVal(row, "fullName");
    const phone = mapVal(row, "phone");
    const email = mapVal(row, "email").toLowerCase() || null;
    const emergencyContactName = mapVal(row, "emergencyContactName") || "Guardian";
    const emergencyContactPhone = mapVal(row, "emergencyContactPhone") || phone;
    const bedCode = mapVal(row, "bedCode").toUpperCase();
    const rentStr = mapVal(row, "monthlyRentRupees");
    const depositStr = mapVal(row, "depositHeldRupees") || "0";
    const dueStr = mapVal(row, "openingDueRupees") || "0";
    const checkInStr = mapVal(row, "checkInDate");

    if (!fullName) errors.push("Missing fullName");
    if (!/^\d{10,15}$/.test(phone.replace(/[+\s-]/g, ""))) {
      errors.push("Invalid phone (expect 10-15 digits)");
    } else {
      if (seenPhones.has(phone)) errors.push(`Duplicate phone ${phone} inside CSV`);
      if (existingPhones.has(phone)) {
        errors.push(`Resident with phone ${phone} already exists in organization`);
      }
    }

    const bed = bedByCode.get(bedCode);
    if (!bed) {
      errors.push(`Bed code "${bedCode}" not found in property`);
    } else {
      if (bed.status !== "VACANT") {
        errors.push(`Bed ${bedCode} is ${bed.status}, must be VACANT`);
      }
      if (seenBeds.has(bedCode)) {
        errors.push(`Duplicate bedCode ${bedCode} inside CSV`);
      }
    }

    let monthlyRentPaise = 0;
    let depositHeldPaise = 0;
    let openingDuePaise = 0;
    try {
      monthlyRentPaise = rentStr
        ? rupeesToPaise(rentStr)
        : bed?.monthlyRentPaise ?? 0;
      if (monthlyRentPaise < 0) errors.push("monthlyRentRupees cannot be negative");
    } catch {
      errors.push(`Invalid monthlyRentRupees "${rentStr}"`);
    }

    try {
      depositHeldPaise = rupeesToPaise(depositStr);
      if (depositHeldPaise < 0) errors.push("depositHeldRupees cannot be negative");
    } catch {
      errors.push(`Invalid depositHeldRupees "${depositStr}"`);
    }

    try {
      openingDuePaise = rupeesToPaise(dueStr);
      if (openingDuePaise < 0) errors.push("openingDueRupees cannot be negative");
    } catch {
      errors.push(`Invalid openingDueRupees "${dueStr}"`);
    }

    const checkInDate = checkInStr ? new Date(checkInStr) : new Date();
    if (Number.isNaN(checkInDate.getTime())) {
      errors.push(`Invalid checkInDate "${checkInStr}"`);
    }

    if (errors.length > 0) {
      invalidRows.push({ rowNumber, raw: row, errors });
      return;
    }

    seenPhones.add(phone);
    seenBeds.add(bedCode);

    validRows.push({
      rowNumber,
      fullName,
      phone,
      email,
      emergencyContactName,
      emergencyContactPhone,
      bedCode,
      bedId: bed!.id,
      monthlyRentPaise,
      depositHeldPaise,
      openingDuePaise,
      checkInDate,
    });
  });

  const totals = validRows.reduce(
    (acc, r) => ({
      monthlyRentPaise: acc.monthlyRentPaise + r.monthlyRentPaise,
      depositHeldPaise: acc.depositHeldPaise + r.depositHeldPaise,
      openingDuePaise: acc.openingDuePaise + r.openingDuePaise,
    }),
    { monthlyRentPaise: 0, depositHeldPaise: 0, openingDuePaise: 0 }
  );

  // Dry run explicitly performs ZERO mutations to residents, beds, stays, or ledger
  return {
    propertyId: property.id,
    totalRows: input.rows.length,
    validRows,
    invalidRows,
    totals,
  };
}

export async function commitMigrationBatch(
  dbClient: AppDatabase,
  ctx: AuthContext,
  input: {
    propertyId: string;
    idempotencyKey: string;
    sourceRegisterName: string;
    asOfDate: Date;
    rows: MigrationRawRow[];
    columnMapping?: Record<string, string>;
    skipInvalidRows?: boolean;
  }
) {
  const [property] = await dbClient
    .select()
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);
  if (!property) throw new NotFoundError("Property not found");

  requirePermission(ctx, "migration:run", {
    organizationId: property.organizationId,
    propertyId: property.id,
  });

  if (!input.sourceRegisterName.trim()) {
    throw new AppError(
      "Opening balance provenance (source register name) is required",
      422
    );
  }

  // Idempotent replay check before running validation or transaction
  const [existingBatch] = await dbClient
    .select()
    .from(migrationBatches)
    .where(
      and(
        eq(migrationBatches.organizationId, property.organizationId),
        eq(migrationBatches.idempotencyKey, input.idempotencyKey)
      )
    )
    .limit(1);

  if (existingBatch && existingBatch.status === "COMMITTED") {
    return { batch: existingBatch, idempotentReplay: true };
  }

  const dryRun = await dryRunMigration(dbClient, ctx, {
    propertyId: property.id,
    rows: input.rows,
    columnMapping: input.columnMapping,
  });

  if (dryRun.invalidRows.length > 0 && !input.skipInvalidRows) {
    throw new AppError(
      `${dryRun.invalidRows.length} invalid row(s) detected. Fix invalid rows or enable skipInvalidRows.`,
      422,
      "MIGRATION_VALIDATION_ERRORS",
      dryRun.invalidRows
    );
  }

  if (dryRun.validRows.length === 0) {
    throw new AppError("No valid rows available to import", 422);
  }

  const provenance = `Migration "${input.sourceRegisterName}" (batch ${input.idempotencyKey}) as of ${input.asOfDate.toISOString().slice(0, 10)}`;

  return dbClient.transaction(async (tx) => {
    for (const row of dryRun.validRows) {
      const [claimedBed] = await tx
        .update(beds)
        .set({ status: "OCCUPIED" })
        .where(and(eq(beds.id, row.bedId), eq(beds.status, "VACANT")))
        .returning();

      if (!claimedBed) {
        throw new ConflictError(
          `Row ${row.rowNumber}: Bed ${row.bedCode} became unavailable concurrently`
        );
      }

      const [resident] = await tx
        .insert(residents)
        .values({
          organizationId: property.organizationId,
          primaryPropertyId: property.id,
          fullName: row.fullName,
          phone: row.phone,
          email: row.email,
          emergencyContactName: row.emergencyContactName,
          emergencyContactPhone: row.emergencyContactPhone,
          onboardingStatus: "VERIFIED",
          onboardingToken: `MIG-${crypto.randomBytes(12).toString("hex")}`,
          agreementAcceptedAt: input.asOfDate,
        })
        .returning();

      const [stay] = await tx
        .insert(stays)
        .values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: resident!.id,
          bedId: claimedBed.id,
          status: "ACTIVE",
          checkInDate: row.checkInDate,
          billingStartDate: row.checkInDate,
          monthlyRentPaise: row.monthlyRentPaise,
          depositPaise: row.depositHeldPaise,
          keysIssued: true,
          rulesAcceptedAt: input.asOfDate,
          createdByUserId: ctx.userId,
        })
        .returning();

      if (row.depositHeldPaise > 0) {
        await tx.insert(ledgerEntries).values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: resident!.id,
          stayId: stay!.id,
          accountType: "DEPOSIT_LIABILITY",
          direction: "CREDIT",
          amountPaise: row.depositHeldPaise,
          referenceType: "OPENING_BALANCE",
          referenceId: stay!.id,
          description: `Opening security deposit held (${row.bedCode})`,
          provenance,
          createdByUserId: ctx.userId,
        });
      }

      if (row.openingDuePaise > 0) {
        const monthKey = getMonthCycleKey(input.asOfDate, property.timezone);
        const cycleKey = `OPENING-${monthKey}`;
        const invoiceNumber = await nextSequentialDocumentNumber(
          tx,
          property.organizationId,
          "INV-OPN",
          monthKey,
          property.timezone
        );
        const [inv] = await tx
          .insert(invoices)
          .values({
            organizationId: property.organizationId,
            propertyId: property.id,
            residentId: resident!.id,
            stayId: stay!.id,
            invoiceNumber,
            cycleKey,
            cycleType: "MONTHLY",
            periodStart: input.asOfDate,
            periodEnd: input.asOfDate,
            dueDate: input.asOfDate,
            status: "ISSUED",
            subtotalPaise: row.openingDuePaise,
            totalPaise: row.openingDuePaise,
            notes: provenance,
            issuedByUserId: ctx.userId,
          })
          .returning();

        await tx.insert(invoiceLineItems).values({
          invoiceId: inv!.id,
          category: "OPENING_BALANCE",
          description: `Opening due balance carried forward (${input.sourceRegisterName})`,
          amountPaise: row.openingDuePaise,
        });

        await tx.insert(ledgerEntries).values({
          organizationId: property.organizationId,
          propertyId: property.id,
          residentId: resident!.id,
          stayId: stay!.id,
          accountType: "RECEIVABLE",
          direction: "DEBIT",
          amountPaise: row.openingDuePaise,
          referenceType: "OPENING_BALANCE",
          referenceId: inv!.id,
          description: `Opening rent/fee dues (${inv!.invoiceNumber})`,
          provenance,
          createdByUserId: ctx.userId,
        });
      }
    }

    const [batch] = await tx
      .insert(migrationBatches)
      .values({
        organizationId: property.organizationId,
        propertyId: property.id,
        idempotencyKey: input.idempotencyKey,
        sourceRegisterName: input.sourceRegisterName,
        asOfDate: input.asOfDate,
        status: "COMMITTED",
        totalRows: dryRun.totalRows,
        validRows: dryRun.validRows.length,
        invalidRows: dryRun.invalidRows.length,
        totalOpeningRentPaise: dryRun.totals.openingDuePaise,
        totalOpeningDepositPaise: dryRun.totals.depositHeldPaise,
        reportJson: {
          importedResidents: dryRun.validRows.length,
          skippedInvalidRows: dryRun.invalidRows.length,
          totals: dryRun.totals,
        },
        createdByUserId: ctx.userId,
        committedAt: new Date(),
      })
      .returning();

    await writeAuditLog(tx, {
      organizationId: property.organizationId,
      propertyId: property.id,
      actorUserId: ctx.userId,
      actorRole: ctx.activeRole,
      action: "MIGRATION_BATCH_COMMITTED",
      entityType: "MigrationBatch",
      entityId: batch!.id,
      afterSafe: {
        validRows: dryRun.validRows.length,
        invalidRows: dryRun.invalidRows.length,
        openingDepositPaise: dryRun.totals.depositHeldPaise,
        openingDuePaise: dryRun.totals.openingDuePaise,
      },
    });

    return { batch: batch!, idempotentReplay: false };
  });
}
