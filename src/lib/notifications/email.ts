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

function renderEmailActionLinks(
  links: Array<{ label: string; url?: string | null; primary?: boolean }>
): string {
  const items = links.filter((l): l is { label: string; url: string; primary?: boolean } =>
    Boolean(l.url)
  );
  if (items.length === 0) return "";
  return `<p style="margin:16px 0;">${items
    .map((item) => {
      const style = item.primary
        ? "display:inline-block;padding:10px 16px;margin:4px 8px 4px 0;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;"
        : "display:inline-block;padding:9px 14px;margin:4px 8px 4px 0;border:1px solid #cbd5e1;color:#0f172a;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;";
      return `<a href="${escapeHtml(item.url)}" style="${style}">${escapeHtml(item.label)}</a>`;
    })
    .join("")}</p>`;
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
  isNewInvoice?: boolean;
  viewPdfUrl?: string;
  downloadPdfUrl?: string;
}): Promise<EmailSendResult> {
  const statusWord = input.isOverdue ? "Overdue" : "Due";
  const safeName = escapeHtml(input.fullName);
  const safeProp = escapeHtml(input.propertyName);
  const safeInv = escapeHtml(input.invoiceNumber);
  const safeCycle = escapeHtml(input.cycleKey);
  const safeAmt = escapeHtml(input.dueAmountFormatted);
  const safeDue = escapeHtml(input.dueDateFormatted);

  const subject = input.isNewInvoice
    ? `Invoice ${input.invoiceNumber} Ready (${input.dueAmountFormatted}) — ${input.propertyName}`
    : `Rent ${statusWord}: ${input.dueAmountFormatted} for ${input.invoiceNumber} — ${input.propertyName}`;

  const introLine = input.isNewInvoice
    ? `Your rent invoice <strong>${safeInv}</strong> (${safeCycle}) for <strong>${safeProp}</strong> has been generated with a balance of <strong>${safeAmt}</strong> due on ${safeDue}.`
    : `Your rent invoice <strong>${safeInv}</strong> (${safeCycle}) for <strong>${safeProp}</strong> has a pending balance of <strong>${safeAmt}</strong> (${statusWord.toLowerCase()} ${safeDue}).`;

  const actionHtml = renderEmailActionLinks([
    { label: "View Invoice PDF", url: input.viewPdfUrl, primary: Boolean(input.viewPdfUrl) },
    { label: "Download PDF", url: input.downloadPdfUrl },
    {
      label: "Pay Online / Open Portal",
      url: input.actionUrl,
      primary: !input.viewPdfUrl,
    },
  ]);

  const textParts = [
    `Hi ${input.fullName}, your rent invoice ${input.invoiceNumber} (${input.cycleKey}) at ${input.propertyName} has a balance of ${input.dueAmountFormatted} (${statusWord.toLowerCase()} ${input.dueDateFormatted}).`,
    input.viewPdfUrl ? `View PDF: ${input.viewPdfUrl}` : null,
    input.downloadPdfUrl ? `Download PDF: ${input.downloadPdfUrl}` : null,
    `Pay online / Portal: ${input.actionUrl}`,
  ].filter(Boolean);

  return postResendEmail({
    to: input.to,
    subject,
    html: `<p>Hi ${safeName},</p><p>${introLine}</p>${actionHtml}<p>Please ignore if you have already completed payment.</p>`,
    text: textParts.join("\n\n"),
    fallbackLabel: `Rent ${input.isNewInvoice ? "Invoice" : statusWord} email for ${input.to} (${input.invoiceNumber}): ${input.dueAmountFormatted}`,
  });
}

export async function sendPaymentReceiptEmail(input: {
  to: string;
  fullName: string;
  propertyName: string;
  receiptNumber: string;
  amountFormatted: string;
  method: string;
  viewPdfUrl: string;
  downloadPdfUrl: string;
  portalUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeProp = escapeHtml(input.propertyName);
  const safeRcpt = escapeHtml(input.receiptNumber);
  const safeAmt = escapeHtml(input.amountFormatted);
  const safeMethod = escapeHtml(input.method);

  const actionHtml = renderEmailActionLinks([
    { label: "View Receipt PDF", url: input.viewPdfUrl, primary: true },
    { label: "Download Receipt PDF", url: input.downloadPdfUrl },
    { label: "Open Portal", url: input.portalUrl },
  ]);

  return postResendEmail({
    to: input.to,
    subject: `Payment Receipt ${input.receiptNumber} (${input.amountFormatted}) — ${input.propertyName}`,
    html: `<p>Hi ${safeName},</p><p>Thank you! Your payment of <strong>${safeAmt}</strong> via <strong>${safeMethod}</strong> for <strong>${safeProp}</strong> is confirmed (Receipt <strong>${safeRcpt}</strong>).</p>${actionHtml}`,
    text: `Hi ${input.fullName}, thank you! Payment of ${input.amountFormatted} via ${input.method} for ${input.propertyName} is confirmed (Receipt ${input.receiptNumber}).\n\nView PDF: ${input.viewPdfUrl}\nDownload PDF: ${input.downloadPdfUrl}\nOpen Portal: ${input.portalUrl}`,
    fallbackLabel: `Payment receipt email for ${input.to} (${input.receiptNumber}): ${input.amountFormatted}`,
  });
}

export async function sendNoticeNotificationEmail(input: {
  to: string;
  fullName: string;
  propertyName: string;
  title: string;
  body: string;
  isUrgent: boolean;
  viewUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeProp = escapeHtml(input.propertyName);
  const safeTitle = escapeHtml(input.title);
  const safeBody = escapeHtml(input.body).replace(/\r?\n/g, "<br />");
  const prefix = input.isUrgent ? "[URGENT Notice]" : "Notice";

  const actionHtml = renderEmailActionLinks([
    { label: "View Notice in Portal", url: input.viewUrl, primary: true },
  ]);

  return postResendEmail({
    to: input.to,
    subject: `${prefix}: ${input.title} — ${input.propertyName}`,
    html: `<p>Hi ${safeName},</p><p>A new ${input.isUrgent ? "<strong>URGENT</strong> " : ""}notice was published for <strong>${safeProp}</strong>:</p><p><strong>${safeTitle}</strong><br />${safeBody}</p>${actionHtml}`,
    text: `Hi ${input.fullName},\n\n${prefix} (${input.propertyName}): ${input.title}\n\n${input.body}\n\nView Notice in Portal: ${input.viewUrl}`,
    fallbackLabel: `${prefix} email for ${input.to}: ${input.title}`,
  });
}

export async function sendActivityNotificationEmail(input: {
  to: string;
  fullName: string;
  subject: string;
  message: string;
  actionLabel: string;
  actionUrl: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(input.fullName);
  const safeMsg = escapeHtml(input.message).replace(/\r?\n/g, "<br />");

  const actionHtml = renderEmailActionLinks([
    { label: input.actionLabel, url: input.actionUrl, primary: true },
  ]);

  return postResendEmail({
    to: input.to,
    subject: input.subject,
    html: `<p>Hi ${safeName},</p><p>${safeMsg}</p>${actionHtml}`,
    text: `Hi ${input.fullName},\n\n${input.message}\n\n${input.actionLabel}: ${input.actionUrl}`,
    fallbackLabel: `Activity notification email for ${input.to}: ${input.subject}`,
  });
}
