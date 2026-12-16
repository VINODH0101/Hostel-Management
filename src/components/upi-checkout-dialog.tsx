"use client";

import * as React from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, ShieldCheck, Smartphone } from "lucide-react";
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
import { formatINR } from "@/lib/money";
import type { GatewayCheckoutSession } from "@/lib/payments/gateway";

interface UpiCheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: GatewayCheckoutSession | null;
  busy?: boolean;
  error?: string | null;
  onConfirmSandbox?: () => Promise<void>;
  onFailSandbox?: () => Promise<void>;
  onSubmitUtrProof?: (utr: string) => Promise<void>;
}

export function UpiCheckoutDialog({
  open,
  onOpenChange,
  session,
  busy = false,
  error,
  onConfirmSandbox,
  onFailSandbox,
  onSubmitUtrProof,
}: UpiCheckoutDialogProps) {
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [copiedField, setCopiedField] = React.useState<"vpa" | "uri" | null>(null);
  const [utrInput, setUtrInput] = React.useState("");

  React.useEffect(() => {
    let active = true;
    const uri = session?.upiUri;
    if (!open || !uri) {
      return;
    }
    QRCode.toDataURL(uri, {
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
  }, [open, session?.upiUri]);

  async function copyText(text: string, field: "vpa" | "uri") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard API may be restricted in non-HTTPS contexts
    }
  }

  async function handleUtrSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onSubmitUtrProof || !utrInput.trim()) return;
    await onSubmitUtrProof(utrInput.trim());
    setUtrInput("");
  }

  if (!session) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Smartphone className="h-5 w-5 text-primary" />
              UPI Payment Checkout
            </DialogTitle>
            <Badge
              variant={session.simulationAllowed ? "reserved" : "vacant"}
              className="shrink-0"
            >
              {session.modeLabel}
            </Badge>
          </div>
          <DialogDescription>
            Receipt <span className="font-mono font-semibold text-foreground">{session.receiptNumber}</span>{" "}
            · Amount{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatINR(session.amountPaise)}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && <Alert variant="destructive">{error}</Alert>}
          {session.upiUri ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border bg-muted/20 p-4">
              {qrDataUrl ? (
                <div className="rounded-xl border bg-white p-2.5 shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt={`UPI payment QR for ${session.receiptNumber}`}
                    width={192}
                    height={192}
                    className="block h-44 w-44"
                  />
                </div>
              ) : (
                <div className="flex h-44 w-44 items-center justify-center rounded-xl border bg-muted/40 text-xs text-muted-foreground">
                  Preparing QR...
                </div>
              )}

              <div className="text-center space-y-1">
                <p className="text-sm font-semibold">{session.merchantName}</p>
                {session.merchantVpa && (
                  <div className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs">
                    <span className="font-mono">{session.merchantVpa}</span>
                    <button
                      type="button"
                      onClick={() => copyText(session.merchantVpa!, "vpa")}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label="Copy UPI ID"
                    >
                      {copiedField === "vpa" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <a
                  href={session.upiUri}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted transition-colors"
                >
                  Open in UPI App
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyText(session.upiUri!, "uri")}
                >
                  {copiedField === "uri" ? "Copied Link" : "Copy UPI Link"}
                </Button>
              </div>
            </div>
          ) : (
            <Alert variant="info" className="text-xs">
              Order{" "}
              <span className="font-mono font-semibold">{session.gatewayOrderId}</span>{" "}
              created. Complete the payment in your UPI app or Razorpay checkout — your balance and digital receipt update automatically.
            </Alert>
          )}

          {session.simulationAllowed ? (
            <div className="space-y-3 rounded-xl border border-amber-300/60 bg-amber-50/50 p-3.5 dark:bg-amber-950/20">
              <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  <strong>Test Payment Mode</strong> — Demo workspace only; no real money is deducted. Scan the QR to preview the payment flow or tap below to test instant settlement and receipt generation.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => onConfirmSandbox?.()}
                  isLoading={busy}
                  className="flex-1"
                >
                  Complete Test Payment
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onFailSandbox?.()}
                  disabled={busy}
                >
                  Decline Test
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleUtrSubmit} className="space-y-2 rounded-xl border p-3">
              <Label htmlFor="upi-utr-ref" className="text-xs">
                Already paid via UPI? Enter 12-digit UPI / Bank Reference No. (UTR)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="upi-utr-ref"
                  required
                  placeholder="12-digit UTR / UPI Ref"
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                />
                <Button type="submit" size="sm" isLoading={busy}>
                  Submit UTR
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
