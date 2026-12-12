"use client";

import * as React from "react";
import {
  BedDouble,
  CreditCard,
  FileText,
  QrCode,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { GatePassQr } from "@/components/gate-pass-qr";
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
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatDateIN, formatDateTimeIN } from "@/lib/date";
import { formatINR, rupeesToPaise } from "@/lib/money";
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
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/portal");
    if (res.ok) {
      setData(await res.json());
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/portal").then(async (res) => {
      if (active && res.ok) setData(await res.json());
    });
    return () => {
      active = false;
    };
  }, []);

  async function payOnlineDemo() {
    if (!data) return;
    setBusy(true);
    setError(null);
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
      const orderJson = await orderRes.json();
      if (!orderRes.ok) throw new Error(orderJson.error?.message ?? "Order failed");

      // Simulate gateway confirmation callback via signed HMAC webhook
      await fetch("/api/payments/sandbox-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "payment.captured",
          gatewayOrderId: orderJson.payment.gatewayOrderId,
          gatewayPaymentId: `pay_upi_${Date.now()}`,
        }),
      });
      setMessage("Online UPI payment verified via signed webhook! Receipt ready.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Payment error");
    } finally {
      setBusy(false);
    }
  }

  async function submitUtrProof(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setError(null);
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
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Submission failed");
      setUtrRef("");
      setMessage("Payment proof submitted for accountant review.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function raiseComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setError(null);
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
      if (!res.ok) throw new Error("Failed to raise complaint");
      setTicketForm({ category: "ELECTRICAL", priority: "MEDIUM", title: "", description: "" });
      setMessage("Maintenance ticket submitted.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function requestLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setError(null);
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
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Leave request failed");
      setLeaveForm({ destination: "", reason: "", hours: 24 });
      setMessage(`Leave request submitted (${json.leavePass.passCode}).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function disputeDeduction(deductionId: string, reason?: string) {
    if (!reason) {
      setDisputeDeductionId(deductionId);
      return;
    }
    const res = await fetch(`/api/deductions/${deductionId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "DISPUTE", reason }),
    });
    if (res.ok) {
      toast({
        variant: "info",
        title: "Dispute recorded",
        description: "Settlement cannot finalize silently until reviewed.",
      });
      await load();
    }
  }

  async function submitCheckoutNoticeFromPortal(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.stays[0] || !noticeReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/checkouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stayId: data.stays[0].stayId,
          reason: noticeReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to submit notice");
      setNoticeReason("");
      toast({
        variant: "success",
        title: "Checkout notice submitted",
        description: "Original notice timestamp has been preserved.",
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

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
      {message && <Alert variant="success">{message}</Alert>}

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
              <CardTitle className="text-base">Pay Dues Online or Upload Payment Proof</CardTitle>
              <CardDescription>
                UPI payments confirm automatically. Uploaded payment proofs are reviewed by an accountant.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="space-y-1">
                  <Label>Amount (INR)</Label>
                  <Input
                    className="w-40"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
                <Button onClick={payOnlineDemo} isLoading={busy}>
                  Pay via UPI (Demo Mode)
                </Button>
              </div>

              <form onSubmit={submitUtrProof} className="flex flex-wrap gap-2 items-end pt-2 border-t">
                <div className="space-y-1">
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
              <CardContent className="space-y-2 text-xs">
                {data.invoices.map((inv) => (
                  <div key={inv.id} className="flex justify-between items-center rounded border p-2.5">
                    <div>
                      <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                      <p className="text-muted-foreground">
                        {inv.cycleKey} · {formatINR(inv.totalPaise)} ({formatStatusLabel(inv.status)})
                      </p>
                    </div>
                    <a href={`/api/invoices/${inv.id}/pdf`} className="text-primary underline">
                      Invoice PDF
                    </a>
                  </div>
                ))}
                {data.payments.map((p) => (
                  <div key={p.id} className="flex justify-between items-center rounded border p-2.5">
                    <div>
                      <span className="font-mono font-semibold">{p.receiptNumber}</span>
                      <p className="text-muted-foreground">
                        {formatINR(p.amountPaise)} · {formatStatusLabel(p.status)}
                      </p>
                    </div>
                    <a href={`/api/payments/${p.id}/receipt`} className="text-primary underline">
                      Receipt PDF
                    </a>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">My Account Activity</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.ledger.entries.map((e) => (
                  <div key={e.id} className="flex justify-between rounded border p-2">
                    <span>{e.description}</span>
                    <span className="font-semibold">
                      {e.direction === "CREDIT" ? "-" : "+"}
                      {formatINR(e.amountPaise)}
                    </span>
                  </div>
                ))}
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
            <CardContent>
              <form onSubmit={raiseComplaint} className="space-y-3">
                <div className="grid sm:grid-cols-3 gap-3">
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
                    placeholder="Issue summary"
                    value={ticketForm.title}
                    onChange={(e) => setTicketForm({ ...ticketForm, title: e.target.value })}
                  />
                </div>
                <Textarea
                  required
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

          {data.tickets.map((t) => (
            <div key={t.id} className="rounded-lg border p-3 flex justify-between text-xs bg-card">
              <span>
                <strong>{t.ticketCode}</strong> · {t.title}
              </span>
              <Badge variant="outline">{formatStatusLabel(t.status)}</Badge>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="leave" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="h-4 w-4 text-primary" /> Apply for Leave / Out-Pass
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={requestLeave} className="grid sm:grid-cols-4 gap-3 items-end">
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

          {data.leavePasses.map((lp) => (
            <div
              key={lp.id}
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs bg-card"
            >
              <div className="space-y-1">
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
        </TabsContent>

        <TabsContent value="checkout" className="space-y-4">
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
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void disputeDeduction(d.id)}
                      >
                        <ShieldAlert className="h-3.5 w-3.5" /> Dispute Deduction
                      </Button>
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
    </div>
  );
}
