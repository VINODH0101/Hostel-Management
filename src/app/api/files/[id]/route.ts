import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { readPrivateUpload } from "@/lib/storage";
import { authorizeResidentDocumentRead } from "@/lib/services/residents";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const doc = await authorizeResidentDocumentRead(db, ctx, id);
    const data = await readPrivateUpload(doc.storageKey, db);

    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": `inline; filename="${encodeURIComponent(doc.originalFilename)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
