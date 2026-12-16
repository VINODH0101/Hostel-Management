"use client";

import * as React from "react";
import {
  Check,
  CreditCard,
  Download,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  WhatsAppBulkDesk,
  type BulkWhatsAppItem,
} from "@/components/whatsapp-bulk-desk";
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
import {
  PaginationControls,
  usePagination,
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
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
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function FinancePage() {
  const { toast } = useToast();
  const [rejectProofId, setRejectProofId] = React.useState<string | null>(null);
  const [reversePaymentId, setReversePaymentId] = React.useState<string | null>(null);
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
      propertyId?: string;
      targetEntityId?: string;
      requestType: string;
      amountPaise: number;
      reason: string;
      status: string;
      requestedByUserId?: string;
      requestedByName?: string | null;
      consumedAt?: string | null;
    }>
  >([]);
  const [approvalMeta, setApprovalMeta] = React.useState<{
    currentUserId: string | null;
    canApproveCurrentRole: boolean;
  }>({ currentUserId: null, canApproveCurrentRole: true });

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
  const [invoicesFeedback, setInvoicesFeedback] = React.useState<FeedbackState>(null);
  const [paymentsFeedback, setPaymentsFeedback] = React.useState<FeedbackState>(null);
  const [approvalsFeedback, setApprovalsFeedback] = React.useState<FeedbackState>(null);
  const [expensesFeedback, setExpensesFeedback] = React.useState<FeedbackState>(null);
  const [paymentModalError, setPaymentModalError] = React.useState<string | null>(null);
  const [expenseModalError, setExpenseModalError] = React.useState<string | null>(null);
  const [reminderModalError, setReminderModalError] = React.useState<string | null>(null);
  const [bulkWaItems, setBulkWaItems] = React.useState<BulkWhatsAppItem[]>([]);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = React.useState<string[]>([]);
  const [reminderOpen, setReminderOpen] = React.useState(false);
  const [reminderForm, setReminderForm] = React.useState({
    scope: "ALL_UNPAID" as "ALL_UNPAID" | "OVERDUE_ONLY",
    allProperties: false,
    includeEmail: true,
    useSelectedOnly: false,
  });
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [busyActionId, setBusyActionId] = React.useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = React.useState(false);
  const [expenseOpen, setExpenseOpen] = React.useState(false);
  const [invoiceSearch, setInvoiceSearch] = React.useState("");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = React.useState("ALL");
  const [paymentSearch, setPaymentSearch] = React.useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = React.useState("ALL");
  const [invoicesMeta, setInvoicesMeta] = React.useState<ServerPaginationMeta | null>(null);
  const [paymentsMeta, setPaymentsMeta] = React.useState<ServerPaginationMeta | null>(null);
  const [expensesMeta, setExpensesMeta] = React.useState<ServerPaginationMeta | null>(null);

  const buildFinanceQs = React.useCallback(
    (pid?: string, page?: number, includeLimit = true) => {
      const sp = new URLSearchParams();
      if (pid) sp.set("propertyId", pid);
      if (includeLimit) sp.set("limit", "100");
      if (page && page > 1) sp.set("page", String(page));
      const str = sp.toString();
      return str ? `?${str}` : "";
    },
    []
  );

  const loadServerBatch = React.useCallback(
    async (kind: "invoices" | "payments" | "expenses", nextPage: number) => {
      try {
        const qs = buildFinanceQs(propertyId || undefined, nextPage, true);
        if (kind === "invoices") {
          const res = await fetch(`/api/invoices${qs}`);
          const json = res.ok
            ? await readJsonSafe<{ invoices?: typeof invoices; pagination?: ServerPaginationMeta }>(res)
            : null;
          if (json) {
            setInvoices(json.invoices ?? []);
            setInvoicesMeta(json.pagination ?? null);
          }
        } else if (kind === "payments") {
          const res = await fetch(`/api/payments${qs}`);
          const json = res.ok
            ? await readJsonSafe<{ payments?: typeof payments; pagination?: ServerPaginationMeta }>(res)
            : null;
          if (json) {
            setPayments(json.payments ?? []);
            setPaymentsMeta(json.pagination ?? null);
          }
        } else {
          const res = await fetch(`/api/expenses${qs}`);
          const json = res.ok
            ? await readJsonSafe<{ expenses?: typeof expenses; pagination?: ServerPaginationMeta }>(res)
            : null;
          if (json) {
            setExpenses(json.expenses ?? []);
            setExpensesMeta(json.pagination ?? null);
          }
        }
      } catch (err) {
        setError(toErrorMessage(err, `Unable to load next ${kind} batch`));
      }
    },
    [buildFinanceQs, propertyId]
  );

  const loadAll = React.useCallback(async (pid?: string) => {
    try {
      const repQs = pid ? `?propertyId=${encodeURIComponent(pid)}` : "";
      const listQs = buildFinanceQs(pid, 1, true);
      const [repRes, invRes, payRes, resRes, expRes, appRes] = await Promise.all([
        fetch(`/api/reports/finance${repQs}`),
        fetch(`/api/invoices${listQs}`),
        fetch(`/api/payments${listQs}`),
        fetch(`/api/residents${listQs}`),
        fetch(`/api/expenses${listQs}`),
        fetch("/api/approvals?limit=100"),
      ]);

      const [repJson, invJson, payJson, resJson, expJson, appJson] = await Promise.all([
        repRes.ok ? readJsonSafe<{ report?: Record<string, number> }>(repRes) : null,
        invRes.ok
          ? readJsonSafe<{ invoices?: typeof invoices; pagination?: ServerPaginationMeta }>(invRes)
          : null,
        payRes.ok
          ? readJsonSafe<{ payments?: typeof payments; pagination?: ServerPaginationMeta }>(payRes)
          : null,
        resRes.ok ? readJsonSafe<{ residents?: typeof residents }>(resRes) : null,
        expRes.ok
          ? readJsonSafe<{ expenses?: typeof expenses; pagination?: ServerPaginationMeta }>(expRes)
          : null,
        appRes.ok
          ? readJsonSafe<{
              approvals?: typeof approvals;
              currentUserId?: string;
              canApproveCurrentRole?: boolean;
            }>(appRes)
          : null,
      ]);

      if (repJson?.report) setReport(repJson.report);
      if (invJson) {
        setInvoices(invJson.invoices ?? []);
        setInvoicesMeta(invJson.pagination ?? null);
      }
      if (payJson) {
        setPayments(payJson.payments ?? []);
        setPaymentsMeta(payJson.pagination ?? null);
      }
      if (resJson) {
        const rList = resJson.residents ?? [];
        setResidents(rList);
        if (rList.length > 0 && !selectedResidentId) {
          setSelectedResidentId(rList[0]!.id);
          setPayForm((p) => ({ ...p, residentId: rList[0]!.id }));
        }
      }
      if (expJson) {
        setExpenses(expJson.expenses ?? []);
        setExpensesMeta(expJson.pagination ?? null);
      }
      if (appJson) {
        setApprovals(appJson.approvals ?? []);
        setApprovalMeta({
          currentUserId: appJson.currentUserId ?? null,
          canApproveCurrentRole: appJson.canApproveCurrentRole ?? true,
        });
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to refresh financial records"));
    }
  }, [selectedResidentId, buildFinanceQs]);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/properties"),
      fetch("/api/reports/finance"),
      fetch("/api/invoices?limit=100"),
      fetch("/api/payments?limit=100"),
      fetch("/api/residents?limit=100"),
      fetch("/api/expenses?limit=100"),
      fetch("/api/approvals?limit=100"),
    ])
      .then(async ([propRes, repRes, invRes, payRes, resRes, expRes, appRes]) => {
        if (!active) return;
        const [propJson, repJson, invJson, payJson, resJson, expJson, appJson] =
          await Promise.all([
            propRes.ok ? readJsonSafe<{ properties?: typeof properties }>(propRes) : null,
            repRes.ok ? readJsonSafe<{ report?: Record<string, number> }>(repRes) : null,
            invRes.ok
              ? readJsonSafe<{ invoices?: typeof invoices; pagination?: ServerPaginationMeta }>(invRes)
              : null,
            payRes.ok
              ? readJsonSafe<{ payments?: typeof payments; pagination?: ServerPaginationMeta }>(payRes)
              : null,
            resRes.ok ? readJsonSafe<{ residents?: typeof residents }>(resRes) : null,
            expRes.ok
              ? readJsonSafe<{ expenses?: typeof expenses; pagination?: ServerPaginationMeta }>(expRes)
              : null,
            appRes.ok
              ? readJsonSafe<{
                  approvals?: typeof approvals;
                  currentUserId?: string;
                  canApproveCurrentRole?: boolean;
                }>(appRes)
              : null,
          ]);
        if (!active) return;
        if (propJson) {
          const list = propJson.properties ?? [];
          setProperties(list);
          if (list.length > 0) setPropertyId(list[0]!.id);
        }
        if (repJson?.report) setReport(repJson.report);
        if (invJson) {
          setInvoices(invJson.invoices ?? []);
          setInvoicesMeta(invJson.pagination ?? null);
        }
        if (payJson) {
          setPayments(payJson.payments ?? []);
          setPaymentsMeta(payJson.pagination ?? null);
        }
        if (resJson) {
          const rList = resJson.residents ?? [];
          setResidents(rList);
          if (rList.length > 0) {
            setSelectedResidentId((prev) => prev || rList[0]!.id);
            setPayForm((p) => (p.residentId ? p : { ...p, residentId: rList[0]!.id }));
          }
        }
        if (expJson) {
          setExpenses(expJson.expenses ?? []);
          setExpensesMeta(expJson.pagination ?? null);
        }
        if (appJson) {
          setApprovals(appJson.approvals ?? []);
          setApprovalMeta({
            currentUserId: appJson.currentUserId ?? null,
            canApproveCurrentRole: appJson.canApproveCurrentRole ?? true,
          });
        }
      })
      .catch(() => {
        if (active) setError("Unable to load financial workspace right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (!selectedResidentId) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/residents/${selectedResidentId}/ledger`);
        if (res.ok && active) {
          const json = await readJsonSafe<NonNullable<typeof ledger>>(res);
          if (json) setLedger(json);
        }
      } catch {
        // Skip silent background ledger error
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedResidentId, payments]);

  async function runBillingCycle() {
    if (!propertyId) return;
    setBusy(true);
    setInvoicesFeedback(null);
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId }),
      });
      const json = await readJsonSafe<{
        cycleKey?: string;
        createdCount?: number;
        skippedCount?: number;
        emailSentCount?: number;
        whatsappSummary?: {
          whatsappSentCount?: number;
          whatsappReadyLinks?: Array<{
            residentId?: string;
            invoiceId?: string;
            residentName: string;
            phone: string;
            email?: string | null;
            invoiceNumber: string;
            amountFormatted?: string;
            dueDateFormatted?: string;
            messageText?: string;
            manualWaUrl: string;
            deliveredVia: string;
            reason?: string;
          }>;
        };
      }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Billing run failed");
        setInvoicesFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Billing run failed", description: msg });
        return;
      }
      const waSent = json?.whatsappSummary?.whatsappSentCount ?? 0;
      const waReady = json?.whatsappSummary?.whatsappReadyLinks ?? [];
      if (waReady.length > 0) {
        setBulkWaItems(
          waReady.map((w, idx) => ({
            key: w.invoiceId ?? `${w.phone}-${idx}`,
            residentName: w.residentName,
            phone: w.phone,
            email: w.email,
            subtitle: w.invoiceNumber,
            amountFormatted: w.amountFormatted,
            dueDateFormatted: w.dueDateFormatted,
            messageText: w.messageText,
            manualWaUrl: w.manualWaUrl,
            deliveredVia: w.deliveredVia,
            reason: w.reason,
          }))
        );
      }
      const waNote =
        waSent > 0
          ? ` Rent payment links sent on WhatsApp to ${waSent} resident(s).`
          : waReady.length > 0
            ? ` ${waReady.length} WhatsApp rent link(s) queued below.`
            : "";
      const emailNote =
        (json?.emailSentCount ?? 0) > 0
          ? ` Sent ${json?.emailSentCount} invoice email(s).`
          : "";
      const okMsg = `Billing for ${json?.cycleKey ?? "cycle"}: ${json?.createdCount ?? 0} invoices created, ${json?.skippedCount ?? 0} already existed.${waNote}${emailNote}`;
      setInvoicesFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Billing cycle updated", description: okMsg });
      await loadAll(propertyId);
    } catch (e) {
      const msg = toErrorMessage(e, "Billing run failed");
      setInvoicesFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Billing run failed", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function dispatchBulkReminders(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setReminderModalError(null);
    setInvoicesFeedback(null);
    try {
      const res = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DISPATCH_BULK_RENT_REMINDERS",
          propertyId: reminderForm.allProperties ? null : propertyId || null,
          scope: reminderForm.scope,
          invoiceIds:
            reminderForm.useSelectedOnly && selectedInvoiceIds.length > 0
              ? selectedInvoiceIds
              : undefined,
          includeEmail: reminderForm.includeEmail,
        }),
      });
      const json = await readJsonSafe<{
        sentCount?: number;
        totalMatched?: number;
        deduplicatedCount?: number;
        whatsappSentCount?: number;
        emailSentCount?: number;
        whatsappReadyLinks?: Array<{
          residentId?: string;
          invoiceId?: string;
          residentName: string;
          phone: string;
          email?: string | null;
          invoiceNumber?: string;
          amountFormatted?: string;
          dueDateFormatted?: string;
          isOverdue?: boolean;
          messageText?: string;
          manualWaUrl: string;
          deliveredVia?: string;
          reason?: string;
        }>;
      }>(res);
      if (!res.ok) {
        setReminderModalError(
          formatApiErrorMessage(json, "Could not dispatch bulk rent reminders")
        );
        return;
      }

      const links = json?.whatsappReadyLinks ?? [];
      setBulkWaItems(
        links.map((w, idx) => ({
          key: w.invoiceId ?? `${w.phone}-${idx}`,
          residentName: w.residentName,
          phone: w.phone,
          email: w.email,
          subtitle: w.invoiceNumber,
          amountFormatted: w.amountFormatted,
          dueDateFormatted: w.dueDateFormatted,
          isOverdue: w.isOverdue,
          messageText: w.messageText,
          manualWaUrl: w.manualWaUrl,
          deliveredVia: w.deliveredVia,
          reason: w.reason,
        }))
      );

      const waSent = json?.whatsappSentCount ?? 0;
      const emailSent = json?.emailSentCount ?? 0;
      const matched = json?.totalMatched ?? 0;
      const msg =
        matched === 0
          ? "No unpaid invoices matched the selected reminder filter."
          : waSent > 0
            ? `Sent ${waSent} WhatsApp rent reminder(s)${emailSent > 0 ? ` and ${emailSent} email(s)` : ""} out of ${matched} unpaid invoice(s).`
            : links.length > 0
              ? `Prepared ${links.length} WhatsApp reminder(s) in the Bulk Queue below${emailSent > 0 ? ` and sent ${emailSent} email(s)` : ""}.`
              : "All matching rent reminders for today have already been processed.";

      setInvoicesFeedback({
        type: matched === 0 ? "info" : "success",
        text: msg,
      });
      toast({ variant: "success", title: "Bulk rent reminders ready", description: msg });
      setReminderOpen(false);
    } catch (err) {
      setReminderModalError(
        toErrorMessage(err, "Could not dispatch bulk rent reminders")
      );
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setPaymentModalError(null);
    setPaymentsFeedback(null);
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
      const json = await readJsonSafe<{
        payment?: { receiptNumber?: string };
        whatsappReceipt?: {
          deliveredVia?: string;
          manualWaUrl?: string | null;
          phone?: string | null;
          receiptNumber?: string | null;
          residentName?: string | null;
        } | null;
      }>(res);
      if (!res.ok) {
        setPaymentModalError(formatApiErrorMessage(json, "Payment failed"));
        return;
      }
      const waReceipt = json?.whatsappReceipt;
      if (waReceipt?.manualWaUrl && waReceipt.phone) {
        setBulkWaItems([
          {
            key: `receipt-${waReceipt.receiptNumber ?? Date.now()}`,
            residentName: waReceipt.residentName ?? "Resident",
            phone: waReceipt.phone,
            subtitle: `Receipt ${waReceipt.receiptNumber ?? ""}`.trim(),
            manualWaUrl: waReceipt.manualWaUrl,
            deliveredVia: waReceipt.deliveredVia,
          },
        ]);
      }
      const waStatusText =
        waReceipt?.deliveredVia === "WHATSAPP"
          ? " Receipt sent automatically via WhatsApp."
          : waReceipt?.manualWaUrl
            ? " Send receipt on WhatsApp below."
            : "";
      const msg = `Recorded ${json?.payment?.receiptNumber ?? "payment"}.${waStatusText}`;
      setPaymentsFeedback({ type: "success", text: msg });
      toast({ variant: "success", title: "Payment posted", description: msg });
      setPaymentOpen(false);
      await loadAll(propertyId);
    } catch (e) {
      setPaymentModalError(toErrorMessage(e, "Payment failed"));
    } finally {
      setBusy(false);
    }
  }

  async function reversePayment(paymentId: string, reason: string) {
    setPaymentsFeedback(null);
    setBusyActionId(paymentId);
    try {
      const res = await fetch(`/api/payments/${paymentId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await readJsonSafe<{ payment?: { receiptNumber?: string } }>(res);
      if (!res.ok) {
        throw new Error(formatApiErrorMessage(json, "Payment reversal failed"));
      }
      const msg = `Reversed payment ${json?.payment?.receiptNumber ?? ""}`.trim();
      setPaymentsFeedback({ type: "info", text: msg });
      toast({ variant: "info", title: "Payment reversed", description: msg });
      await loadAll(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Payment reversal failed");
      setPaymentsFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setBusyActionId(null);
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
    setBusyActionId(id);
    setPaymentsFeedback(null);
    try {
      const res = await fetch(`/api/payments/${id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason }),
      });
      const json = await readJsonSafe<{
        whatsappReceipt?: {
          deliveredVia?: string;
          manualWaUrl?: string | null;
          phone?: string | null;
          receiptNumber?: string | null;
          residentName?: string | null;
        } | null;
      }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not update payment proof");
        if (decision === "REJECT") {
          throw new Error(msg);
        }
        setPaymentsFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Verification failed", description: msg });
        return;
      }
      const waReceipt = json?.whatsappReceipt;
      if (decision === "APPROVE" && waReceipt?.manualWaUrl && waReceipt.phone) {
        setBulkWaItems([
          {
            key: `verify-receipt-${waReceipt.receiptNumber ?? id}`,
            residentName: waReceipt.residentName ?? "Resident",
            phone: waReceipt.phone,
            subtitle: `Receipt ${waReceipt.receiptNumber ?? ""}`.trim(),
            manualWaUrl: waReceipt.manualWaUrl,
            deliveredVia: waReceipt.deliveredVia,
          },
        ]);
      }
      const okTitle = `Payment proof ${decision === "APPROVE" ? "verified & posted" : "rejected"}`;
      const okDesc =
        decision === "APPROVE" && waReceipt?.deliveredVia === "WHATSAPP"
          ? "Receipt automatically sent via WhatsApp."
          : undefined;
      setPaymentsFeedback({
        type: decision === "APPROVE" ? "success" : "info",
        text: okDesc ? `${okTitle}. ${okDesc}` : `${okTitle}.`,
      });
      toast({
        variant: decision === "APPROVE" ? "success" : "info",
        title: okTitle,
        description: okDesc,
      });
      await loadAll(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not update payment proof");
      if (decision === "REJECT") {
        throw err instanceof Error ? err : new Error(msg);
      }
      setPaymentsFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Verification failed", description: msg });
    } finally {
      setBusyActionId(null);
    }
  }

  async function simulateWebhook(gatewayOrderId: string) {
    setBusyActionId(gatewayOrderId);
    setPaymentsFeedback(null);
    try {
      const res = await fetch("/api/payments/sandbox-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "payment.captured",
          gatewayOrderId,
          gatewayPaymentId: `pay_sim_${Date.now()}`,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Payment confirmation failed");
        setPaymentsFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Confirmation failed", description: msg });
        return;
      }
      const okMsg = "Payment confirmation recorded and accounts updated.";
      setPaymentsFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Payment confirmed", description: okMsg });
      await loadAll(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Payment confirmation failed");
      setPaymentsFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Confirmation failed", description: msg });
    } finally {
      setBusyActionId(null);
    }
  }

  async function addExpense(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setExpenseModalError(null);
    setExpensesFeedback(null);
    try {
      const amountPaise = rupeesToPaise(expForm.amountRupees);
      const matchingApproval = approvals.find(
        (a) =>
          a.requestType === "EXPENSE" &&
          (a.propertyId === propertyId || a.targetEntityId === propertyId) &&
          a.amountPaise === amountPaise &&
          a.status === "APPROVED" &&
          !a.consumedAt
      );
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          category: expForm.category,
          vendorName: expForm.vendorName,
          amountPaise,
          description: expForm.description,
          ...(matchingApproval ? { approvalRequestId: matchingApproval.id } : {}),
        }),
      });
      const json = await readJsonSafe<{ pendingApproval?: boolean }>(res);
      if (!res.ok) {
        setExpenseModalError(formatApiErrorMessage(json, "Expense failed"));
        return;
      }
      setExpForm({ category: "ELECTRICITY", vendorName: "", amountRupees: "", description: "" });
      if (json?.pendingApproval) {
        const msg = `Expense of ${formatINR(amountPaise)} exceeds the property approval limit and has been queued under Approval Requests for a second approver.`;
        setExpensesFeedback({ type: "info", text: msg });
        toast({
          variant: "info",
          title: "Second approval required",
          description: msg,
        });
      } else {
        setExpensesFeedback({ type: "success", text: "Expense recorded." });
        toast({ variant: "success", title: "Expense logged" });
      }
      setExpenseOpen(false);
      await loadAll(propertyId);
    } catch (e) {
      setExpenseModalError(toErrorMessage(e, "Expense failed"));
    } finally {
      setBusy(false);
    }
  }

  async function decideApproval(id: string, decision: "APPROVED" | "REJECTED") {
    setBusyActionId(id);
    setApprovalsFeedback(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvalRequestId: id,
          decision,
          reviewNotes: `${decision} via Finance workbench`,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Approval failed");
        setApprovalsFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Approval blocked", description: msg });
        return;
      }
      const okMsg = `Approval request ${decision.toLowerCase()}.`;
      setApprovalsFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: okMsg });
      await loadAll(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Approval failed");
      setApprovalsFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Approval failed", description: msg });
    } finally {
      setBusyActionId(null);
    }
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

  const invoicesPager = usePagination(filteredInvoices, 10);
  const paymentsPager = usePagination(filteredPayments, 10);
  const ledgerPager = usePagination(ledger?.entries ?? [], 10);
  const approvalsPager = usePagination(approvals, 6);
  const expensesPager = usePagination(expenses, 10);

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

      <WhatsAppBulkDesk
        title="Bulk Rent Reminders & Payment Links"
        items={bulkWaItems}
        onDismiss={() => setBulkWaItems([])}
      />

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
                <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                  <Select
                    aria-label="Property for billing"
                    className="h-9 w-full sm:w-60 text-xs"
                    value={propertyId}
                    onChange={(e) => setPropertyId(e.target.value)}
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={invoiceSearch}
                      onChange={(e) => setInvoiceSearch(e.target.value)}
                      placeholder="Search invoice, resident..."
                      aria-label="Search invoices"
                      className="h-9 pl-9 text-xs"
                    />
                  </div>
                  <Select
                    aria-label="Filter invoice status"
                    value={invoiceStatusFilter}
                    onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                    className="h-9 w-full sm:w-44 text-xs"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="ISSUED">Issued / Due</option>
                    <option value="PARTIAL">Partially Paid</option>
                    <option value="PAID">Paid</option>
                  </Select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReminderModalError(null);
                      setReminderForm((prev) => ({
                        ...prev,
                        useSelectedOnly: selectedInvoiceIds.length > 0,
                      }));
                      setReminderOpen(true);
                    }}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {selectedInvoiceIds.length > 0
                      ? `Bulk Remind Selected (${selectedInvoiceIds.length})`
                      : "Bulk Rent Reminders"}
                  </Button>
                  <Button size="sm" onClick={runBillingCycle} isLoading={busy}>
                    <Plus className="h-3.5 w-3.5" /> Generate Monthly Invoices
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <ActionFeedback
                feedback={invoicesFeedback}
                onDismiss={() => setInvoicesFeedback(null)}
                className="mb-3"
              />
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
                <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8">
                        <input
                          type="checkbox"
                          aria-label="Select all unpaid invoices"
                          checked={
                            filteredInvoices.some((inv) => inv.status !== "PAID" && inv.totalPaise > inv.paidPaise) &&
                            filteredInvoices
                              .filter((inv) => inv.status !== "PAID" && inv.totalPaise > inv.paidPaise)
                              .every((inv) => selectedInvoiceIds.includes(inv.id))
                          }
                          onChange={(e) => {
                            const unpaidIds = filteredInvoices
                              .filter((inv) => inv.status !== "PAID" && inv.totalPaise > inv.paidPaise)
                              .map((inv) => inv.id);
                            setSelectedInvoiceIds(e.target.checked ? unpaidIds : []);
                          }}
                          className="h-3.5 w-3.5 rounded border-input accent-primary"
                        />
                      </TableHead>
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
                    {invoicesPager.pagedItems.map((inv) => {
                      const isUnpaid = inv.status !== "PAID" && inv.totalPaise > inv.paidPaise;
                      const isChecked = selectedInvoiceIds.includes(inv.id);
                      return (
                      <TableRow key={inv.id}>
                        <TableCell>
                          {isUnpaid ? (
                            <input
                              type="checkbox"
                              aria-label={`Select invoice ${inv.invoiceNumber}`}
                              checked={isChecked}
                              onChange={(e) =>
                                setSelectedInvoiceIds((prev) =>
                                  e.target.checked
                                    ? [...prev, inv.id]
                                    : prev.filter((id) => id !== inv.id)
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-input accent-primary"
                            />
                          ) : null}
                        </TableCell>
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
                          <div className="flex items-center gap-2.5">
                            <a
                              href={`/api/invoices/${inv.id}/pdf?view=1`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-primary underline"
                            >
                              View
                            </a>
                            <a
                              href={`/api/invoices/${inv.id}/pdf`}
                              className="text-xs text-primary underline"
                            >
                              Download
                            </a>
                          </div>
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <PaginationControls
                  page={invoicesPager.page}
                  totalPages={invoicesPager.totalPages}
                  totalItems={invoicesPager.totalItems}
                  pageSize={invoicesPager.pageSize}
                  onPageChange={invoicesPager.setPage}
                  onPageSizeChange={invoicesPager.setPageSize}
                  itemLabel="invoices"
                  serverPagination={invoicesMeta}
                  onServerPageChange={(nextBatch) => void loadServerBatch("invoices", nextBatch)}
                />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={paymentSearch}
                      onChange={(e) => setPaymentSearch(e.target.value)}
                      placeholder="Receipt, resident, reference..."
                      aria-label="Search payments"
                      className="h-9 pl-9 text-xs"
                    />
                  </div>
                  <Select
                    aria-label="Filter payment status"
                    value={paymentStatusFilter}
                    onChange={(e) => setPaymentStatusFilter(e.target.value)}
                    className="h-9 w-full sm:w-52 text-xs"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING_VERIFICATION">Pending Proof Review</option>
                    <option value="PENDING">Online Payment Pending</option>
                    <option value="SUCCEEDED">Completed</option>
                    <option value="REVERSED">Reversed</option>
                    <option value="REJECTED">Rejected</option>
                  </Select>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setPaymentModalError(null);
                    setPaymentOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Record Cash / UPI Payment
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <ActionFeedback
                feedback={paymentsFeedback}
                onDismiss={() => setPaymentsFeedback(null)}
                className="mb-3"
              />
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
                <>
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
                    {paymentsPager.pagedItems.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.receiptNumber}</TableCell>
                        <TableCell className="font-medium">{p.residentName}</TableCell>
                        <TableCell className="text-xs">
                          {formatStatusLabel(p.category)} · {formatStatusLabel(p.method)}{" "}
                          {p.utrReference ? `(${p.utrReference})` : ""}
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
                              <Button
                                size="sm"
                                isLoading={busyActionId === p.id}
                                disabled={Boolean(busyActionId)}
                                onClick={() => void verifyProof(p.id, "APPROVE")}
                              >
                                <Check className="h-3.5 w-3.5" /> Verify
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busyActionId)}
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
                              isLoading={busyActionId === p.gatewayOrderId}
                              disabled={Boolean(busyActionId)}
                              onClick={() => void simulateWebhook(p.gatewayOrderId!)}
                            >
                              <CreditCard className="h-3.5 w-3.5" /> Confirm Payment
                            </Button>
                          )}
                          {p.status === "SUCCEEDED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={busyActionId === p.id}
                              disabled={Boolean(busyActionId)}
                              onClick={() => setReversePaymentId(p.id)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Reverse
                            </Button>
                          )}
                          <a
                            href={`/api/payments/${p.id}/receipt?view=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary underline self-center"
                          >
                            View
                          </a>
                          <a
                            href={`/api/payments/${p.id}/receipt`}
                            className="text-xs text-primary underline self-center"
                          >
                            Download
                          </a>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <PaginationControls
                  page={paymentsPager.page}
                  totalPages={paymentsPager.totalPages}
                  totalItems={paymentsPager.totalItems}
                  pageSize={paymentsPager.pageSize}
                  onPageChange={paymentsPager.setPage}
                  onPageSizeChange={paymentsPager.setPageSize}
                  itemLabel="payments"
                  serverPagination={paymentsMeta}
                  onServerPageChange={(nextBatch) => void loadServerBatch("payments", nextBatch)}
                />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              aria-label="Select resident account"
              className="w-full sm:w-72"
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
            <>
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
                {ledgerPager.pagedItems.map((e) => (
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
            <PaginationControls
              page={ledgerPager.page}
              totalPages={ledgerPager.totalPages}
              totalItems={ledgerPager.totalItems}
              pageSize={ledgerPager.pageSize}
              onPageChange={ledgerPager.setPage}
              onPageSizeChange={ledgerPager.setPageSize}
              itemLabel="ledger entries"
            />
            </>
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
                  Requester cannot self-approve high-value refunds, discounts, or expenses.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <ActionFeedback
                  feedback={approvalsFeedback}
                  onDismiss={() => setApprovalsFeedback(null)}
                  className="mb-2"
                />
                {approvalsPager.pagedItems.map((a) => {
                  const isOwnRequest =
                    Boolean(approvalMeta.currentUserId) &&
                    a.requestedByUserId === approvalMeta.currentUserId;
                  return (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <span className="font-semibold">
                          {formatStatusLabel(a.requestType)} · {formatINR(a.amountPaise)}
                        </span>
                        <p className="text-muted-foreground">{a.reason}</p>
                        {a.requestedByName && (
                          <p className="text-[11px] text-muted-foreground">
                            Requested by: <strong className="text-foreground">{a.requestedByName}</strong>
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={a.status === "APPROVED" ? "vacant" : "reserved"}>
                          {formatStatusLabel(a.status)}
                        </Badge>
                        {a.consumedAt && <Badge variant="secondary">Applied</Badge>}
                        {a.requestType === "EXPENSE" &&
                          a.status === "APPROVED" &&
                          !a.consumedAt && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setExpenseModalError(null);
                                setExpForm((prev) => ({
                                  ...prev,
                                  amountRupees: String(a.amountPaise / 100),
                                }));
                                setExpenseOpen(true);
                              }}
                            >
                              Post Approved Expense
                            </Button>
                          )}
                        {a.status === "PENDING" && !approvalMeta.canApproveCurrentRole && (
                          <Badge variant="outline">
                            Sign in as Hostel Owner, Institution Director, or Hostel Admin
                          </Badge>
                        )}
                        {a.status === "PENDING" &&
                          approvalMeta.canApproveCurrentRole &&
                          isOwnRequest && (
                            <Badge variant="outline">
                              Your request — sign in as 2nd approver (Institution Director / Hostel Admin)
                            </Badge>
                          )}
                        {a.status === "PENDING" &&
                          approvalMeta.canApproveCurrentRole &&
                          !isOwnRequest && (
                            <>
                              <Button
                                size="sm"
                                isLoading={busyActionId === a.id}
                                disabled={Boolean(busyActionId)}
                                onClick={() => void decideApproval(a.id, "APPROVED")}
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={Boolean(busyActionId)}
                                onClick={() => void decideApproval(a.id, "REJECTED")}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                      </div>
                    </div>
                  );
                })}
                <PaginationControls
                  page={approvalsPager.page}
                  totalPages={approvalsPager.totalPages}
                  totalItems={approvalsPager.totalItems}
                  pageSize={approvalsPager.pageSize}
                  onPageChange={approvalsPager.setPage}
                  onPageSizeChange={approvalsPager.setPageSize}
                  pageSizeOptions={[6, 12, 24]}
                  itemLabel="approvals"
                />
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
                <Button
                  size="sm"
                  onClick={() => {
                    setExpenseModalError(null);
                    setExpenseOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Log Expense
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <ActionFeedback
                feedback={expensesFeedback}
                onDismiss={() => setExpensesFeedback(null)}
                className="mb-3"
              />
              {expenses.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="No operating expenses logged"
                  description="Record vendor utility, housekeeping, or maintenance bills to track your property's net income."
                  action={
                    <Button
                      size="sm"
                      onClick={() => {
                        setExpenseModalError(null);
                        setExpenseOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Log First Expense
                    </Button>
                  }
                />
              ) : (
                <>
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
                    {expensesPager.pagedItems.map((ex) => (
                      <TableRow key={ex.id}>
                        <TableCell className="text-xs">{formatDateIN(ex.expenseDate)}</TableCell>
                        <TableCell>{formatStatusLabel(ex.category)}</TableCell>
                        <TableCell className="font-medium">{ex.vendorName}</TableCell>
                        <TableCell className="text-xs">{ex.description}</TableCell>
                        <TableCell className="font-semibold tabular-nums">
                          {formatINR(ex.amountPaise)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <PaginationControls
                  page={expensesPager.page}
                  totalPages={expensesPager.totalPages}
                  totalItems={expensesPager.totalItems}
                  pageSize={expensesPager.pageSize}
                  onPageChange={expensesPager.setPage}
                  onPageSizeChange={expensesPager.setPageSize}
                  itemLabel="expenses"
                  serverPagination={expensesMeta}
                  onServerPageChange={(nextBatch) => void loadServerBatch("expenses", nextBatch)}
                />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={paymentOpen}
        onOpenChange={(open) => {
          setPaymentOpen(open);
          if (!open) setPaymentModalError(null);
        }}
      >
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
            {paymentModalError && (
              <div className="sm:col-span-2">
                <Alert variant="destructive">{paymentModalError}</Alert>
              </div>
            )}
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

      <Dialog
        open={expenseOpen}
        onOpenChange={(open) => {
          setExpenseOpen(open);
          if (!open) setExpenseModalError(null);
        }}
      >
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
            {expenseModalError && (
              <div className="sm:col-span-2">
                <Alert variant="destructive">{expenseModalError}</Alert>
              </div>
            )}
            {(() => {
              const expAmount = rupeesToPaise(expForm.amountRupees || "0");
              const readyApproval = approvals.find(
                (a) =>
                  a.requestType === "EXPENSE" &&
                  (a.propertyId === propertyId || a.targetEntityId === propertyId) &&
                  a.amountPaise === expAmount &&
                  a.status === "APPROVED" &&
                  !a.consumedAt
              );
              if (!readyApproval || expAmount <= 0) return null;
              return (
                <div className="sm:col-span-2">
                  <Alert>
                    Secondary approval is granted for {formatINR(expAmount)} — submitting will post the expense now.
                  </Alert>
                </div>
              );
            })()}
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

      <Dialog
        open={reminderOpen}
        onOpenChange={(open) => {
          setReminderOpen(open);
          if (!open) setReminderModalError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-4 w-4 text-primary" /> Bulk Rent Due Reminders
            </DialogTitle>
            <DialogDescription>
              Auto-send WhatsApp &amp; Email rent reminders with UPI payment links to multiple residents in one batch. Already-paid invoices are skipped automatically.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={dispatchBulkReminders} className="space-y-3.5 pt-2 text-xs">
            {reminderModalError && (
              <Alert variant="destructive">{reminderModalError}</Alert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="fin-rem-scope">Which Invoices to Remind</Label>
              <Select
                id="fin-rem-scope"
                value={reminderForm.scope}
                onChange={(e) =>
                  setReminderForm({
                    ...reminderForm,
                    scope: e.target.value as "ALL_UNPAID" | "OVERDUE_ONLY",
                  })
                }
              >
                <option value="ALL_UNPAID">All Unpaid Dues (Monthly + Overdue)</option>
                <option value="OVERDUE_ONLY">Overdue Invoices Only</option>
              </Select>
            </div>
            {selectedInvoiceIds.length > 0 && (
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={reminderForm.useSelectedOnly}
                  onChange={(e) =>
                    setReminderForm({ ...reminderForm, useSelectedOnly: e.target.checked })
                  }
                  className="rounded border-input accent-primary"
                />
                Only remind the {selectedInvoiceIds.length} selected invoice(s)
              </label>
            )}
            <label className="flex items-center gap-2 text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={reminderForm.allProperties}
                onChange={(e) =>
                  setReminderForm({ ...reminderForm, allProperties: e.target.checked })
                }
                className="rounded border-input accent-primary"
              />
              Send across all properties in this organization
            </label>
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={reminderForm.includeEmail}
                onChange={(e) =>
                  setReminderForm({ ...reminderForm, includeEmail: e.target.checked })
                }
                className="rounded border-input accent-emerald-600"
              />
              Also send Email payment link to residents with email on file
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReminderOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                <Send className="h-3.5 w-3.5" /> Send Bulk Reminders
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

      <ReasonDialog
        open={Boolean(reversePaymentId)}
        onOpenChange={(open) => {
          if (!open) setReversePaymentId(null);
        }}
        title="Reverse Confirmed Payment"
        description="Creates an offsetting ledger entry and recalculates linked invoice statuses. All history remains preserved."
        confirmLabel="Reverse Payment"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (reversePaymentId) await reversePayment(reversePaymentId, reason);
        }}
      />
    </div>
  );
}
