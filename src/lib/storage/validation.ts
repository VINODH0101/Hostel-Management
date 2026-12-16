import { AppError } from "@/lib/errors";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export type VerifiedFileType = {
  mimeType: "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
  extension: ".png" | ".jpg" | ".webp" | ".pdf";
};

function matchesPrefix(buf: Buffer, bytes: readonly number[]): boolean {
  if (buf.byteLength < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
}

/**
 * Detect actual file content from magic bytes instead of trusting client-supplied
 * Content-Type or filename extensions.
 */
export function detectFileTypeFromBytes(buffer: Buffer): VerifiedFileType | null {
  if (buffer.byteLength === 0) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: "image/png", extension: ".png" };
  }

  // JPEG: FF D8 FF
  if (matchesPrefix(buffer, [0xff, 0xd8, 0xff])) {
    return { mimeType: "image/jpeg", extension: ".jpg" };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.byteLength >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", extension: ".webp" };
  }

  // PDF: %PDF-
  if (buffer.byteLength >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mimeType: "application/pdf", extension: ".pdf" };
  }

  return null;
}

export function validateUploadContent(input: {
  buffer: Buffer;
  claimedMimeType?: string;
  filename?: string;
}): VerifiedFileType {
  if (input.buffer.byteLength === 0) {
    throw new AppError("Uploaded file is empty", 422, "EMPTY_UPLOAD");
  }
  if (input.buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new AppError("File exceeds 5 MB maximum upload limit", 413, "PAYLOAD_TOO_LARGE");
  }

  const detected = detectFileTypeFromBytes(input.buffer);
  if (!detected) {
    throw new AppError(
      "File content does not match a supported format (PNG, JPEG, WebP, or PDF)",
      415,
      "UNSUPPORTED_MEDIA_TYPE"
    );
  }

  const normalizedClaim = input.claimedMimeType?.trim().toLowerCase();
  if (
    normalizedClaim &&
    normalizedClaim !== "application/octet-stream" &&
    normalizedClaim !== ""
  ) {
    const canonicalClaim =
      normalizedClaim === "image/jpg" ? "image/jpeg" : normalizedClaim;
    if (canonicalClaim !== detected.mimeType) {
      throw new AppError(
        `File content (${detected.mimeType}) does not match declared MIME type (${normalizedClaim})`,
        415,
        "MIME_CONTENT_MISMATCH"
      );
    }
  }

  return detected;
}
