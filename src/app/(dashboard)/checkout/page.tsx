"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle as AlertTriangleUiIcon,
  CheckCircle2 as CheckCircleUiIcon,
  Plus as PlusUiIcon,
  Sparkles as SparklesUiIcon,
  Wallet as WalletUiIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { CheckCircle2, ClipboardCheck, Sparkles } from "lucide-react";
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
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatDateIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function CheckoutAndTurnoverPage() {
  const { toast } = useToast();
  const [resolveTarget, setResolveTarget] = React.useState<{
    deductionId: string;
    decision: "APPROVED" | "WAIVED";
  } | null>(null);
  const [turnoverTaskId, setTurnoverTaskId] = React.useState<string | null>(null);
  const [checkouts, setCheckouts] = React.useState<
    Array<{
      id: string;
      stayId: string;
      residentName: string;
      noticeSubmittedAt: string;
      expectedDepartureDate: string;
      status: string;
      reason: string;
      depositHeldPaise: number;
      outstandingDuesPaise: number;
      approvedDeductionsPaise: number;
      refundablePaise: number;
    }>
  >([]);
  const [deductions, setDeductions] = React.useState<
    Array<{
      id: string;
      checkoutNoticeId: string;
      category: string;
      description: string;
      amountPaise: number;
      status: string;
      disputeReason: string | null;
    }>
  >([]);
  const [tasks, setTasks] = React.useState<
    Array<{
      id: string;
      roomNumber: string;
      bedCode: string | null;
      taskType: string;
      status: string;
      checklist: Array<{ item: string; done: boolean }>;
      lostItemsNote: string | null;
    }>
  >([]);
  const [activeStays, setActiveStays] = React.useState<
    Array<{
      id: string;
      residentId: string;
      residentName?: string;
      bedCode?: string;
      roomNumber?: string;
      monthlyRentPaise?: number;
    }>
  >([]);
  const [refundApprovals, setRefundApprovals] = React.useState<
    Array<{
      id: string;
      targetEntityId: string;
      amountPaise: number;
      status: string;
    }>
  >([]);
  const [activeTab, setActiveTab] = React.useState<"settlements" | "housekeeping">(
    "settlements"
  );
  const [refundMethods, setRefundMethods] = React.useState<
    Record<string, "UPI" | "BANK_TRANSFER" | "CASH">
  >({});
  const [checkedChecklistItems, setCheckedChecklistItems] = React.useState<
    Record<string, Record<number, boolean>>
  >({});

  const [noticeForm, setNoticeForm] = React.useState({ stayId: "", reason: "" });
  const [dedForm, setDedForm] = React.useState({
    checkoutNoticeId: "",
    category: "DAMAGE",
    description: "",
    amountRupees: "2000",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [noticeError, setNoticeError] = React.useState<string | null>(null);
  const [deductionError, setDeductionError] = React.useState<string | null>(null);
  const [settlementFeedback, setSettlementFeedback] =
    React.useState<FeedbackState>(null);
  const [housekeepingFeedback, setHousekeepingFeedback] =
    React.useState<FeedbackState>(null);
  const [busy, setBusy] = React.useState(false);
  const [checkoutsMeta, setCheckoutsMeta] = React.useState<ServerPaginationMeta | null>(null);
  const [tasksMeta, setTasksMeta] = React.useState<ServerPaginationMeta | null>(null);

  const load = React.useCallback(async (coBatch = 1, hkBatch = 1) => {
    try {
      const [coRes, hkRes, resRes] = await Promise.all([
        fetch(`/api/checkouts?limit=100&page=${coBatch}`),
        fetch(`/api/housekeeping?limit=100&page=${hkBatch}`),
        fetch("/api/residents?limit=100"),
      ]);
      const [coJson, hkJson, rJson] = await Promise.all([
        coRes.ok
          ? readJsonSafe<{
              checkouts?: typeof checkouts;
              deductions?: typeof deductions;
              refundApprovals?: typeof refundApprovals;
              pagination?: ServerPaginationMeta;
            }>(coRes)
          : null,
        hkRes.ok
          ? readJsonSafe<{ tasks?: typeof tasks; pagination?: ServerPaginationMeta }>(hkRes)
          : null,
        resRes.ok
          ? readJsonSafe<{ activeStays?: typeof activeStays }>(resRes)
          : null,
      ]);
      if (coJson) {
        setCheckouts(coJson.checkouts ?? []);
        setDeductions(coJson.deductions ?? []);
        setRefundApprovals(coJson.refundApprovals ?? []);
        setCheckoutsMeta(coJson.pagination ?? null);
        if (coJson.checkouts && coJson.checkouts.length > 0 && !dedForm.checkoutNoticeId) {
          setDedForm((d) => ({ ...d, checkoutNoticeId: coJson.checkouts![0]!.id }));
        }
      }
      if (hkJson) {
        setTasks(hkJson.tasks ?? []);
        setTasksMeta(hkJson.pagination ?? null);
      }
      if (hkJson) setTasks(hkJson.tasks ?? []);
      if (rJson) {
        setActiveStays(rJson.activeStays ?? []);
        if (rJson.activeStays && rJson.activeStays.length > 0 && !noticeForm.stayId) {
          setNoticeForm((f) => ({ ...f, stayId: rJson.activeStays![0]!.id }));
        }
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load checkout records"));
    }
  }, [dedForm.checkoutNoticeId, noticeForm.stayId]);

  const [loading, setLoading] = React.useState(true);
  const [noticeOpen, setNoticeOpen] = React.useState(false);
  const [deductionOpen, setDeductionOpen] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/checkouts"),
      fetch("/api/housekeeping"),
      fetch("/api/residents"),
    ])
      .then(async ([coRes, hkRes, resRes]) => {
        if (!active) return;
        const [coJson, hkJson, rJson] = await Promise.all([
          coRes.ok
            ? readJsonSafe<{
                checkouts?: typeof checkouts;
                deductions?: typeof deductions;
                refundApprovals?: typeof refundApprovals;
              }>(coRes)
            : null,
          hkRes.ok ? readJsonSafe<{ tasks?: typeof tasks }>(hkRes) : null,
          resRes.ok
            ? readJsonSafe<{ activeStays?: typeof activeStays }>(resRes)
            : null,
        ]);
        if (!active) return;
        if (coJson) {
          const coList = coJson.checkouts ?? [];
          setCheckouts(coList);
          setDeductions(coJson.deductions ?? []);
          setRefundApprovals(coJson.refundApprovals ?? []);
          const firstOpen = coList.find((c) => c.status !== "COMPLETED");
          if (firstOpen) {
            setDedForm((d) =>
              d.checkoutNoticeId ? d : { ...d, checkoutNoticeId: firstOpen.id }
            );
          }
        }
        let loadedTasksCount = 0;
        if (hkJson) {
          const tList = hkJson.tasks ?? [];
          loadedTasksCount = tList.length;
          setTasks(tList);
        }
        if (rJson) {
          setActiveStays(rJson.activeStays ?? []);
          if (rJson.activeStays && rJson.activeStays.length > 0) {
            setNoticeForm((f) =>
              f.stayId ? f : { ...f, stayId: rJson.activeStays![0]!.id }
            );
          }
        }
        if (!coRes.ok && loadedTasksCount > 0) {
          setActiveTab("housekeeping");
        }
      })
      .catch(() => {
        if (active) setError("Unable to load checkout workbench right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!noticeForm.stayId) {
      setNoticeError("Select an active stay before submitting a checkout notice.");
      return;
    }
    setBusy(true);
    setNoticeError(null);
    setSettlementFeedback(null);
    try {
      const res = await fetch("/api/checkouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(noticeForm),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        setNoticeError(formatApiErrorMessage(json, "Failed to submit notice"));
        return;
      }
      const okMsg = "Checkout notice logged with timestamp & policy departure date.";
      setSettlementFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Checkout notice submitted" });
      setNoticeForm((f) => ({ ...f, reason: "" }));
      setNoticeOpen(false);
      await load();
    } catch (err) {
      setNoticeError(toErrorMessage(err, "Failed to submit notice"));
    } finally {
      setBusy(false);
    }
  }

  async function addDeduction(e: React.FormEvent) {
    e.preventDefault();
    const amountPaise = rupeesToPaise(dedForm.amountRupees);
    if (amountPaise <= 0) {
      setDeductionError("Deduction amount must be greater than ₹0.");
      return;
    }
    setBusy(true);
    setDeductionError(null);
    setSettlementFeedback(null);
    try {
      const res = await fetch(
        `/api/checkouts/${dedForm.checkoutNoticeId}/deductions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: dedForm.category,
            description: dedForm.description,
            amountPaise,
          }),
        }
      );
      const json = await readJsonSafe(res);
      if (!res.ok) {
        setDeductionError(formatApiErrorMessage(json, "Failed to add deduction"));
        return;
      }
      const okMsg = "Itemized deduction added and sent to resident for review.";
      setSettlementFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Deduction added" });
      setDedForm((d) => ({ ...d, description: "" }));
      setDeductionOpen(false);
      await load();
    } catch (err) {
      setDeductionError(toErrorMessage(err, "Failed to add deduction"));
    } finally {
      setBusy(false);
    }
  }

  async function resolveDispute(
    deductionId: string,
    decision: "APPROVED" | "WAIVED",
    notes?: string
  ) {
    if (!notes) {
      setResolveTarget({ deductionId, decision });
      return;
    }
    setSettlementFeedback(null);
    try {
      const res = await fetch(`/api/deductions/${deductionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RESOLVE",
          decision,
          resolutionNotes: notes,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Resolution failed");
        setSettlementFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      setSettlementFeedback({
        type: "success",
        text: `Dispute resolved as ${formatStatusLabel(decision)}.`,
      });
      toast({
        variant: "success",
        title: `Dispute resolved as ${decision}`,
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Resolution failed");
      setSettlementFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  async function settleCheckout(
    noticeId: string,
    refundablePaise: number,
    residentName: string,
    approvalRequestId?: string
  ) {
    setBusy(true);
    setSettlementFeedback(null);
    try {
      const res = await fetch(`/api/checkouts/${noticeId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          refundAmountPaise: refundablePaise,
          refundMethod: refundMethods[noticeId] ?? "UPI",
          idempotencyKey: `settle-${noticeId}`,
          ...(approvalRequestId ? { approvalRequestId } : {}),
        }),
      });
      const json = await readJsonSafe<{ pendingApproval?: boolean }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Settlement failed");
        setSettlementFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Settlement blocked", description: msg });
        return;
      }
      if (json?.pendingApproval) {
        const msg = `Second approval required for ${residentName}'s refund (${formatINR(
          refundablePaise
        )}). Queued in Finance → Expenses & Approvals.`;
        setSettlementFeedback({ type: "info", text: msg });
        toast({
          variant: "info",
          title: "Secondary approval required",
          description: msg,
        });
      } else {
        setSettlementFeedback({
          type: "success",
          text: `Checkout settled for ${residentName} & bed queued for cleaning.`,
        });
        toast({
          variant: "success",
          title: "Checkout settled & bed queued for cleaning",
        });
      }
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Settlement failed");
      setSettlementFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Settlement error", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function completeTurnover(taskId: string, lostItemsNote?: string) {
    setHousekeepingFeedback(null);
    try {
      const res = await fetch("/api/housekeeping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId,
          lostItemsNote: lostItemsNote || undefined,
        }),
      });
      if (!res.ok) {
        const msg = "Could not complete housekeeping turnover";
        setHousekeepingFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      setHousekeepingFeedback({
        type: "success",
        text: "Turnover completed. Bed released back to VACANT sellable inventory.",
      });
      toast({
        variant: "success",
        title: "Turnover completed",
        description: "Bed released back to VACANT sellable inventory.",
      });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not complete turnover";
      setHousekeepingFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  const openCheckouts = checkouts.filter((c) => c.status !== "COMPLETED");
  const openNoticeStayIds = new Set(openCheckouts.map((c) => c.stayId));
  const eligibleStays = activeStays.filter((s) => !openNoticeStayIds.has(s.id));
  const disputedCount = checkouts.filter((c) => c.status === "DISPUTED").length;
  const openCleaningCount = tasks.filter((t) => t.status !== "COMPLETED").length;
  const refundableTotalPaise = openCheckouts.reduce(
    (sum, c) => sum + Math.max(0, c.refundablePaise),
    0
  );

  const checkoutsPager = usePagination(checkouts, 6);
  const tasksPager = usePagination(tasks, 6);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Move-Outs & Deposits"
        title="Move-Outs, Deductions & Housekeeping"
        description="Disputed deductions must be resolved before a move-out can be closed. Beds must be cleaned before they can be rented again."
        actions={
          <div className="flex flex-wrap gap-2">
            {openCheckouts.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeductionError(null);
                  setDedForm((d) => ({
                    ...d,
                    checkoutNoticeId: openCheckouts[0]!.id,
                  }));
                  setDeductionOpen(true);
                }}
              >
                <PlusUiIcon className="h-3.5 w-3.5" /> Add Deduction
              </Button>
            )}
            {eligibleStays.length > 0 && (
              <Button
                size="sm"
                onClick={() => {
                  setNoticeError(null);
                  setNoticeForm((f) => ({
                    ...f,
                    stayId: eligibleStays[0]!.id,
                  }));
                  setNoticeOpen(true);
                }}
              >
                <PlusUiIcon className="h-3.5 w-3.5" /> Submit Notice
              </Button>
            )}
          </div>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {!loading && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Move-Out Cases"
            value={checkouts.length}
            subtext="Tracked move-out settlements"
            icon={CheckCircleUiIcon}
            tone="primary"
          />
          <StatCard
            label="Disputed Deductions"
            value={disputedCount}
            subtext={disputedCount > 0 ? "Blocked until resolved" : "No open disputes"}
            icon={AlertTriangleUiIcon}
            tone={disputedCount > 0 ? "danger" : "success"}
          />
          <StatCard
            label="Refunds Pending"
            value={formatINR(refundableTotalPaise)}
            subtext="Deposits due back to residents"
            icon={WalletUiIcon}
            tone="default"
          />
          <StatCard
            label="Open Cleaning Tasks"
            value={openCleaningCount}
            subtext="Beds waiting to be cleaned"
            icon={SparklesUiIcon}
            tone={openCleaningCount > 0 ? "warning" : "success"}
          />
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "settlements" | "housekeeping")}
      >
        <TabsList>
          <TabsTrigger value="settlements">Notices & Deposit Settlements</TabsTrigger>
          <TabsTrigger value="housekeeping">
            Housekeeping Turnover ({openCleaningCount})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settlements" className="space-y-4">
          <ActionFeedback
            feedback={settlementFeedback}
            onDismiss={() => setSettlementFeedback(null)}
          />
          {loading ? (
            <CardGridSkeleton count={2} />
          ) : checkouts.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No move-outs recorded"
              description="Exit notices, damage deductions, and deposit refunds appear here once logged."
              action={
                activeStays.length > 0 ? (
                  <Button size="sm" onClick={() => setNoticeOpen(true)}>
                    <PlusUiIcon className="h-3.5 w-3.5" /> Submit Checkout Notice
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
            <div className="space-y-4">
              {checkoutsPager.pagedItems.map((c) => {
              const items = deductions.filter((d) => d.checkoutNoticeId === c.id);
              return (
                <Card key={c.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2">
                          <ClipboardCheck className="h-4 w-4 text-primary" />
                          {c.residentName}
                        </CardTitle>
                        <CardDescription>
                          Notice: {formatDateIN(c.noticeSubmittedAt)} · Expected Exit:{" "}
                          {formatDateIN(c.expectedDepartureDate)} · {c.reason}
                        </CardDescription>
                      </div>
                      <Badge
                        variant={
                          c.status === "COMPLETED"
                            ? "vacant"
                            : c.status === "DISPUTED"
                              ? "maintenance"
                              : "reserved"
                        }
                      >
                        {formatStatusLabel(c.status)}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-muted/50 p-3 text-xs">
                      <div>
                        <span className="text-muted-foreground">Deposit Held</span>
                        <p className="font-bold text-sm">{formatINR(c.depositHeldPaise)}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Outstanding Dues</span>
                        <p className="font-bold text-sm">{formatINR(c.outstandingDuesPaise)}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Deductions</span>
                        <p className="font-bold text-sm">
                          {formatINR(c.approvedDeductionsPaise)}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Net Refundable</span>
                        <p className="font-bold text-sm text-green-700 dark:text-green-400">
                          {formatINR(c.refundablePaise)}
                        </p>
                      </div>
                    </div>

                    {items.length > 0 && (
                      <div className="space-y-2 text-xs">
                        {items.map((d) => (
                          <div
                            key={d.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5"
                          >
                            <div>
                              <span className="font-semibold">
                                [{formatStatusLabel(d.category)}] {d.description} — {formatINR(d.amountPaise)}
                              </span>
                              {d.disputeReason && (
                                <p className="text-destructive mt-0.5">
                                  Resident Dispute: {d.disputeReason}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant={d.status === "DISPUTED" ? "maintenance" : "secondary"}>
                                {d.status === "PROPOSED"
                                  ? "Awaiting Resident Ack"
                                  : formatStatusLabel(d.status)}
                              </Badge>
                              {d.status === "DISPUTED" && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => void resolveDispute(d.id, "APPROVED")}
                                  >
                                    Approve Deduction
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void resolveDispute(d.id, "WAIVED")}
                                  >
                                    Waive
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {c.status !== "COMPLETED" && (() => {
                      const hasPendingResidentAck = items.some((d) => d.status === "PROPOSED");
                      const hasDisputed = items.some((d) => d.status === "DISPUTED");
                      const matchingApproval = refundApprovals.find(
                        (a) =>
                          a.targetEntityId === c.id &&
                          a.amountPaise === c.refundablePaise &&
                          (a.status === "APPROVED" || a.status === "PENDING")
                      );
                      const approvedId =
                        matchingApproval?.status === "APPROVED" ? matchingApproval.id : undefined;
                      const pendingApproval = matchingApproval?.status === "PENDING";

                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {(hasPendingResidentAck || hasDisputed || pendingApproval || approvedId) && (
                            <p className="text-xs text-muted-foreground">
                              {hasDisputed ? (
                                "Resolve disputed deductions before closing settlement."
                              ) : hasPendingResidentAck ? (
                                "Resident must acknowledge or dispute proposed deductions before settlement."
                              ) : approvedId ? (
                                "Secondary refund approval granted — select refund method and finalize."
                              ) : (
                                <>
                                  Awaiting secondary approval in{" "}
                                  <Link href="/finance" className="text-primary font-semibold underline">
                                    Finance → Expenses &amp; Approvals
                                  </Link>
                                  .
                                </>
                              )}
                            </p>
                          )}
                          <div className="ml-auto flex flex-wrap items-center gap-2">
                            {c.refundablePaise > 0 && (
                              <Select
                                aria-label={`Refund payout method for ${c.residentName}`}
                                className="h-9 w-full sm:w-44 text-xs"
                                value={refundMethods[c.id] ?? "UPI"}
                                onChange={(e) =>
                                  setRefundMethods((prev) => ({
                                    ...prev,
                                    [c.id]: e.target.value as "UPI" | "BANK_TRANSFER" | "CASH",
                                  }))
                                }
                              >
                                <option value="UPI">Refund: UPI</option>
                                <option value="BANK_TRANSFER">Refund: Bank</option>
                                <option value="CASH">Refund: Cash</option>
                              </Select>
                            )}
                            <Button
                              disabled={c.status === "DISPUTED" || hasPendingResidentAck || hasDisputed}
                              isLoading={busy}
                              onClick={() =>
                                void settleCheckout(
                                  c.id,
                                  c.refundablePaise,
                                  c.residentName,
                                  approvedId
                                )
                              }
                            >
                              <CheckCircle2 className="h-4 w-4" /> Confirm Physical Exit &amp; Settle Refund
                            </Button>
                          </div>
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>
              );
            })}
            </div>
            <PaginationControls
              page={checkoutsPager.page}
              totalPages={checkoutsPager.totalPages}
              totalItems={checkoutsPager.totalItems}
              pageSize={checkoutsPager.pageSize}
              onPageChange={checkoutsPager.setPage}
              onPageSizeChange={checkoutsPager.setPageSize}
              pageSizeOptions={[5, 6, 12, 24]}
              itemLabel="move-out cases"
              serverPagination={checkoutsMeta}
              onServerPageChange={(nextBatch) =>
                void load(nextBatch, tasksMeta?.page ?? 1)
              }
            />
            </>
          )}
        </TabsContent>

        <TabsContent value="housekeeping" className="space-y-4">
          <ActionFeedback
            feedback={housekeepingFeedback}
            onDismiss={() => setHousekeepingFeedback(null)}
          />
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No turnover tasks queued.</p>
          ) : (
            <>
            <div className="grid sm:grid-cols-2 gap-4">
              {tasksPager.pagedItems.map((t) => (
                <Card key={t.id}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Sparkles className="h-4 w-4 text-purple-600" />
                        Room {t.roomNumber} {t.bedCode ? `· Bed ${t.bedCode}` : ""}
                      </CardTitle>
                      <Badge variant={t.status === "COMPLETED" ? "vacant" : "cleaning"}>
                        {formatStatusLabel(t.status)}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <ul className="space-y-1.5 text-muted-foreground">
                      {t.checklist.map((c, idx) => {
                        const checked =
                          checkedChecklistItems[t.id]?.[idx] ??
                          (t.status === "COMPLETED" ? true : c.done);
                        return (
                          <li key={idx}>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={t.status === "COMPLETED"}
                                checked={checked}
                                onChange={(e) =>
                                  setCheckedChecklistItems((prev) => ({
                                    ...prev,
                                    [t.id]: {
                                      ...(prev[t.id] ?? {}),
                                      [idx]: e.target.checked,
                                    },
                                  }))
                                }
                              />
                              <span className={checked ? "line-through opacity-75" : ""}>
                                {c.item}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    {t.lostItemsNote && (
                      <p className="font-medium">Lost & Found Note: {t.lostItemsNote}</p>
                    )}
                    {t.status !== "COMPLETED" && (
                      <Button size="sm" onClick={() => setTurnoverTaskId(t.id)}>
                        Complete Checklist & Release Bed
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
            <PaginationControls
              page={tasksPager.page}
              totalPages={tasksPager.totalPages}
              totalItems={tasksPager.totalItems}
              pageSize={tasksPager.pageSize}
              onPageChange={tasksPager.setPage}
              onPageSizeChange={tasksPager.setPageSize}
              pageSizeOptions={[6, 12, 24]}
              itemLabel="housekeeping tasks"
              serverPagination={tasksMeta}
              onServerPageChange={(nextBatch) =>
                void load(checkoutsMeta?.page ?? 1, nextBatch)
              }
            />
            </>
          )}
        </TabsContent>
      </Tabs>

      <Dialog
        open={noticeOpen}
        onOpenChange={(open) => {
          setNoticeOpen(open);
          if (!open) setNoticeError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit Checkout Notice</DialogTitle>
            <DialogDescription>
              Records a timestamped exit notice and calculates any short-notice adjustment.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitNotice} className="space-y-3.5 pt-2">
            {noticeError && <Alert variant="destructive">{noticeError}</Alert>}
            <div className="space-y-1.5">
              <Label htmlFor="co-stay">Resident / Active Stay</Label>
              <Select
                id="co-stay"
                required
                value={noticeForm.stayId}
                onChange={(e) => setNoticeForm({ ...noticeForm, stayId: e.target.value })}
              >
                {eligibleStays.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.residentName ?? "Resident"}
                    {s.roomNumber || s.bedCode
                      ? ` — Room ${s.roomNumber ?? ""} · ${s.bedCode ?? ""}`
                      : ""}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-reason">Departure Reason</Label>
              <Input
                id="co-reason"
                required
                value={noticeForm.reason}
                onChange={(e) => setNoticeForm({ ...noticeForm, reason: e.target.value })}
                placeholder="Course completed / Relocating"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setNoticeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Log Timestamped Notice
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deductionOpen}
        onOpenChange={(open) => {
          setDeductionOpen(open);
          if (!open) setDeductionError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Itemized Deduction</DialogTitle>
            <DialogDescription>
              Residents can review and dispute itemized deductions in their portal before settlement closes.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={addDeduction} className="space-y-3.5 pt-2">
            {deductionError && <Alert variant="destructive">{deductionError}</Alert>}
            <div className="space-y-1.5">
              <Label htmlFor="ded-case">Open Checkout Case</Label>
              <Select
                id="ded-case"
                required
                value={dedForm.checkoutNoticeId}
                onChange={(e) =>
                  setDedForm({ ...dedForm, checkoutNoticeId: e.target.value })
                }
              >
                {openCheckouts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.residentName} ({formatStatusLabel(c.status)} · Held {formatINR(c.depositHeldPaise)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ded-cat">Category</Label>
                <Select
                  id="ded-cat"
                  value={dedForm.category}
                  onChange={(e) => setDedForm({ ...dedForm, category: e.target.value })}
                >
                  <option value="DAMAGE">Damage</option>
                  <option value="CLEANING">Deep Cleaning</option>
                  <option value="KEY_LOSS">Key Loss</option>
                  <option value="NOTICE_SHORTFALL">Notice Shortfall</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ded-amt">Amount (INR)</Label>
                <Input
                  id="ded-amt"
                  required
                  value={dedForm.amountRupees}
                  onChange={(e) => setDedForm({ ...dedForm, amountRupees: e.target.value })}
                  placeholder="500"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ded-desc">Description</Label>
              <Input
                id="ded-desc"
                required
                placeholder="Reason for deduction"
                value={dedForm.description}
                onChange={(e) => setDedForm({ ...dedForm, description: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDeductionOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Add Deduction
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={Boolean(resolveTarget)}
        onOpenChange={(open) => {
          if (!open) setResolveTarget(null);
        }}
        title={`Resolve Dispute (${resolveTarget?.decision ?? ""})`}
        description="Document findings against the move-in/move-out inspection baseline."
        confirmLabel={resolveTarget?.decision === "WAIVED" ? "Waive Deduction" : "Approve Deduction"}
        onConfirm={async (notes) => {
          if (resolveTarget) {
            await resolveDispute(
              resolveTarget.deductionId,
              resolveTarget.decision,
              notes
            );
          }
        }}
      />

      <ReasonDialog
        open={Boolean(turnoverTaskId)}
        onOpenChange={(open) => {
          if (!open) setTurnoverTaskId(null);
        }}
        title="Complete Room Cleaning Turnover"
        description="Optionally record any lost & found items before making this bed available again."
        label="Lost & Found Notes (Optional)"
        placeholder="Leave blank if nothing left behind..."
        required={false}
        confirmLabel="Mark Cleaned & Release Bed"
        onConfirm={async (note) => {
          if (turnoverTaskId) await completeTurnover(turnoverTaskId, note);
        }}
      />
    </div>
  );
}
