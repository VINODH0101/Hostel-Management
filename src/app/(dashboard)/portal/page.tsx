"use client";

import * as React from "react";
import {
  BedDouble,
  Check,
  CreditCard,
  FileText,
  QrCode,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { GatePassQr } from "@/components/gate-pass-qr";
import { UpiCheckoutDialog } from "@/components/upi-checkout-dialog";
import {
  ActionFeedback,
  type FeedbackState,
} from "@/components/ui/action-feedback";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatDateIN, formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR, rupeesToPaise } from "@/lib/money";
import type {
  GatewayCheckoutSession,
  PaymentGatewayCapabilities,
} from "@/lib/payments/gateway";
import { formatStatusLabel } from "@/lib/utils";

export default function ResidentPortalPage() {
  const { toast } = useToast();
  const [disputeDeductionId, setDisputeDeductionId] = React.useState<string | null>(
    null
  );
  const [noticeReason, setNoticeReason] = React.useState("");
  const [data, setData] = React.useState<{
    resident: { id: string; fullName: string; onboardingStatus: string; primaryPropertyId: string };
    property: { name: string; city: string; rulesText: string };
    stays: Array<{
      stayId: string;
      status: string;
      roomNumber: string;
      bedCode: string;
      monthlyRentPaise: number;
      depositPaise: number;
      checkInDate: string;
    }>;
    ledger: {
      outstandingBalancePaise: number;
      depositHeldPaise: number;
      entries: Array<{ id: string; description: string; direction: string; amountPaise: number; createdAt: string }>;
    };
    invoices: Array<{ id: string; invoiceNumber: string; cycleKey: string; totalPaise: number; paidPaise: number; status: string }>;
    payments: Array<{ id: string; receiptNumber: string; amountPaise: number; status: string; method: string }>;
    documents: Array<{ id: string; docType: string; originalFilename: string; verificationStatus: string }>;
    tickets: Array<{ id: string; ticketCode: string; title: string; priority: string; status: string }>;
    leavePasses: Array<{ id: string; passCode: string; destination: string; status: string; expectedReturnAt: string }>;
    checkouts: Array<{ id: string; status: string; depositHeldPaise: number; refundablePaise: number }>;
    deductions: Array<{ id: string; category: string; description: string; amountPaise: number; status: string }>;
    announcements: Array<{ id: string; title: string; body: string; publishedAt: string }>;
    gatewayCapabilities?: PaymentGatewayCapabilities;
  } | null>(null);

  const [payAmount, setPayAmount] = React.useState("4500");
  const [utrRef, setUtrRef] = React.useState("");
  const [ticketForm, setTicketForm] = React.useState({
    category: "ELECTRICAL",
    priority: "MEDIUM",
    title: "",
    description: "",
  });
  const [leaveForm, setLeaveForm] = React.useState({
    destination: "",
    reason: "",
    hours: 24,
  });
  const [error, setError] = React.useState<string | null>(null);
  const [payFeedback, setPayFeedback] = React.useState<FeedbackState>(null);
  const [upiModalError, setUpiModalError] = React.useState<string | null>(null);
  const [ticketFeedback, setTicketFeedback] = React.useState<FeedbackState>(null);
  const [leaveFeedback, setLeaveFeedback] = React.useState<FeedbackState>(null);
  const [checkoutFeedback, setCheckoutFeedback] =
    React.useState<FeedbackState>(null);
  const [busy, setBusy] = React.useState(false);
  const [acknowledgingId, setAcknowledgingId] = React.useState<string | null>(null);
  const [checkoutSession, setCheckoutSession] =
    React.useState<GatewayCheckoutSession | null>(null);
  const [checkoutOpen, setCheckoutOpen] = React.useState(false);

  const applyPortalPayload = React.useCallback((json: NonNullable<typeof data>) => {
    setData(json);
    const outstanding = json.ledger?.outstandingBalancePaise ?? 0;
    setPayAmount(outstanding > 0 ? String(Math.round(outstanding / 100)) : "0");
  }, []);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/portal");
      const json = await readJsonSafe<NonNullable<typeof data>>(res);
      if (res.ok && json) {
        applyPortalPayload(json);
      }
    } catch {
      // Background refresh keeps prior state rather than crashing the view
    }
  }, [applyPortalPayload]);

  React.useEffect(() => {
    let active = true;
    fetch("/api/portal")
      .then(async (res) => {
        const json = await readJsonSafe<NonNullable<typeof data>>(res);
        if (active && res.ok && json) applyPortalPayload(json);
      })
      .catch(() => {
        if (active) setError("Unable to load resident portal right now.");
      });
    return () => {
      active = false;
    };
  }, [applyPortalPayload]);

  async function startUpiCheckout() {
    if (!data) return;
    setBusy(true);
    setPayFeedback(null);
    setUpiModalError(null);
    try {
      const amountPaise = rupeesToPaise(payAmount);
      const orderRes = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ONLINE_GATEWAY_ORDER",
          residentId: data.resident.id,
          stayId: data.stays[0]?.stayId,
          amountPaise,
          method: "UPI",
          idempotencyKey: `portal-upi-${Date.now()}`,
        }),
      });
      const orderJson = await readJsonSafe<{
        gatewayCheckout?: GatewayCheckoutSession;
      }>(orderRes);
      if (!orderRes.ok) {
        const msg = formatApiErrorMessage(orderJson, "Order failed");
        setPayFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not start UPI checkout", description: msg });
        return;
      }

      setCheckoutSession(orderJson?.gatewayCheckout ?? null);
      setCheckoutOpen(true);
    } catch (e) {
      const msg = toErrorMessage(e, "Payment error");
      setPayFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Payment error", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function handleSandboxWebhookResult(
    event: "payment.captured" | "payment.failed"
  ) {
    if (!checkoutSession) return;
    setBusy(true);
    setUpiModalError(null);
    try {
      const res = await fetch("/api/payments/sandbox-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event,
          gatewayOrderId: checkoutSession.gatewayOrderId,
          gatewayPaymentId: `pay_upi_${Date.now()}`,
        }),
      });
      const json = await readJsonSafe<{
        whatsappReceipt?: { deliveredVia?: string } | null;
      }>(res);
      if (!res.ok) {
        setUpiModalError(formatApiErrorMessage(json, "Could not confirm payment"));
        return;
      }
      setCheckoutOpen(false);
      setCheckoutSession(null);
      setUpiModalError(null);
      const waConfirmed = json?.whatsappReceipt?.deliveredVia === "WHATSAPP";
      const text =
        event === "payment.captured"
          ? waConfirmed
            ? "Payment confirmed! Your digital receipt is ready and sent on WhatsApp."
            : "Payment confirmed! Your digital receipt is ready."
          : "Test payment declined — no balance changes were made.";
      setPayFeedback({
        type: event === "payment.captured" ? "success" : "info",
        text,
      });
      toast({
        variant: event === "payment.captured" ? "success" : "info",
        title:
          event === "payment.captured"
            ? "UPI payment confirmed"
            : "Test payment declined",
        description: text,
      });
      await load();
    } catch (e) {
      setUpiModalError(e instanceof Error ? e.message : "Payment confirmation error");
    } finally {
      setBusy(false);
    }
  }

  async function submitCheckoutUtr(utr: string) {
    if (!data || !checkoutSession) return;
    setBusy(true);
    setUpiModalError(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "OFFLINE_OR_PROOF",
          residentId: data.resident.id,
          stayId: data.stays[0]?.stayId,
          amountPaise: checkoutSession.amountPaise,
          method: "UPI",
          utrReference: utr,
          asProofPending: true,
          idempotencyKey: `portal-upi-utr-${Date.now()}`,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        setUpiModalError(formatApiErrorMessage(json, "UTR submission failed"));
        return;
      }
      setCheckoutOpen(false);
      setCheckoutSession(null);
      setUpiModalError(null);
      const okText = "UPI reference submitted for accountant verification.";
      setPayFeedback({ type: "success", text: okText });
      toast({
        variant: "success",
        title: "UPI reference submitted",
        description: "Queued for accountant verification.",
      });
      await load();
    } catch (e) {
      setUpiModalError(toErrorMessage(e, "Payment error"));
    } finally {
      setBusy(false);
    }
  }

  async function submitUtrProof(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setPayFeedback(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "OFFLINE_OR_PROOF",
          residentId: data.resident.id,
          stayId: data.stays[0]?.stayId,
          amountPaise: rupeesToPaise(payAmount),
          method: "BANK_TRANSFER",
          utrReference: utrRef,
          asProofPending: true,
          idempotencyKey: `portal-utr-${Date.now()}`,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Submission failed");
        setPayFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Submission failed", description: msg });
        return;
      }
      setUtrRef("");
      const okMsg = "Payment proof submitted for accountant review.";
      setPayFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Payment proof submitted" });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Could not submit payment proof");
      setPayFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Submission failed", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function raiseComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setTicketFeedback(null);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: data.resident.primaryPropertyId,
          residentId: data.resident.id,
          ...ticketForm,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Failed to raise complaint");
        setTicketFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not submit complaint", description: msg });
        return;
      }
      setTicketForm({ category: "ELECTRICAL", priority: "MEDIUM", title: "", description: "" });
      setTicketFeedback({ type: "success", text: "Maintenance ticket submitted." });
      toast({ variant: "success", title: "Maintenance ticket submitted" });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Failed to raise complaint");
      setTicketFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not submit complaint", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function requestLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setLeaveFeedback(null);
    try {
      const now = Date.now();
      const res = await fetch("/api/leave-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          residentId: data.resident.id,
          destination: leaveForm.destination,
          reason: leaveForm.reason,
          plannedExitAt: new Date(now + 3600 * 1000).toISOString(),
          expectedReturnAt: new Date(now + (leaveForm.hours + 1) * 3600 * 1000).toISOString(),
        }),
      });
      const json = await readJsonSafe<{ leavePass?: { passCode?: string } }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Leave request failed");
        setLeaveFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Leave request failed", description: msg });
        return;
      }
      setLeaveForm({ destination: "", reason: "", hours: 24 });
      const okMsg = `Leave request submitted (${json?.leavePass?.passCode ?? "Queued"}).`;
      setLeaveFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Leave request submitted", description: okMsg });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Leave request failed");
      setLeaveFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Leave request failed", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function acknowledgeDeduction(deductionId: string) {
    setCheckoutFeedback(null);
    setAcknowledgingId(deductionId);
    try {
      const res = await fetch(`/api/deductions/${deductionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ACKNOWLEDGE" }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not acknowledge deduction");
        setCheckoutFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Acknowledgement failed", description: msg });
        return;
      }
      setCheckoutFeedback({
        type: "success",
        text: "Deduction acknowledged and reflected in your final refund calculation.",
      });
      toast({
        variant: "success",
        title: "Deduction acknowledged",
        description: "Approved deduction is now reflected in your final refund calculation.",
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Could not acknowledge deduction");
      setCheckoutFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Acknowledgement failed", description: msg });
    } finally {
      setAcknowledgingId(null);
    }
  }

  async function disputeDeduction(deductionId: string, reason?: string) {
    if (!reason) {
      setDisputeDeductionId(deductionId);
      return;
    }
    setCheckoutFeedback(null);
    try {
      const res = await fetch(`/api/deductions/${deductionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DISPUTE", reason }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not submit dispute");
        setCheckoutFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      setCheckoutFeedback({
        type: "info",
        text: "Dispute recorded. Settlement cannot finalize silently until reviewed.",
      });
      toast({
        variant: "info",
        title: "Dispute recorded",
        description: "Settlement cannot finalize silently until reviewed.",
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Could not submit dispute");
      setCheckoutFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  async function submitCheckoutNoticeFromPortal(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.stays[0] || !noticeReason.trim()) return;
    setBusy(true);
    setCheckoutFeedback(null);
    try {
      const res = await fetch("/api/checkouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stayId: data.stays[0].stayId,
          reason: noticeReason.trim(),
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Failed to submit notice");
        setCheckoutFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not submit notice", description: msg });
        return;
      }
      setNoticeReason("");
      setCheckoutFeedback({
        type: "success",
        text: "Checkout notice submitted. Original notice timestamp has been preserved.",
      });
      toast({
        variant: "success",
        title: "Checkout notice submitted",
        description: "Original notice timestamp has been preserved.",
      });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Failed to submit notice");
      setCheckoutFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not submit notice", description: msg });
    } finally {
      setBusy(false);
    }
  }

  const invoicesPager = usePagination(data?.invoices ?? [], 5);
  const paymentsPager = usePagination(data?.payments ?? [], 5);
  const ledgerPager = usePagination(data?.ledger.entries ?? [], 8);
  const ticketsPager = usePagination(data?.tickets ?? [], 6);
  const passesPager = usePagination(data?.leavePasses ?? [], 5);

  if (!data) {
    return (
      <div className="space-y-5">
        <CardGridSkeleton count={3} />
      </div>
    );
  }

  const activeStay = data.stays[0];
  const dues = Math.max(0, data.ledger.outstandingBalancePaise);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border bg-gradient-to-r from-blue-600/10 via-indigo-500/5 to-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Resident Self-Service Portal
          </p>
          <h1 className="text-2xl font-bold tracking-tight mt-0.5">
            Welcome, {data.resident.fullName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {data.property?.name} ({data.property?.city})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={dues === 0 ? "vacant" : "maintenance"}>
            {dues === 0 ? "All Dues Clear" : `Due: ${formatINR(dues)}`}
          </Badge>
          {activeStay && (
            <Badge variant="occupied">
              Room {activeStay.roomNumber} · {activeStay.bedCode}
            </Badge>
          )}
        </div>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}

      <div className="grid sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
              <BedDouble className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Assigned Bed & Rent</p>
              <p className="font-bold text-base tabular-nums">
                {activeStay
                  ? `Room ${activeStay.roomNumber} · ${activeStay.bedCode}`
                  : "Checked Out"}
              </p>
              {activeStay && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatINR(activeStay.monthlyRentPaise)}/mo
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-xl bg-destructive/10 p-2.5 text-destructive shrink-0">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Current Dues Balance</p>
              <p className="font-bold text-base text-destructive tabular-nums">
                {formatINR(dues)}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-xl bg-green-500/10 p-2.5 text-green-600 shrink-0">
              <FileText className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Security Deposit Held</p>
              <p className="font-bold text-base tabular-nums">
                {formatINR(data.ledger.depositHeldPaise)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="payments">
        <TabsList>
          <TabsTrigger value="payments">Payments & Account</TabsTrigger>
          <TabsTrigger value="complaints">Complaints</TabsTrigger>
          <TabsTrigger value="leave">Leave & Gate Pass</TabsTrigger>
          <TabsTrigger value="checkout">Move-Out & Documents</TabsTrigger>
        </TabsList>

        <TabsContent value="payments" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  Pay Dues Online or Upload Payment Proof
                </CardTitle>
                {data.gatewayCapabilities && (
                  <Badge
                    variant={
                      data.gatewayCapabilities.simulationAllowed ? "reserved" : "vacant"
                    }
                  >
                    {data.gatewayCapabilities.modeLabel}
                  </Badge>
                )}
              </div>
              <CardDescription>
                Scan the UPI QR code to pay online immediately, or enter a UPI / bank
                payment reference for verification.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <ActionFeedback
                feedback={payFeedback}
                onDismiss={() => setPayFeedback(null)}
              />
              {data.ledger.outstandingBalancePaise <= 0 ? (
                <Alert variant="success">
                  All dues clear — you have no outstanding balance right now.
                </Alert>
              ) : (
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="space-y-1.5">
                    <Label>Amount (INR)</Label>
                    <Input
                      className="w-full sm:w-40"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                    />
                  </div>
                  <Button
                    onClick={startUpiCheckout}
                    isLoading={busy}
                    disabled={rupeesToPaise(payAmount) <= 0}
                  >
                    <QrCode className="h-4 w-4" />
                    Pay via UPI
                  </Button>
                </div>
              )}

              <form onSubmit={submitUtrProof} className="flex flex-wrap gap-3 items-end pt-3 border-t">
                <div className="space-y-1.5">
                  <Label>Bank / UPI Reference Number</Label>
                  <Input
                    required
                    placeholder="e.g. 123456789012"
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="outline" isLoading={busy}>
                  Submit Proof for Verification
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Invoices & Receipts</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {data.invoices.length === 0 && data.payments.length === 0 ? (
                  <p className="text-muted-foreground">No invoices or payment receipts yet.</p>
                ) : (
                  <>
                    {data.invoices.length > 0 && (
                      <div className="space-y-2">
                        <p className="font-semibold text-muted-foreground uppercase tracking-wide text-[11px]">
                          Invoices
                        </p>
                        {invoicesPager.pagedItems.map((inv) => (
                          <div key={inv.id} className="flex justify-between items-center rounded border p-2.5">
                            <div>
                              <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                              <p className="text-muted-foreground">
                                {inv.cycleKey} · {formatINR(inv.totalPaise)} ({formatStatusLabel(inv.status)})
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <a
                                href={`/api/invoices/${inv.id}/pdf?view=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline"
                              >
                                View PDF
                              </a>
                              <a href={`/api/invoices/${inv.id}/pdf`} className="text-primary underline">
                                Download
                              </a>
                            </div>
                          </div>
                        ))}
                        <PaginationControls
                          page={invoicesPager.page}
                          totalPages={invoicesPager.totalPages}
                          totalItems={invoicesPager.totalItems}
                          pageSize={invoicesPager.pageSize}
                          onPageChange={invoicesPager.setPage}
                          onPageSizeChange={invoicesPager.setPageSize}
                          pageSizeOptions={[5, 10, 20]}
                          itemLabel="invoices"
                        />
                      </div>
                    )}

                    {data.payments.length > 0 && (
                      <div className="space-y-2 pt-2 border-t">
                        <p className="font-semibold text-muted-foreground uppercase tracking-wide text-[11px]">
                          Payment Receipts
                        </p>
                        {paymentsPager.pagedItems.map((p) => (
                          <div key={p.id} className="flex justify-between items-center rounded border p-2.5">
                            <div>
                              <span className="font-mono font-semibold">{p.receiptNumber}</span>
                              <p className="text-muted-foreground">
                                {formatINR(p.amountPaise)} · {formatStatusLabel(p.status)}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <a
                                href={`/api/payments/${p.id}/receipt?view=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline"
                              >
                                View PDF
                              </a>
                              <a href={`/api/payments/${p.id}/receipt`} className="text-primary underline">
                                Download
                              </a>
                            </div>
                          </div>
                        ))}
                        <PaginationControls
                          page={paymentsPager.page}
                          totalPages={paymentsPager.totalPages}
                          totalItems={paymentsPager.totalItems}
                          pageSize={paymentsPager.pageSize}
                          onPageChange={paymentsPager.setPage}
                          onPageSizeChange={paymentsPager.setPageSize}
                          pageSizeOptions={[5, 10, 20]}
                          itemLabel="receipts"
                        />
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">My Account Activity</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {ledgerPager.pagedItems.map((e) => (
                  <div key={e.id} className="flex justify-between rounded border p-2">
                    <span>{e.description}</span>
                    <span className="font-semibold">
                      {e.direction === "CREDIT" ? "-" : "+"}
                      {formatINR(e.amountPaise)}
                    </span>
                  </div>
                ))}
                <PaginationControls
                  page={ledgerPager.page}
                  totalPages={ledgerPager.totalPages}
                  totalItems={ledgerPager.totalItems}
                  pageSize={ledgerPager.pageSize}
                  onPageChange={ledgerPager.setPage}
                  onPageSizeChange={ledgerPager.setPageSize}
                  pageSizeOptions={[5, 8, 15, 25]}
                  itemLabel="entries"
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="complaints" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wrench className="h-4 w-4 text-primary" /> Submit Maintenance Complaint
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ActionFeedback
                feedback={ticketFeedback}
                onDismiss={() => setTicketFeedback(null)}
              />
              <form onSubmit={raiseComplaint} className="space-y-4">
                <div className="grid sm:grid-cols-3 gap-4">
                  <Select
                    value={ticketForm.category}
                    onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                  >
                    <option value="ELECTRICAL">Electrical</option>
                    <option value="PLUMBING">Plumbing</option>
                    <option value="INTERNET">Wi-Fi</option>
                    <option value="FURNITURE">Furniture</option>
                  </Select>
                  <Select
                    value={ticketForm.priority}
                    onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="EMERGENCY">Emergency</option>
                  </Select>
                  <Input
                    required
                    minLength={2}
                    placeholder="Issue summary (min 2 characters)"
                    value={ticketForm.title}
                    onChange={(e) => setTicketForm({ ...ticketForm, title: e.target.value })}
                  />
                </div>
                <Textarea
                  required
                  minLength={2}
                  rows={2}
                  placeholder="Describe the repair needed..."
                  value={ticketForm.description}
                  onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })}
                />
                <Button type="submit" isLoading={busy}>
                  Submit Complaint
                </Button>
              </form>
            </CardContent>
          </Card>

          {ticketsPager.pagedItems.map((t) => (
            <div key={t.id} className="rounded-lg border p-3 flex justify-between text-xs bg-card">
              <span>
                <strong>{t.ticketCode}</strong> · {t.title}
              </span>
              <Badge variant="outline">{formatStatusLabel(t.status)}</Badge>
            </div>
          ))}
          <PaginationControls
            page={ticketsPager.page}
            totalPages={ticketsPager.totalPages}
            totalItems={ticketsPager.totalItems}
            pageSize={ticketsPager.pageSize}
            onPageChange={ticketsPager.setPage}
            onPageSizeChange={ticketsPager.setPageSize}
            pageSizeOptions={[5, 6, 12, 24]}
            itemLabel="complaints"
          />
        </TabsContent>

        <TabsContent value="leave" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="h-4 w-4 text-primary" /> Apply for Leave / Out-Pass
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ActionFeedback
                feedback={leaveFeedback}
                onDismiss={() => setLeaveFeedback(null)}
              />
              <form onSubmit={requestLeave} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                <Input
                  required
                  placeholder="Destination"
                  value={leaveForm.destination}
                  onChange={(e) =>
                    setLeaveForm({ ...leaveForm, destination: e.target.value })
                  }
                />
                <Input
                  required
                  placeholder="Reason"
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                />
                <Input
                  type="number"
                  min={2}
                  max={720}
                  value={leaveForm.hours}
                  onChange={(e) =>
                    setLeaveForm({ ...leaveForm, hours: Number(e.target.value) })
                  }
                />
                <Button type="submit" isLoading={busy}>
                  Request Pass
                </Button>
              </form>
            </CardContent>
          </Card>

          {passesPager.pagedItems.map((lp) => (
            <div
              key={lp.id}
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs bg-card"
            >
              <div className="space-y-1.5">
                <p className="font-semibold text-sm">
                  <span className="font-mono">{lp.passCode}</span> · {lp.destination}
                </p>
                <p className="text-muted-foreground">
                  Return by {formatDateTimeIN(lp.expectedReturnAt)}
                </p>
                <Badge variant={lp.status === "APPROVED" ? "vacant" : "occupied"}>
                  {formatStatusLabel(lp.status)}
                </Badge>
              </div>
              {lp.status === "APPROVED" && (
                <GatePassQr passCode={lp.passCode} id={lp.id} />
              )}
            </div>
          ))}
          <PaginationControls
            page={passesPager.page}
            totalPages={passesPager.totalPages}
            totalItems={passesPager.totalItems}
            pageSize={passesPager.pageSize}
            onPageChange={passesPager.setPage}
            onPageSizeChange={passesPager.setPageSize}
            pageSizeOptions={[5, 10, 20]}
            itemLabel="leave passes"
          />
        </TabsContent>

        <TabsContent value="checkout" className="space-y-4">
          <ActionFeedback
            feedback={checkoutFeedback}
            onDismiss={() => setCheckoutFeedback(null)}
          />
          {activeStay && data.checkouts.length === 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Submit Move-Out Notice</CardTitle>
                <CardDescription>
                  Your submission is timestamped immediately against property notice policy.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={submitCheckoutNoticeFromPortal}
                  className="flex flex-wrap gap-2 items-end"
                >
                  <Input
                    required
                    className="flex-1 min-w-[200px]"
                    placeholder="Reason for moving out..."
                    value={noticeReason}
                    onChange={(e) => setNoticeReason(e.target.value)}
                  />
                  <Button type="submit" isLoading={busy}>
                    Submit Notice
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {data.checkouts.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  Move-Out Status: {formatStatusLabel(c.status)}
                </CardTitle>
                <CardDescription>
                  Deposit Held: {formatINR(c.depositHeldPaise)} · Refund Due:{" "}
                  {formatINR(c.refundablePaise)}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.deductions.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5"
                  >
                    <span>
                      [{formatStatusLabel(d.category)}] {d.description} — {formatINR(d.amountPaise)} ({formatStatusLabel(d.status)})
                    </span>
                    {d.status === "PROPOSED" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          isLoading={acknowledgingId === d.id}
                          disabled={Boolean(acknowledgingId)}
                          onClick={() => void acknowledgeDeduction(d.id)}
                        >
                          <Check className="h-3.5 w-3.5" /> Acknowledge
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void disputeDeduction(d.id)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" /> Dispute Deduction
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Notices & Documents</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {data.announcements.map((a) => (
                <div key={a.id} className="rounded border p-2.5">
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-muted-foreground">{a.body}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {formatDateIN(a.publishedAt)}
                  </p>
                </div>
              ))}
              {data.documents.map((doc) => (
                <div key={doc.id} className="flex justify-between rounded border p-2.5">
                  <span>
                    {formatStatusLabel(doc.docType)} ({doc.originalFilename}) — {formatStatusLabel(doc.verificationStatus)}
                  </span>
                  <a href={`/api/files/${doc.id}`} className="text-primary underline">
                    View Document
                  </a>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ReasonDialog
        open={Boolean(disputeDeductionId)}
        onOpenChange={(open) => {
          if (!open) setDisputeDeductionId(null);
        }}
        title="Dispute Proposed Deposit Deduction"
        description="Your dispute pauses final deposit settlement until an authorized manager reviews it."
        label="Dispute Explanation"
        confirmLabel="Submit Dispute"
        onConfirm={async (reason) => {
          if (disputeDeductionId) await disputeDeduction(disputeDeductionId, reason);
        }}
      />

      <UpiCheckoutDialog
        open={checkoutOpen}
        onOpenChange={(open) => {
          setCheckoutOpen(open);
          if (!open) {
            setCheckoutSession(null);
            setUpiModalError(null);
          }
        }}
        session={checkoutSession}
        busy={busy}
        error={upiModalError}
        onConfirmSandbox={() => handleSandboxWebhookResult("payment.captured")}
        onFailSandbox={() => handleSandboxWebhookResult("payment.failed")}
        onSubmitUtrProof={submitCheckoutUtr}
      />
    </div>
  );
}
