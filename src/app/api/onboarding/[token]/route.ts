import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { properties, residentDocuments, residents } from "@/db/schema";
import { handleApiError, NotFoundError } from "@/lib/errors";
import {
  attachResidentDocument,
  resumeOnboardingByToken,
} from "@/lib/services/residents";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const [resident] = await db
      .select()
      .from(residents)
      .where(eq(residents.onboardingToken, token))
      .limit(1);
    if (!resident) throw new NotFoundError("Invalid onboarding invitation");

    const [property] = await db
      .select({
        id: properties.id,
        name: properties.name,
        city: properties.city,
        rulesText: properties.rulesText,
      })
      .from(properties)
      .where(eq(properties.id, resident.primaryPropertyId))
      .limit(1);

    const documents = await db
      .select({
        id: residentDocuments.id,
        docType: residentDocuments.docType,
        originalFilename: residentDocuments.originalFilename,
        verificationStatus: residentDocuments.verificationStatus,
        rejectionReason: residentDocuments.rejectionReason,
        createdAt: residentDocuments.createdAt,
      })
      .from(residentDocuments)
      .where(eq(residentDocuments.residentId, resident.id));

    return NextResponse.json({
      resident: {
        id: resident.id,
        fullName: resident.fullName,
        phone: resident.phone,
        email: resident.email,
        emergencyContactName: resident.emergencyContactName,
        emergencyContactPhone: resident.emergencyContactPhone,
        onboardingStatus: resident.onboardingStatus,
        verificationNotes: resident.verificationNotes,
        agreementAcceptedAt: resident.agreementAcceptedAt,
        hasPortalAccount: Boolean(resident.userId),
      },
      property,
      documents,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const updateOnboardingSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  email: z
    .union([z.string().email(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
  emergencyContactName: z.string().max(100).optional(),
  emergencyContactPhone: z.string().max(15).optional(),
  acceptAgreement: z.boolean().optional(),
  submitForVerification: z.boolean().optional(),
  portalPassword: z
    .union([z.string().min(8).max(100), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const docType = String(formData.get("docType") ?? "COLLEGE_ID");
      const docRefMasked = formData.get("docRefMasked")
        ? String(formData.get("docRefMasked"))
        : undefined;

      const [resident] = await db
        .select()
        .from(residents)
        .where(eq(residents.onboardingToken, token))
        .limit(1);
      if (!resident) throw new NotFoundError("Invalid onboarding token");

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: { code: "BAD_REQUEST", message: "File is required" } },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const doc = await attachResidentDocument(db, {
        residentId: resident.id,
        docType,
        docRefMasked,
        originalFilename: file.name,
        mimeType: file.type || "application/octet-stream",
        buffer,
        onboardingToken: token,
      });
      return NextResponse.json({ document: doc }, { status: 201 });
    }

    const body = updateOnboardingSchema.parse(await request.json());
    const updated = await resumeOnboardingByToken(db, token, body);
    const { onboardingToken: _hidden, ...safeResident } = updated;
    void _hidden;
    return NextResponse.json({
      resident: {
        ...safeResident,
        hasPortalAccount: Boolean(updated.userId),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
