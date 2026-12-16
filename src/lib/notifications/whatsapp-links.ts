export type ResidentOnboardingTargetDelivery = {
  target: "WHATSAPP" | "REGISTERED";
  phone: string;
  normalizedPhone: string;
  deliveredVia: "WHATSAPP" | "MANUAL_LINK_READY" | "SKIPPED_NO_CONSENT";
  externalMessageId: string | null;
  manualWaUrl: string | null;
  reason?: string;
};

export type ResidentOnboardingWhatsAppDispatch = {
  cloudApiActive: boolean;
  mode: "CLOUD_API" | "IN_APP_FALLBACK";
  messageText: string;
  deliveries: ResidentOnboardingTargetDelivery[];
};

export function normalizeWhatsAppDigits(
  phone: string | null | undefined,
  defaultCountryCode = "91"
): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return null;
  const cc = defaultCountryCode.replace(/[^\d]/g, "") || "91";

  if (digits.length === 10) {
    return `${cc}${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return `${cc}${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function buildWhatsAppChatUrl(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = "91"
): string | null {
  const normalized = normalizeWhatsAppDigits(phone, defaultCountryCode);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildResidentOnboardingInviteMessage(input: {
  residentName: string;
  propertyName?: string | null;
  onboardingUrl: string;
}): string {
  const place = input.propertyName?.trim() ? ` at ${input.propertyName.trim()}` : "";
  return `Hello ${input.residentName}, welcome${place}! Please complete your digital resident onboarding & KYC verification using this private link:\n${input.onboardingUrl}\n\nThank you.`;
}
