import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Turn database status codes such as PENDING_VERIFICATION into readable text. */
export function formatStatusLabel(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

const REDACTED_KEYS = new Set([
  "password",
  "passwordHash",
  "token",
  "secret",
  "sessionToken",
  "otp",
  "aadhaar",
  "cardNumber",
  "cvv",
  "signature",
]);

/**
 * Strip secret/sensitive keys before storing snapshots in AuditLog.
 */
export function sanitizeAuditPayload(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!input) return null;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key)) {
      output[key] = "[REDACTED]";
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
      output[key] = sanitizeAuditPayload(value as Record<string, unknown>);
    } else {
      output[key] = value;
    }
  }
  return output;
}

export function generateReferenceCode(prefix: string): string {
  const random = crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
  return `${prefix}-${random}`;
}
