"use client";

import * as React from "react";
import {
  Check,
  CreditCard,
  Download,
  FileText,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Webhook,
  XCircle,
} from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatDateIN } from "@/lib/date";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function FinancePage() {
  const { toast } = useToast();
  const [rejectProofId, setRejectProofId] = React.useState<string | null>(null);
  const [properties, setProperties] = React.useState<
    Array<{ id: string; name: string }>
  >([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [report, setReport] = React.useState<Record<string, number> | null>(null);
  const [invoices, setInvoices] = React.useState<
    Array<{
      id: string;
      invoiceNumber: string;
      residentName: string;
      cycleKey: string;
      status: string;
      totalPaise: number;
      paidPaise: number;
      dueDate: string;
    }>
  >([]);
  const [payments, setPayments] = React.useState<
    Array<{
      id: string;
      receiptNumber: string;
      residentName: string;
      method: string;
      category: string;
      status: string;
      amountPaise: number;
      utrReference: string | null;
      gatewayOrderId: string | null;
    }>
  >([]);
  const [residents, setResidents] = React.useState<
    Array<{ id: string; fullName: string }>
  >([]);
  const [selectedResidentId, setSelectedResidentId] = React.useState("");
  const [ledger, setLedger] = React.useState<{
    outstandingBalancePaise: number;
    depositHeldPaise: number;
    entries: Array<{
      id: string;
      accountType: string;
      direction: string;
      amountPaise: number;
      description: string;
      createdAt: string;
    }>;
  } | null>(null);
  const [expenses, setExpenses] = React.useState<
    Array<{
      id: string;
      category: string;
      vendorName: string;
      amountPaise: number;
      expenseDate: string;
      description: string;
    }>
  >([]);
  const [approvals, setApprovals] = React.useState<
    Array<{
      id: string;
      requestType: string;
      amountPaise: number;
      reason: string;
      status: string;
    }>
  >([]);

  const [payForm, setPayForm] = React.useState({
    residentId: "",
    amountRupees: "5000",
    method: "UPI",
    category: "RENT_DUES",
    utrReference: "",
  });
  const [expForm, setExpForm] = React.useState({
    category: "ELECTRICITY",
    vendorName: "",
    amountRupees: "",
    description: "",
  });

  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [paymentOpen, setPaymentOpen] = React.useState(false);
  const [expenseOpen, setExpenseOpen] = React.useState(false);
  const [invoiceSearch, setInvoiceSearch] = React.useState("");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = React.useState("ALL");
  const [paymentSearch, setPaymentSearch] = React.useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = React.useState("ALL");

  const loadAll = React.useCallback(async (pid?: string) => {
    const qs = pid ? `?propertyId=${encodeURIComponent(pid)}` : "";
    const [repRes, invRes, payRes, resRes, expRes, appRes] = await Promise.all([
      fetch(`/api/reports/finance${qs}`),
      fetch(`/api/invoices${qs}`),
      fetch(`/api/payments${qs}`),
      fetch(`/api/residents${qs}`),
      fetch(`/api/expenses${qs}`),
      fetch("/api/approvals"),
    ]);

    if (repRes.ok) setReport((await repRes.json()).report);
    if (invRes.ok) setInvoices((await invRes.json()).invoices ?? []);
    if (payRes.ok) setPayments((await payRes.json()).payments ?? []);
    if (resRes.ok) {
      const rList = (await resRes.json()).residents ?? [];
      setResidents(rList);
      if (rList.length > 0 && !selectedResidentId) {
        setSelectedResidentId(rList[0].id);
        setPayForm((p) => ({ ...p, residentId: rList[0].id }));
      }
    }
    if (expRes.ok) setExpenses((await expRes.json()).expenses ?? []);
    if (appRes.ok) setApprovals((await appRes.json()).approvals ?? []);
  }, [selectedResidentId]);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const propRes = await fetch("/api/properties");
      if (!active) return;
      if (propRes.ok) {
        const list = (await propRes.json()).properties ?? [];
        setProperties(list);
        if (list.length > 0) setPropertyId(list[0].id);
      }
      await loadAll();
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  React.useEffect(() => {
    if (!selectedResidentId) return;
    (async () => {
      const res = await fetch(`/api/residents/${selectedResidentId}/ledger`);
      if (res.ok) setLedger(await res.json());
    })();
  }, [selectedResidentId, payments]);

  async function runBillingCycle() {
    if (!propertyId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Billing run failed");
      setMessage(
        `Billing for ${json.cycleKey}: ${json.createdCount} invoices created, ${json.skippedCount} already existed.`
      );
      await loadAll(propertyId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "OFFLINE_OR_PROOF",
          residentId: payForm.residentId,
          amountPaise: rupeesToPaise(payForm.amountRupees),
          method: payForm.method,
          category: payForm.category,
          utrReference: payForm.utrReference || undefined,
          idempotencyKey: `staff-pay-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Payment failed");
      const msg = `Recorded ${json.payment.receiptNumber}.`;
      setMessage(msg);
      toast({ variant: "success", title: "Payment posted", description: msg });
      setPaymentOpen(false);
      await loadAll(propertyId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function verifyProof(
    id: string,
    decision: "APPROVE" | "REJECT",
    reason?: string
  ) {
    if (decision === "REJECT" && !reason) {
      setRejectProofId(id);
      return;
    }
    const res = await fetch(`/api/payments/${id}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    });
    if (res.ok) {
      toast({
        variant: decision === "APPROVE" ? "success" : "info",
        title: `Payment proof ${decision === "APPROVE" ? "verified & posted" : "rejected"}`,
      });
      await loadAll(propertyId);
    }
  }

  async function simulateWebhook(gatewayOrderId: string) {
    const res = await fetch("/api/payments/sandbox-confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "payment.captured",
        gatewayOrderId,
        gatewayPaymentId: `pay_sim_${Date.now()}`,
      }),
    });
    if (res.ok) {
      setMessage("Payment confirmation recorded and accounts updated.");
      await loadAll(propertyId);
    }
  }

  async function addExpense(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          category: expForm.category,
          vendorName: expForm.vendorName,
          amountPaise: rupeesToPaise(expForm.amountRupees),
          description: expForm.description,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Expense failed");
      setExpForm({ category: "ELECTRICITY", vendorName: "", amountRupees: "", description: "" });
      setMessage("Expense recorded.");
      toast({ variant: "success", title: "Expense logged" });
      setExpenseOpen(false);
      await loadAll(propertyId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function decideApproval(id: string, decision: "APPROVED" | "REJECTED") {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        approvalRequestId: id,
        decision,
        reviewNotes: `${decision} via Finance workbench`,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Approval failed");
      return;
    }
    setMessage(`Approval request ${decision.toLowerCase()}.`);
    await loadAll(propertyId);
  }

  const filteredInvoices = invoices.filter((inv) => {
    const matchesStatus =
      invoiceStatusFilter === "ALL" || inv.status === invoiceStatusFilter;
    const q = invoiceSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.residentName.toLowerCase().includes(q) ||
      inv.cycleKey.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const filteredPayments = payments.filter((p) => {
    const matchesStatus =
      paymentStatusFilter === "ALL" || p.status === paymentStatusFilter;
    const q = paymentSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.receiptNumber.toLowerCase().includes(q) ||
      p.residentName.toLowerCase().includes(q) ||
      (p.utrReference ?? "").toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const pendingProofCount = payments.filter(
    (p) => p.status === "PENDING_VERIFICATION",
  ).length;
  const pendingApprovalCount = approvals.filter((a) => a.status === "PENDING").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Money & Billing"
        title="Finance, Billing & Payments"
        description="Security deposits are kept separate from rent income."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href="/api/reports/finance?format=csv">
                <Download className="h-3.5 w-3.5" /> Spreadsheet
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/reports/finance?format=xlsx">
                <Download className="h-3.5 w-3.5" /> Excel
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/reports/finance?format=pdf">
                <Download className="h-3.5 w-3.5" /> PDF Report
              </a>
            </Button>
            <Button size="sm" onClick={() => setPaymentOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Record Payment
            </Button>
          </div>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {loading && !report && <CardGridSkeleton count={3} />}

      {report && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Rent Billed</p>
                <p className="text-xl font-bold tabular-nums mt-0.5">
                  {formatINR(report.accrualBilledRevenuePaise ?? 0)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Rent Collected</p>
                <p className="text-xl font-bold tabular-nums mt-0.5 text-emerald-700 dark:text-emerald-400">
                  {formatINR(report.cashOperatingCollectedPaise ?? 0)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Outstanding Dues</p>
                <p className="text-xl font-bold tabular-nums mt-0.5 text-destructive">
                  {formatINR(report.outstandingDuesPaise ?? 0)}
                </p>
              </CardContent>
            </Card>
            <Card className="border-primary/40 bg-primary/5">
              <CardContent className="p-4">
                <p className="text-xs font-medium text-primary">
                  Security Deposits Held
                </p>
                <p className="text-xl font-bold tabular-nums mt-0.5 text-primary">
                  {formatINR(report.depositLiabilityPaise ?? 0)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Total Expenses</p>
                <p className="text-xl font-bold tabular-nums mt-0.5">
                  {formatINR(report.totalExpensesPaise ?? 0)}
                </p>
              </CardContent>
            </Card>
          </div>
          {(report.accrualBilledRevenuePaise ?? 0) > 0 && (
            <Card>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between font-medium">
                  <span>Rent Collection Progress (Excludes Deposits)</span>
                  <span className="tabular-nums">
                    {Math.min(
                      100,
                      Math.round(
                        ((report.cashOperatingCollectedPaise ?? 0) /
                          Math.max(1, report.accrualBilledRevenuePaise ?? 1)) *
                          100
                      )
                    )}
                    % Collected
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-500"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((report.cashOperatingCollectedPaise ?? 0) /
                            Math.max(1, report.accrualBilledRevenuePaise ?? 1)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Invoices & Billing</TabsTrigger>
          <TabsTrigger value="payments">
            Payments & Proofs
            {pendingProofCount > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 tabular-nums">
                {pendingProofCount}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="ledger">Resident Account</TabsTrigger>
          <TabsTrigger value="expenses">
            Expenses & Approvals
            {pendingApprovalCount > 0 && (
              <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                {pendingApprovalCount}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="space-y-4">
          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Property for billing"
                    className="w-56 h-9 text-xs"
                    value={propertyId}
                    onChange={(e) => setPropertyId(e.target.value)}
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                    <Input
                      value={invoiceSearch}
                      onChange={(e) => setInvoiceSearch(e.target.value)}
                      placeholder="Search invoice, resident..."
                      aria-label="Search invoices"
                      className="h-9 pl-8 w-48 text-xs"
                    />
                  </div>
                  <Select
                    aria-label="Filter invoice status"
                    value={invoiceStatusFilter}
                    onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                    className="h-9 w-36 text-xs"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="ISSUED">Issued / Due</option>
                    <option value="PARTIALLY_PAID">Partially Paid</option>
                    <option value="PAID">Paid</option>
                  </Select>
                </div>
                <Button size="sm" onClick={runBillingCycle} isLoading={busy}>
                  <Plus className="h-3.5 w-3.5" /> Generate Monthly Invoices
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {filteredInvoices.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title={invoices.length === 0 ? "No invoices generated yet" : "No matching invoices"}
                  description={
                    invoices.length === 0
                      ? "Generate monthly rent and utility invoices for all occupied beds."
                      : "Clear your search or status filter to see all invoices."
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice #</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Cycle</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Paid</TableHead>
                      <TableHead>PDF</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredInvoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-mono text-xs">{inv.invoiceNumber}</TableCell>
                        <TableCell className="font-medium">{inv.residentName}</TableCell>
                        <TableCell>{inv.cycleKey}</TableCell>
                        <TableCell>
                          <Badge variant={inv.status === "PAID" ? "vacant" : "reserved"}>
                            {formatStatusLabel(inv.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums">{formatINR(inv.totalPaise)}</TableCell>
                        <TableCell className="tabular-nums">{formatINR(inv.paidPaise)}</TableCell>
                        <TableCell>
                          <a
                            href={`/api/invoices/${inv.id}/pdf`}
                            className="text-xs text-primary underline"
                          >
                            PDF
                          </a>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                    <Input
                      value={paymentSearch}
                      onChange={(e) => setPaymentSearch(e.target.value)}
                      placeholder="Receipt, resident, reference..."
                      aria-label="Search payments"
                      className="h-9 pl-8 w-52 text-xs"
                    />
                  </div>
                  <Select
                    aria-label="Filter payment status"
                    value={paymentStatusFilter}
                    onChange={(e) => setPaymentStatusFilter(e.target.value)}
                    className="h-9 w-44 text-xs"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING_VERIFICATION">Pending Proof Review</option>
                    <option value="PENDING">Online Payment Pending</option>
                    <option value="SUCCEEDED">Completed</option>
                    <option value="REJECTED">Rejected</option>
                  </Select>
                </div>
                <Button size="sm" onClick={() => setPaymentOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Record Cash / UPI Payment
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {filteredPayments.length === 0 ? (
                <EmptyState
                  icon={CreditCard}
                  title={payments.length === 0 ? "No payment entries yet" : "No matching payments"}
                  description={
                    payments.length === 0
                      ? "Record an offline Cash/UPI receipt or approve resident proof uploads here."
                      : "Adjust your payment filter or search query."
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Receipt</TableHead>
                      <TableHead>Resident</TableHead>
                      <TableHead>Category / Method</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Actions / Receipt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPayments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.receiptNumber}</TableCell>
                        <TableCell className="font-medium">{p.residentName}</TableCell>
                        <TableCell className="text-xs">
                          {p.category} · {p.method} {p.utrReference ? `(${p.utrReference})` : ""}
                        </TableCell>
                        <TableCell className="font-semibold tabular-nums">
                          {formatINR(p.amountPaise)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              p.status === "SUCCEEDED"
                                ? "vacant"
                                : p.status === "PENDING_VERIFICATION" || p.status === "PENDING"
                                  ? "reserved"
                                  : "maintenance"
                            }
                          >
                            {formatStatusLabel(p.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="flex flex-wrap gap-1.5">
                          {p.status === "PENDING_VERIFICATION" && (
                            <>
                              <Button size="sm" onClick={() => void verifyProof(p.id, "APPROVE")}>
                                <Check className="h-3.5 w-3.5" /> Verify
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void verifyProof(p.id, "REJECT")}
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </Button>
                            </>
                          )}
                          {p.status === "PENDING" && p.gatewayOrderId && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void simulateWebhook(p.gatewayOrderId!)}
                            >
                              <Webhook className="h-3.5 w-3.5" /> Confirm Payment
                            </Button>
                          )}
                          <a
                            href={`/api/payments/${p.id}/receipt`}
                            className="text-xs text-primary underline self-center"
                          >
                            Receipt PDF
                          </a>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              aria-label="Select resident account"
              className="w-72"
              value={selectedResidentId}
              onChange={(e) => setSelectedResidentId(e.target.value)}
            >
              {residents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </Select>
            {ledger && (
              <div className="flex gap-4 text-sm font-semibold">
                <span>
                  Dues Balance:{" "}
                  <span className="text-destructive">
                    {formatINR(ledger.outstandingBalancePaise)}
                  </span>
                </span>
                <span>
                  Security Deposit Held:{" "}
                  <span className="text-primary">{formatINR(ledger.depositHeldPaise)}</span>
                </span>
              </div>
            )}
          </div>
          {ledger && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Dir</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="text-xs">{formatDateIN(e.createdAt)}</TableCell>
                    <TableCell className="text-xs font-mono">{e.accountType}</TableCell>
                    <TableCell>
                      <Badge variant={e.direction === "CREDIT" ? "vacant" : "occupied"}>
                        {e.direction}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold">{formatINR(e.amountPaise)}</TableCell>
                    <TableCell className="text-xs">{e.description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="expenses" className="space-y-5">
          {approvals.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" /> Approval Requests ({approvals.length})
                </CardTitle>
                <CardDescription>
                  Requester cannot self-approve high-value refunds or discounts.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {approvals.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold">
                        {a.requestType} · {formatINR(a.amountPaise)}
                      </span>
                      <p className="text-muted-foreground">{a.reason}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={a.status === "APPROVED" ? "vacant" : "reserved"}>
                        {formatStatusLabel(a.status)}
                      </Badge>
                      {a.status === "PENDING" && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => void decideApproval(a.id, "APPROVED")}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void decideApproval(a.id, "REJECTED")}
                          >
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">
                    Property Operating Expenses ({expenses.length})
                  </CardTitle>
                  <CardDescription>
                    Utility, maintenance, staff, and vendor bills posted against property profit and loss.
                  </CardDescription>
                </div>
                <Button size="sm" onClick={() => setExpenseOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Log Expense
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {expenses.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="No operating expenses logged"
                  description="Record vendor utility, housekeeping, or maintenance bills to track your property's net income."
                  action={
                    <Button size="sm" onClick={() => setExpenseOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> Log First Expense
                    </Button>
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenses.map((ex) => (
                      <TableRow key={ex.id}>
                        <TableCell className="text-xs">{formatDateIN(ex.expenseDate)}</TableCell>
                        <TableCell>{ex.category}</TableCell>
                        <TableCell className="font-medium">{ex.vendorName}</TableCell>
                        <TableCell className="text-xs">{ex.description}</TableCell>
                        <TableCell className="font-semibold tabular-nums">
                          {formatINR(ex.amountPaise)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" /> Record Cash / UPI / Deposit Payment
            </DialogTitle>
            <DialogDescription>
              Rent receipts are applied to outstanding invoices; security deposits are recorded separately.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={recordPayment} className="grid sm:grid-cols-2 gap-3.5 pt-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pay-res">Resident</Label>
              <Select
                id="pay-res"
                required
                value={payForm.residentId}
                onChange={(e) => setPayForm({ ...payForm, residentId: e.target.value })}
              >
                {residents.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fullName}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-amt">Amount (INR)</Label>
              <Input
                id="pay-amt"
                required
                value={payForm.amountRupees}
                onChange={(e) => setPayForm({ ...payForm, amountRupees: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-method">Method</Label>
              <Select
                id="pay-method"
                value={payForm.method}
                onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
              >
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pay-cat">Payment Type</Label>
              <Select
                id="pay-cat"
                value={payForm.category}
                onChange={(e) => setPayForm({ ...payForm, category: e.target.value })}
              >
                <option value="RENT_DUES">Rent & Dues</option>
                <option value="SECURITY_DEPOSIT">Security Deposit</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pay-utr">Payment Reference (Optional)</Label>
              <Input
                id="pay-utr"
                value={payForm.utrReference}
                onChange={(e) => setPayForm({ ...payForm, utrReference: e.target.value })}
                placeholder="UPI ref or cash voucher number"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPaymentOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Post Payment
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={expenseOpen} onOpenChange={setExpenseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-primary" /> Log Property Expense
            </DialogTitle>
            <DialogDescription>
              High-value expenses above the property limit are sent for a second approval.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={addExpense} className="grid sm:grid-cols-2 gap-3.5 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="exp-cat">Category</Label>
              <Select
                id="exp-cat"
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              >
                <option value="ELECTRICITY">Electricity</option>
                <option value="WATER">Water</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="STAFF">Staff</option>
                <option value="HOUSEKEEPING">Housekeeping</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-amt">Amount (INR)</Label>
              <Input
                id="exp-amt"
                required
                value={expForm.amountRupees}
                onChange={(e) => setExpForm({ ...expForm, amountRupees: e.target.value })}
                placeholder="2500"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="exp-vendor">Vendor Name</Label>
              <Input
                id="exp-vendor"
                required
                value={expForm.vendorName}
                onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })}
                placeholder="BESCOM Utility"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="exp-desc">Description</Label>
              <Input
                id="exp-desc"
                required
                value={expForm.description}
                onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                placeholder="Monthly DG fuel / Common area electricity"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setExpenseOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Add Expense
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={Boolean(rejectProofId)}
        onOpenChange={(open) => {
          if (!open) setRejectProofId(null);
        }}
        title="Reject Payment Proof"
        description="State why this UTR/transfer proof was declined so the resident can submit valid details."
        confirmLabel="Reject Proof"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (rejectProofId) await verifyProof(rejectProofId, "REJECT", reason);
        }}
      />
    </div>
  );
}
