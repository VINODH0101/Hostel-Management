import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  generateCsvString,
  generateExcelBuffer,
  generateReportSummaryPdfBuffer,
} from "@/lib/services/exports";
import { getFinancialReport } from "@/lib/services/finance";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(request.url);
    const propertyId = ctx.propertyId ?? url.searchParams.get("propertyId") ?? undefined;
    const format = url.searchParams.get("format") ?? "json";

    if (format !== "json") {
      // Export permission explicitly preserved even in read-only grace state per FR-17
      requirePermission(ctx, "export:read", { organizationId: ctx.organizationId });
    }

    const report = await getFinancialReport(db, ctx, propertyId);

    if (format === "csv") {
      const csv = generateCsvString(
        ["Metric", "Amount (INR)"],
        [
          ["Accrual Operating Revenue (Excl. Deposits)", (report.accrualBilledRevenuePaise / 100).toFixed(2)],
          ["Cash Rent & Fee Collections (Excl. Deposits)", (report.cashOperatingCollectedPaise / 100).toFixed(2)],
          ["Outstanding Dues", (report.outstandingDuesPaise / 100).toFixed(2)],
          ["Security Deposits Held (Liability)", (report.depositLiabilityPaise / 100).toFixed(2)],
          ["Total Expenses", (report.totalExpensesPaise / 100).toFixed(2)],
          ["Net Operating Cash Flow", (report.netOperatingCashFlowPaise / 100).toFixed(2)],
          ["Net Accrual Income", (report.netAccrualIncomePaise / 100).toFixed(2)],
        ]
      );
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="hostelops-finance-report.csv"',
        },
      });
    }

    if (format === "xlsx") {
      const buf = await generateExcelBuffer(
        "Finance Summary",
        ["Metric", "Amount (INR)"],
        [
          ["Accrual Operating Revenue (Excl. Deposits)", report.accrualBilledRevenuePaise / 100],
          ["Cash Rent & Fee Collections (Excl. Deposits)", report.cashOperatingCollectedPaise / 100],
          ["Outstanding Dues", report.outstandingDuesPaise / 100],
          ["Security Deposits Held (Liability)", report.depositLiabilityPaise / 100],
          ["Total Expenses", report.totalExpensesPaise / 100],
          ["Net Operating Cash Flow", report.netOperatingCashFlowPaise / 100],
        ]
      );
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="hostelops-finance-report.xlsx"',
        },
      });
    }

    if (format === "pdf") {
      const pdf = await generateReportSummaryPdfBuffer({
        title: "HostelOps Financial & Liability Summary",
        subtitle: `Generated ${new Date().toISOString().slice(0, 10)} (Deposits strictly separated from operating revenue)`,
        rows: [
          { label: "Accrual Operating Revenue", value: `INR ${(report.accrualBilledRevenuePaise / 100).toFixed(2)}` },
          { label: "Cash Rent Collections", value: `INR ${(report.cashOperatingCollectedPaise / 100).toFixed(2)}` },
          { label: "Outstanding Dues", value: `INR ${(report.outstandingDuesPaise / 100).toFixed(2)}` },
          { label: "Security Deposits Held (Liability)", value: `INR ${(report.depositLiabilityPaise / 100).toFixed(2)}` },
          { label: "Total Expenses", value: `INR ${(report.totalExpensesPaise / 100).toFixed(2)}` },
          { label: "Net Operating Cash Flow", value: `INR ${(report.netOperatingCashFlowPaise / 100).toFixed(2)}` },
        ],
      });
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="hostelops-finance-report.pdf"',
        },
      });
    }

    return NextResponse.json({ report });
  } catch (error) {
    return handleApiError(error);
  }
}
