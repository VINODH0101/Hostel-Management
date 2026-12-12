import { NextResponse } from "next/server";
import { MIGRATION_CSV_TEMPLATE } from "@/lib/services/migration";

export async function GET() {
  return new NextResponse(MIGRATION_CSV_TEMPLATE, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="hostelops-migration-template.csv"',
    },
  });
}
