"use client";

import * as React from "react";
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
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { CheckCircle2, ClipboardCheck, Sparkles } from "lucide-react";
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
    Array<{ id: string; residentId: string }>
  >([]);

  const [noticeForm, setNoticeForm] = React.useState({ stayId: "", reason: "" });
  const [dedForm, setDedForm] = React.useState({
    checkoutNoticeId: "",
    category: "DAMAGE",
    description: "",
    amountRupees: "2000",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const [coRes, hkRes, resRes] = await Promise.all([
      fetch("/api/checkouts"),
      fetch("/api/housekeeping"),
      fetch("/api/residents"),
    ]);
    if (coRes.ok) {
      const json = await coRes.json();
      setCheckouts(json.checkouts ?? []);
      setDeductions(json.deductions ?? []);
      if (json.checkouts?.length > 0 && !dedForm.checkoutNoticeId) {
        setDedForm((d) => ({ ...d, checkoutNoticeId: json.checkouts[0].id }));
      }
    }
    if (hkRes.ok) {
      setTasks((await hkRes.json()).tasks ?? []);
    }
    if (resRes.ok) {
      const rJson = await resRes.json();
      setActiveStays(rJson.activeStays ?? []);
      if (rJson.activeStays?.length > 0 && !noticeForm.stayId) {
        setNoticeForm((f) => ({ ...f, stayId: rJson.activeStays[0].id }));
      }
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
        if (coRes.ok) {
          const json = await coRes.json();
          setCheckouts(json.checkouts ?? []);
          setDeductions(json.deductions ?? []);
          if (json.checkouts?.length > 0) {
            setDedForm((d) =>
              d.checkoutNoticeId ? d : { ...d, checkoutNoticeId: json.checkouts[0].id }
            );
          }
        }
        if (hkRes.ok) {
          setTasks((await hkRes.json()).tasks ?? []);
        }
        if (resRes.ok) {
          const rJson = await resRes.json();
          setActiveStays(rJson.activeStays ?? []);
          if (rJson.activeStays?.length > 0) {
            setNoticeForm((f) =>
              f.stayId ? f : { ...f, stayId: rJson.activeStays[0].id }
            );
          }
        }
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
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/checkouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(noticeForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to submit notice");
      setMessage("Checkout notice logged with timestamp & policy departure date.");
      setNoticeForm((f) => ({ ...f, reason: "" }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function addDeduction(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/checkouts/${dedForm.checkoutNoticeId}/deductions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: dedForm.category,
            description: dedForm.description,
            amountPaise: rupeesToPaise(dedForm.amountRupees),
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Failed to add deduction");
      setMessage("Itemized deduction added.");
      setDedForm((d) => ({ ...d, description: "" }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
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
    setError(null);
    const res = await fetch(`/api/deductions/${deductionId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "RESOLVE",
        decision,
        resolutionNotes: notes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Resolution failed");
      return;
    }
    toast({
      variant: "success",
      title: `Dispute resolved as ${decision}`,
    });
    await load();
  }

  async function settleCheckout(noticeId: string, refundablePaise: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/checkouts/${noticeId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          refundAmountPaise: refundablePaise,
          refundMethod: "UPI",
          idempotencyKey: `settle-${noticeId}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Settlement failed");
      if (json.pendingApproval) {
        setMessage(
          `Refund needs a second approval. Request ${json.approvalRequest.id} is queued in Finance → Approvals.`
        );
      } else {
        toast({
          variant: "success",
          title: "Checkout settled & bed queued for cleaning",
        });
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function completeTurnover(taskId: string, lostItemsNote?: string) {
    const res = await fetch("/api/housekeeping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId,
        lostItemsNote: lostItemsNote || undefined,
      }),
    });
    if (res.ok) {
      toast({
        variant: "success",
        title: "Turnover completed",
        description: "Bed released back to VACANT sellable inventory.",
      });
      await load();
    }
  }

  const disputedCount = checkouts.filter((c) => c.status === "DISPUTED").length;
  const openCleaningCount = tasks.filter((t) => t.status !== "COMPLETED").length;
  const refundableTotalPaise = checkouts
    .filter((c) => c.status !== "COMPLETED")
    .reduce((sum, c) => sum + Math.max(0, c.refundablePaise), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Move-Outs & Deposits"
        title="Move-Outs, Deductions & Housekeeping"
        description="Disputed deductions must be resolved before a move-out can be closed. Beds must be cleaned before they can be rented again."
        actions={
          <div className="flex flex-wrap gap-2">
            {checkouts.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeductionOpen(true)}
              >
                <PlusUiIcon className="h-3.5 w-3.5" /> Add Deduction
              </Button>
            )}
            {activeStays.length > 0 && (
              <Button size="sm" onClick={() => setNoticeOpen(true)}>
                <PlusUiIcon className="h-3.5 w-3.5" /> Submit Notice
              </Button>
            )}
          </div>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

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

      <Tabs defaultValue="settlements">
        <TabsList>
          <TabsTrigger value="settlements">Notices & Deposit Settlements</TabsTrigger>
          <TabsTrigger value="housekeeping">
            Housekeeping Turnover ({openCleaningCount})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settlements" className="space-y-4">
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
            <div className="space-y-4">
              {checkouts.map((c) => {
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
                                [{d.category}] {d.description} — {formatINR(d.amountPaise)}
                              </span>
                              {d.disputeReason && (
                                <p className="text-destructive mt-0.5">
                                  Resident Dispute: {d.disputeReason}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant={d.status === "DISPUTED" ? "maintenance" : "secondary"}>
                                {formatStatusLabel(d.status)}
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

                    {c.status !== "COMPLETED" && (
                      <div className="flex justify-end">
                        <Button
                          disabled={c.status === "DISPUTED"}
                          isLoading={busy}
                          onClick={() => void settleCheckout(c.id, c.refundablePaise)}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Confirm Physical Exit & Settle Refund
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="housekeeping" className="space-y-4">
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No turnover tasks queued.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {tasks.map((t) => (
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
                    <ul className="space-y-1 list-disc pl-4 text-muted-foreground">
                      {t.checklist.map((c, idx) => (
                        <li key={idx}>{c.item}</li>
                      ))}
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
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={noticeOpen} onOpenChange={setNoticeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit Checkout Notice</DialogTitle>
            <DialogDescription>
              Records a timestamped exit notice and calculates any short-notice adjustment.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              await submitNotice(e);
              setNoticeOpen(false);
            }}
            className="space-y-3.5 pt-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor="co-stay">Active Stay</Label>
              <Select
                id="co-stay"
                value={noticeForm.stayId}
                onChange={(e) => setNoticeForm({ ...noticeForm, stayId: e.target.value })}
              >
                {activeStays.map((s) => (
                  <option key={s.id} value={s.id}>
                    Stay {s.id.slice(0, 8)}...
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

      <Dialog open={deductionOpen} onOpenChange={setDeductionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Itemized Deduction</DialogTitle>
            <DialogDescription>
              Residents can review and dispute itemized deductions in their portal before settlement closes.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              await addDeduction(e);
              setDeductionOpen(false);
            }}
            className="space-y-3.5 pt-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor="ded-case">Checkout Case</Label>
              <Select
                id="ded-case"
                value={dedForm.checkoutNoticeId}
                onChange={(e) =>
                  setDedForm({ ...dedForm, checkoutNoticeId: e.target.value })
                }
              >
                {checkouts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.residentName} ({formatStatusLabel(c.status)})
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
