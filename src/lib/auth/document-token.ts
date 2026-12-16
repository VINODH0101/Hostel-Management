import { SignJWT, jwtVerify } from "jose";
import { getEnv } from "@/lib/env";
import { UnauthorizedError } from "@/lib/errors";

export type DocumentAccessType = "INVOICE" | "RECEIPT";

const DOCUMENT_ACCESS_PURPOSE = "document_access";

function getSigningKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().AUTH_SECRET);
}

/**
 * Generates a tamper-evident, scoped JWT so registered users can view or download
 * an invoice/receipt PDF directly from email or WhatsApp links.
 */
export async function createDocumentAccessToken(
  input: {
    documentType: DocumentAccessType;
    entityId: string;
    organizationId: string;
  },
  ttlDays = 30
): Promise<string> {
  return new SignJWT({
    purpose: DOCUMENT_ACCESS_PURPOSE,
    docType: input.documentType,
    entityId: input.entityId,
    orgId: input.organizationId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ttlDays}d`)
    .sign(getSigningKey());
}

export async function verifyDocumentAccessToken(
  rawToken: string,
  expectedType: DocumentAccessType,
  expectedEntityId: string
): Promise<{ organizationId: string }> {
  const token = rawToken.trim();
  if (!token) {
    throw new UnauthorizedError("Missing document access token");
  }

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, getSigningKey());
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new UnauthorizedError("Document link has expired or is invalid. Please sign in to the portal to download it.");
  }

  if (
    payload.purpose !== DOCUMENT_ACCESS_PURPOSE ||
    payload.docType !== expectedType ||
    payload.entityId !== expectedEntityId ||
    typeof payload.orgId !== "string"
  ) {
    throw new UnauthorizedError("Document link is invalid for this record");
  }

  return { organizationId: payload.orgId };
}

export async function buildSignedDocumentUrls(
  baseUrl: string,
  documentType: DocumentAccessType,
  entityId: string,
  organizationId: string
): Promise<{ viewUrl: string; downloadUrl: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const token = await createDocumentAccessToken({
    documentType,
    entityId,
    organizationId,
  });
  const encodedToken = encodeURIComponent(token);
  const resourcePath =
    documentType === "INVOICE"
      ? `/api/invoices/${entityId}/pdf`
      : `/api/payments/${entityId}/receipt`;

  return {
    viewUrl: `${cleanBase}${resourcePath}?token=${encodedToken}&view=1`,
    downloadUrl: `${cleanBase}${resourcePath}?token=${encodedToken}`,
  };
}
