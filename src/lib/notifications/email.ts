import { getEnv } from "@/lib/env";

export type EmailSendResult = {
  sent: boolean;
  provider: "resend" | "fallback_log";
  externalId?: string;
  error?: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function postResendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fallbackLabel: string;
}): Promise<EmailSendResult> {
  const env = getEnv();
  if (env.RESEND_API_KEY && env.EMAIL_FROM) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        return { sent: true, provider: "resend", externalId: data.id };
      }
      const errText = await res.text().catch(() => "");
      console.error("[EMAIL] Resend error:", res.status, errText.slice(0, 200));
      return {
        sent: false,
        provider: "resend",
        error: `Email provider returned ${res.status}`,
      };
    } catch (error) {
      console.error("[EMAIL] Send failed:", error);
      return {
        sent: false,
        provider: "resend",
        error: error instanceof Error ? error.message : "Email send failed",
      };
    }
  }

  if (env.NODE_ENV !== "test") {
    console.info(`[EMAIL_FALLBACK] ${input.fallbackLabel}`);
  }
  return { sent: true, provider: "fallback_log" };
}

export async function sendVerificationEmail(input: {
  to: string;
  fullName: string;
  verificationUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeUrl = escapeHtml(input.verificationUrl);
  return postResendEmail({
    to: input.to,
    subject: "Verify your HostelOps account email",
    html: `<p>Hi ${safeName},</p><p>Please verify your email address to activate your HostelOps organization workspace:</p><p><a href="${safeUrl}">Verify Email Address</a></p><p>This link expires in 24 hours.</p>`,
    text: `Hi ${input.fullName}, verify your HostelOps email at: ${input.verificationUrl}`,
    fallbackLabel: `Verification email for ${input.to}: ${input.verificationUrl}`,
  });
}

export async function sendResidentOnboardingEmail(input: {
  to: string;
  fullName: string;
  propertyName?: string | null;
  onboardingUrl: string;
  portalUrl?: string;
}): Promise<EmailSendResult> {
  const place = input.propertyName?.trim() || "your accommodation";
  const safeName = escapeHtml(input.fullName);
  const safePlace = escapeHtml(place);
  const safeOnbUrl = escapeHtml(input.onboardingUrl);
  const portalLine = input.portalUrl
    ? `<p>Once verified, sign in at <a href="${escapeHtml(input.portalUrl)}">${escapeHtml(input.portalUrl)}</a> using your email and the Resident Portal password you set during onboarding.</p>`
    : "";

  return postResendEmail({
    to: input.to,
    subject: `Set up your Resident Portal & KYC at ${place}`,
    html: `<p>Hi ${safeName},</p><p>Welcome to <strong>${safePlace}</strong>! Open your private onboarding link below to review your details, choose your Resident Portal login password, and submit KYC for desk verification:</p><p><a href="${safeOnbUrl}">Set Password &amp; Complete Onboarding</a></p>${portalLine}<p>Thank you.</p>`,
    text: `Hi ${input.fullName}, welcome to ${place}! Open your private onboarding link to confirm your details, set your Resident Portal login password, and submit KYC: ${input.onboardingUrl}${input.portalUrl ? `\n\nResident Portal Login: ${input.portalUrl}` : ""}`,
    fallbackLabel: `Resident onboarding invite for ${input.to}: ${input.onboardingUrl}`,
  });
}

export async function sendStaffInviteEmail(input: {
  to: string;
  fullName: string;
  roleLabel: string;
  organizationName: string;
  propertyName?: string | null;
  inviteUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeRole = escapeHtml(input.roleLabel);
  const safeOrg = escapeHtml(input.organizationName);
  const scopeText = input.propertyName?.trim() || "All Properties";
  const safeScope = escapeHtml(scopeText);
  const safeUrl = escapeHtml(input.inviteUrl);

  return postResendEmail({
    to: input.to,
    subject: `Set up your HostelOps staff login — ${input.organizationName}`,
    html: `<p>Hi ${safeName},</p><p>You have been invited to <strong>${safeOrg}</strong> as <strong>${safeRole}</strong> (${safeScope}).</p><p>Click the link below to create your personal login password and open your workspace (sign-in email: <strong>${escapeHtml(input.to)}</strong>):</p><p><a href="${safeUrl}">Set Password &amp; Activate Staff Login</a></p><p>This invitation link expires in 7 days.</p>`,
    text: `Hi ${input.fullName}, you were invited to ${input.organizationName} as ${input.roleLabel} (${scopeText}). Set your login password and activate your account here: ${input.inviteUrl}`,
    fallbackLabel: `Staff portal setup invite for ${input.to}: ${input.inviteUrl}`,
  });
}

export async function sendPasswordSetupEmail(input: {
  to: string;
  fullName: string;
  resetUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeUrl = escapeHtml(input.resetUrl);

  return postResendEmail({
    to: input.to,
    subject: "Set or reset your HostelOps portal password",
    html: `<p>Hi ${safeName},</p><p>Use the private one-time link below to set or reset the password for your HostelOps account (<strong>${escapeHtml(input.to)}</strong>):</p><p><a href="${safeUrl}">Set / Reset Portal Password</a></p><p>This link expires in 2 hours. If you did not request this, you can safely ignore this email.</p>`,
    text: `Hi ${input.fullName}, use this private one-time link to set or reset your HostelOps portal password (expires in 2 hours): ${input.resetUrl}`,
    fallbackLabel: `Password setup/reset link for ${input.to}: ${input.resetUrl}`,
  });
}

export async function sendRentDueEmail(input: {
  to: string;
  fullName: string;
  propertyName: string;
  invoiceNumber: string;
  cycleKey: string;
  dueAmountFormatted: string;
  dueDateFormatted: string;
  actionUrl: string;
  isOverdue: boolean;
}): Promise<EmailSendResult> {
  const statusWord = input.isOverdue ? "Overdue" : "Due";
  const safeName = escapeHtml(input.fullName);
  const safeProp = escapeHtml(input.propertyName);
  const safeInv = escapeHtml(input.invoiceNumber);
  const safeCycle = escapeHtml(input.cycleKey);
  const safeAmt = escapeHtml(input.dueAmountFormatted);
  const safeDue = escapeHtml(input.dueDateFormatted);
  const safeUrl = escapeHtml(input.actionUrl);

  return postResendEmail({
    to: input.to,
    subject: `Rent ${statusWord}: ${input.dueAmountFormatted} for ${input.invoiceNumber} — ${input.propertyName}`,
    html: `<p>Hi ${safeName},</p><p>Your rent invoice <strong>${safeInv}</strong> (${safeCycle}) for <strong>${safeProp}</strong> has a pending balance of <strong>${safeAmt}</strong> (${statusWord.toLowerCase()} ${safeDue}).</p><p><a href="${safeUrl}">Pay Online via UPI &amp; Download Receipt</a></p><p>Please ignore if you have already completed payment.</p>`,
    text: `Hi ${input.fullName}, your rent invoice ${input.invoiceNumber} (${input.cycleKey}) at ${input.propertyName} has a pending balance of ${input.dueAmountFormatted} (${statusWord.toLowerCase()} ${input.dueDateFormatted}). Pay online here: ${input.actionUrl}`,
    fallbackLabel: `Rent ${statusWord} email for ${input.to} (${input.invoiceNumber}): ${input.dueAmountFormatted}`,
  });
}
