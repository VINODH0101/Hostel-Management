import { eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { organizations } from "@/db/schema";
import { getMonthCycleKey } from "@/lib/date";

type DbOrTx = Pick<AppDatabase, "update">;

export async function nextSequentialDocumentNumber(
  tx: DbOrTx,
  organizationId: string,
  prefix: "INV" | "INV-OPN" | "RCPT",
  cycleMonth?: string,
  timezone?: string
): Promise<string> {
  const ym = (cycleMonth ?? getMonthCycleKey(new Date(), timezone)).replace("-", "");

  if (prefix === "RCPT") {
    const [row] = await tx
      .update(organizations)
      .set({ receiptSeq: sql`${organizations.receiptSeq} + 1` })
      .where(eq(organizations.id, organizationId))
      .returning({ seq: organizations.receiptSeq });
    const seq = row?.seq ?? 1;
    return `RCPT-${ym}-${String(seq).padStart(4, "0")}`;
  }

  const [row] = await tx
    .update(organizations)
    .set({ invoiceSeq: sql`${organizations.invoiceSeq} + 1` })
    .where(eq(organizations.id, organizationId))
    .returning({ seq: organizations.invoiceSeq });
  const seq = row?.seq ?? 1;
  return `${prefix}-${ym}-${String(seq).padStart(4, "0")}`;
}
