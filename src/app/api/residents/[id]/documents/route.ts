import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireAuth } from "@/lib/auth/session";
import { AppError, handleApiError } from "@/lib/errors";
import { attachResidentDocument } from "@/lib/services/residents";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const formData = await request.formData();
    const file = formData.get("file");
    const docType = String(formData.get("docType") ?? "COLLEGE_ID");
    const docRefMasked = formData.get("docRefMasked")
      ? String(formData.get("docRefMasked"))
      : undefined;

    if (!(file instanceof File)) {
      throw new AppError("File upload is required", 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const doc = await attachResidentDocument(db, {
      residentId: id,
      docType,
      docRefMasked,
      originalFilename: file.name,
      mimeType: file.type || "application/octet-stream",
      buffer,
      actorCtx: ctx,
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
