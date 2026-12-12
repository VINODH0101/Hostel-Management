import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { handleApiError, NotFoundError } from "@/lib/errors";
import { authorizeResidentDocumentRead } from "@/lib/services/residents";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const doc = await authorizeResidentDocumentRead(db, ctx, id);
    const fullPath = path.resolve(getEnv().UPLOAD_DIR, doc.storageKey);

    try {
      const data = await fs.readFile(fullPath);
      return new NextResponse(new Uint8Array(data), {
        headers: {
          "Content-Type": doc.mimeType,
          "Content-Disposition": `inline; filename="${encodeURIComponent(doc.originalFilename)}"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch {
      throw new NotFoundError("Stored document payload is unavailable on disk");
    }
  } catch (error) {
    return handleApiError(error);
  }
}
