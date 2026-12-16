"use client";

import * as React from "react";
import QRCode from "qrcode";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquare,
  Phone,
  QrCode,
  Send,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  formatApiErrorMessage,
  readJsonSafe,
  toErrorMessage,
} from "@/lib/http";
import {
  buildResidentOnboardingInviteMessage,
  buildWhatsAppChatUrl,
  normalizeWhatsAppDigits,
  type ResidentOnboardingTargetDelivery,
  type ResidentOnboardingWhatsAppDispatch,
} from "@/lib/notifications/whatsapp-links";

export type ResidentOnboardingShareContext = {
  mode?: "ONBOARDING" | "MESSAGE";
  residentId: string;
  fullName: string;
  registeredPhone: string;
  propertyName?: string | null;
  whatsappPhone: string;
  onboardingUrl: string | null;
  cloudApiActive: boolean;
  deliveries: ResidentOnboardingTargetDelivery[];
};

interface ResidentInviteShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: ResidentOnboardingShareContext | null;
  onUpdatedContext?: (next: ResidentOnboardingShareContext) => void;
}

export function ResidentInviteShareDialog({
  open,
  onOpenChange,
  context,
  onUpdatedContext,
}: ResidentInviteShareDialogProps) {
  return (
    <Dialog open={open && Boolean(context)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && context ? (
          <ResidentInviteShareBody
            key={`${context.residentId}:${context.mode ?? "ONBOARDING"}:${context.whatsappPhone}`}
            context={context}
            onUpdatedContext={onUpdatedContext}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ResidentInviteShareBody({
  context,
  onUpdatedContext,
}: {
  context: ResidentOnboardingShareContext;
  onUpdatedContext?: (next: ResidentOnboardingShareContext) => void;
}) {
  const { toast } = useToast();
  const isMessageMode = context.mode === "MESSAGE";
  const initialNormWa = normalizeWhatsAppDigits(context.whatsappPhone);
  const initialNormReg = normalizeWhatsAppDigits(context.registeredPhone);
  const initialUsesAlternate = Boolean(initialNormWa && initialNormWa !== initialNormReg);

  const [whatsappInput, setWhatsappInput] = React.useState(
    initialUsesAlternate ? context.whatsappPhone : ""
  );
  const [sameAsRegistered, setSameAsRegistered] = React.useState(!initialUsesAlternate);
  const [sendToRegisteredToo, setSendToRegisteredToo] = React.useState(true);
  const [customMessage, setCustomMessage] = React.useState(
    isMessageMode
      ? `Hello ${context.fullName}, this is a quick update from ${context.propertyName ?? "your accommodation office"}. Please check your HostelOps portal for details.`
      : ""
  );
  const [showQr, setShowQr] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [copiedPrivateLink, setCopiedPrivateLink] = React.useState(false);
  const [sendingApi, setSendingApi] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    if (isMessageMode || !showQr || !context.onboardingUrl) {
      return;
    }
    QRCode.toDataURL(context.onboardingUrl, {
      width: 220,
      margin: 1,
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [isMessageMode, showQr, context.onboardingUrl]);

  const effectiveWhatsappPhone = sameAsRegistered
    ? context.registeredPhone
    : whatsappInput.trim();
  const normEffectiveWa = normalizeWhatsAppDigits(effectiveWhatsappPhone);
  const normRegistered = normalizeWhatsAppDigits(context.registeredPhone);
  const isRegisteredPhoneValid = Boolean(normRegistered);
  const hasDistinctRegisteredTarget =
    !sameAsRegistered &&
    sendToRegisteredToo &&
    isRegisteredPhoneValid &&
    normRegistered !== normEffectiveWa;

  const messageText = isMessageMode
    ? customMessage.trim()
    : context.onboardingUrl
      ? buildResidentOnboardingInviteMessage({
          residentName: context.fullName,
          propertyName: context.propertyName,
          onboardingUrl: context.onboardingUrl,
        })
      : "";

  const whatsappDirectUrl =
    messageText && effectiveWhatsappPhone
      ? buildWhatsAppChatUrl(effectiveWhatsappPhone, messageText)
      : null;

  const registeredDirectUrl =
    messageText && hasDistinctRegisteredTarget
      ? buildWhatsAppChatUrl(context.registeredPhone, messageText)
      : null;

  async function handleCopyPrivateLink() {
    if (!context.onboardingUrl) return;
    try {
      await navigator.clipboard.writeText(context.onboardingUrl);
      setCopiedPrivateLink(true);
      toast({
        variant: "info",
        title: "Private link copied",
        description: `Ready to paste privately for ${context.fullName}.`,
      });
      setTimeout(() => setCopiedPrivateLink(false), 2000);
    } catch {
      setError("Clipboard access is restricted in your browser.");
    }
  }

  async function handleSendViaWhatsAppApi() {
    setError(null);
    if (!sameAsRegistered && !normEffectiveWa) {
      setError("Enter a valid 10–15 digit WhatsApp number or send to the registered number.");
      return;
    }
    if (sameAsRegistered && !isRegisteredPhoneValid) {
      setError("This resident's registered mobile number is incomplete. Enter a 10–15 digit WhatsApp number below.");
      return;
    }
    if (isMessageMode && messageText.length < 2) {
      setError("Enter a short message before sending.");
      return;
    }

    setSendingApi(true);
    try {
      const res = isMessageMode
        ? await fetch("/api/communications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "SEND_DIRECT_WHATSAPP",
              residentId: context.residentId,
              whatsappPhone: sameAsRegistered ? context.registeredPhone : effectiveWhatsappPhone,
              sendToRegisteredPhone: sameAsRegistered ? true : sendToRegisteredToo,
              messageText,
            }),
          })
        : await fetch(`/api/residents/${context.residentId}/onboarding-link`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              whatsappPhone: sameAsRegistered ? context.registeredPhone : effectiveWhatsappPhone,
              sendToRegisteredPhone: sameAsRegistered ? true : sendToRegisteredToo,
              sendWhatsApp: true,
            }),
          });

      const json = await readJsonSafe<{
        onboardingPath?: string;
        registeredPhone?: string;
        propertyName?: string | null;
        whatsappDispatch?: ResidentOnboardingWhatsAppDispatch | null;
      }>(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(json, "Could not send WhatsApp message"));
        return;
      }

      const freshUrl = json?.onboardingPath
        ? `${window.location.origin}${json.onboardingPath}`
        : context.onboardingUrl;
      const nextDeliveries = json?.whatsappDispatch?.deliveries ?? [];
      const sentCount = nextDeliveries.filter(
        (d) => d.deliveredVia === "WHATSAPP"
      ).length;

      const updated: ResidentOnboardingShareContext = {
        ...context,
        registeredPhone: json?.registeredPhone ?? context.registeredPhone,
        propertyName: json?.propertyName ?? context.propertyName,
        whatsappPhone: sameAsRegistered ? context.registeredPhone : effectiveWhatsappPhone,
        onboardingUrl: freshUrl,
        cloudApiActive: Boolean(json?.whatsappDispatch?.cloudApiActive),
        deliveries: nextDeliveries,
      };
      onUpdatedContext?.(updated);

      if (sentCount > 0) {
        toast({
          variant: "success",
          title: `Sent on WhatsApp to ${sentCount} ${sentCount === 1 ? "number" : "numbers"}`,
          description: `${context.fullName} will receive the message right away.`,
        });
      } else {
        toast({
          variant: "info",
          title: isMessageMode ? "WhatsApp links ready" : "Fresh invite ready",
          description: "Use the green Send on WhatsApp buttons below.",
        });
      }
    } catch (err) {
      setError(toErrorMessage(err, "Could not send WhatsApp message"));
    } finally {
      setSendingApi(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="h-4 w-4 text-emerald-600" />
            {isMessageMode ? "WhatsApp Resident" : "Send Onboarding Invite"} · {context.fullName}
          </DialogTitle>
          <Badge variant={context.cloudApiActive ? "vacant" : "reserved"}>
            {context.cloudApiActive
              ? "Auto-WhatsApp Active"
              : "1-Click Free WhatsApp Desk"}
          </Badge>
        </div>
        <DialogDescription>
          {isMessageMode
            ? "Message this resident directly on their valid registered number and/or another WhatsApp number."
            : "Invite links stay hidden on screen for resident privacy. Send directly to WhatsApp, send along to the registered mobile number, or scan at reception."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 pt-1">
        {error && <Alert variant="destructive">{error}</Alert>}

        {/* Target Phone Controls */}
        <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Phone className="h-3.5 w-3.5 text-muted-foreground" />
              Registered Mobile
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {context.registeredPhone}
              </span>
              <Badge variant={isRegisteredPhoneValid ? "vacant" : "maintenance"}>
                {isRegisteredPhoneValid ? "Valid" : "Check digits"}
              </Badge>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={sameAsRegistered}
              onChange={(e) => setSameAsRegistered(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            WhatsApp number is same as registered mobile
          </label>

          {!sameAsRegistered && (
            <div className="space-y-2.5 pt-1 border-t border-border/60">
              <div className="space-y-1.5">
                <Label htmlFor="share-wa-phone">Dedicated WhatsApp Number</Label>
                <Input
                  id="share-wa-phone"
                  value={whatsappInput}
                  onChange={(e) => setWhatsappInput(e.target.value)}
                  placeholder="e.g. 9899887766"
                  className="h-9 text-xs"
                />
              </div>
              {isRegisteredPhoneValid && (
                <label className="flex items-center gap-2.5 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendToRegisteredToo}
                    onChange={(e) => setSendToRegisteredToo(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  Also send to registered mobile ({context.registeredPhone})
                </label>
              )}
            </div>
          )}
        </div>

        {/* Message composer when messaging a verified resident */}
        {isMessageMode && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <Label htmlFor="wa-custom-msg" className="text-xs">
                WhatsApp Message
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: "Rent Reminder",
                    text: `Hello ${context.fullName}, gentle reminder to clear this month's hostel invoice from your portal. Reply here once done!`,
                  },
                  {
                    label: "General Notice",
                    text: `Hello ${context.fullName}, please check the HostelOps noticeboard for an important update from ${context.propertyName ?? "management"}.`,
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setCustomMessage(preset.text)}
                    className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium hover:border-primary/50 hover:text-primary cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <Textarea
              id="wa-custom-msg"
              rows={3}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="text-xs"
            />
          </div>
        )}

        {/* Delivery Result Summary when dispatched via free API */}
        {context.deliveries.length > 0 && (
          <div className="space-y-2">
            {context.deliveries.map((item) => (
              <div
                key={`${item.target}-${item.normalizedPhone}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-card px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  {item.deliveredVia === "WHATSAPP" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  ) : (
                    <MessageSquare className="h-3.5 w-3.5 text-primary shrink-0" />
                  )}
                  <div>
                    <span className="font-medium">
                      {item.target === "WHATSAPP" ? "WhatsApp" : "Registered"} ·{" "}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {item.phone}
                    </span>
                  </div>
                </div>
                <Badge
                  variant={
                    item.deliveredVia === "WHATSAPP" ? "vacant" : "secondary"
                  }
                >
                  {item.deliveredVia === "WHATSAPP"
                    ? "Sent Automatically"
                    : item.deliveredVia === "SKIPPED_NO_CONSENT"
                      ? "Opted Out"
                      : "1-Click Chat Ready"}
                </Badge>
              </div>
            ))}
          </div>
        )}

        {/* Direct Action Triggers */}
        <div className="space-y-2">
          {context.cloudApiActive && (
            <Button
              type="button"
              className="w-full"
              isLoading={sendingApi}
              onClick={() => void handleSendViaWhatsAppApi()}
            >
              <Send className="h-3.5 w-3.5" />
              {hasDistinctRegisteredTarget
                ? "Send Automatically to WhatsApp & Registered Number"
                : "Send Automatically on WhatsApp"}
            </Button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {whatsappDirectUrl ? (
              <a
                href={whatsappDirectUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {sameAsRegistered ? "WhatsApp Resident" : `WhatsApp (${effectiveWhatsappPhone})`}
                <ExternalLink className="h-3 w-3 opacity-80" />
              </a>
            ) : (
              <Button type="button" variant="outline" disabled className="text-xs">
                Enter valid 10–15 digit phone
              </Button>
            )}

            {registeredDirectUrl ? (
              <a
                href={registeredDirectUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-emerald-600/35 bg-emerald-50/70 px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100/70 dark:bg-emerald-950/30 dark:text-emerald-300"
              >
                <Phone className="h-3.5 w-3.5" />
                Also Send to Registered
                <ExternalLink className="h-3 w-3 opacity-75" />
              </a>
            ) : !isMessageMode ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowQr((prev) => !prev)}
              >
                <QrCode className="h-3.5 w-3.5" />
                {showQr ? "Hide Desk QR" : "Scan Desk QR"}
              </Button>
            ) : null}
          </div>

          {!isMessageMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyPrivateLink()}
                disabled={!context.onboardingUrl}
              >
                {copiedPrivateLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedPrivateLink ? "Private Link Copied" : "Copy Private Link"}
              </Button>

              {registeredDirectUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowQr((prev) => !prev)}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {showQr ? "Hide Desk QR" : "Show Desk QR"}
                </Button>
              )}

              {!context.cloudApiActive && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  isLoading={sendingApi}
                  onClick={() => void handleSendViaWhatsAppApi()}
                >
                  Refresh Private Link
                </Button>
              )}
            </div>
          )}
        </div>

        {!isMessageMode && showQr && qrDataUrl && (
          <div className="flex flex-col items-center rounded-xl border border-border/80 bg-white p-4 text-center dark:bg-zinc-950">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`Onboarding QR code for ${context.fullName}`}
              width={176}
              height={176}
              className="h-44 w-44 rounded-lg"
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Ask <span className="font-medium text-foreground">{context.fullName}</span> to scan with their phone camera to complete digital check-in &amp; ID upload.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
