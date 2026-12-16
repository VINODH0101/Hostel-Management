"use client";

import * as React from "react";
import { Archive, Building2, Check, Layers, Plus, Settings2, Sparkles } from "lucide-react";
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
} from "@/components/ui/pagination-controls";
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { useToast } from "@/components/ui/toast";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";

type PropertyRow = {
  id: string;
  name: string;
  code: string;
  mode: string;
  city: string;
  state: string;
  noticePeriodDays: number;
  makerCheckerThresholdPaise: number;
  lateFeePaise: number;
  enabledModules: Record<string, boolean>;
  occupancy: {
    physicalCapacity: number;
    sellableCapacity: number;
    occupiedCount: number;
    vacantCount: number;
  };
};

const MODULE_LABELS: Record<string, string> = {
  attendance: "Roll-Call Attendance",
  leavePasses: "Leave & QR Gate Passes",
  visitors: "Visitor Gate Desk",
  guardianPortal: "Parent / Guardian Portal",
  mess: "Mess & Meal Opt-Out",
  utilities: "Metered Utilities Split",
  housekeeping: "Housekeeping Turnover",
  inspections: "Move-In/Out Inspections",
  safeguarding: "Health & Safeguarding",
};

export default function PropertiesPage() {
  const { toast } = useToast();
  const [properties, setProperties] = React.useState<PropertyRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [policyError, setPolicyError] = React.useState<string | null>(null);
  const [propertiesFeedback, setPropertiesFeedback] =
    React.useState<FeedbackState>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [archiveTarget, setArchiveTarget] = React.useState<PropertyRow | null>(null);
  const [policyTarget, setPolicyTarget] = React.useState<PropertyRow | null>(null);
  const [policyNoticeDays, setPolicyNoticeDays] = React.useState("30");
  const [policyLateFeeRupees, setPolicyLateFeeRupees] = React.useState("0");
  const [policyThresholdRupees, setPolicyThresholdRupees] = React.useState("1000");
  const [policyReason, setPolicyReason] = React.useState("");
  const [thresholdApprovals, setThresholdApprovals] = React.useState<
    Array<{
      id: string;
      requestType: string;
      targetEntityId: string;
      amountPaise: number;
      status: string;
      consumedAt?: string | null;
    }>
  >([]);

  const [form, setForm] = React.useState({
    name: "",
    code: "",
    mode: "PG",
    addressLine: "",
    city: "",
    state: "",
    noticePeriodDays: 30,
  });

  const load = React.useCallback(async () => {
    try {
      const [res, appRes] = await Promise.all([
        fetch("/api/properties"),
        fetch("/api/approvals"),
      ]);
      const json = await readJsonSafe<{ properties?: PropertyRow[] }>(res);
      if (json) setProperties(json.properties ?? []);
      if (appRes.ok) {
        const appJson = await readJsonSafe<{ approvals?: typeof thresholdApprovals }>(appRes);
        if (appJson) {
          setThresholdApprovals(
            (appJson.approvals ?? []).filter(
              (a) => a.requestType === "THRESHOLD_CHANGE" && !a.consumedAt
            )
          );
        }
      }
    } catch (err) {
      setError(toErrorMessage(err, "Failed to load properties"));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/properties"), fetch("/api/approvals")])
      .then(async ([res, appRes]) => {
        if (!active) return;
        const [json, appJson] = await Promise.all([
          readJsonSafe<{ properties?: PropertyRow[] }>(res),
          appRes.ok
            ? readJsonSafe<{ approvals?: typeof thresholdApprovals }>(appRes)
            : Promise.resolve(null),
        ]);
        if (!active) return;
        if (json) setProperties(json.properties ?? []);
        if (appJson) {
          setThresholdApprovals(
            (appJson.approvals ?? []).filter(
              (a) => a.requestType === "THRESHOLD_CHANGE" && !a.consumedAt
            )
          );
        }
      })
      .catch(() => {
        if (active) setError("Unable to load properties right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function createProp(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setCreateError(null);
    setPropertiesFeedback(null);
    try {
      const res = await fetch("/api/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await readJsonSafe<{ property?: { name: string } }>(res);
      if (!res.ok) {
        setCreateError(formatApiErrorMessage(json, "Failed to create property"));
        return;
      }
      const createdName = json?.property?.name ?? form.name;
      setForm({
        name: "",
        code: "",
        mode: "PG",
        addressLine: "",
        city: "",
        state: "",
        noticePeriodDays: 30,
      });
      setPropertiesFeedback({
        type: "success",
        text: `Property ${createdName} added to your portfolio.`,
      });
      toast({
        variant: "success",
        title: `Property ${json?.property?.name ?? ""} created`,
      });
      setCreateOpen(false);
      await load();
    } catch (err) {
      setCreateError(toErrorMessage(err, "Failed to create property"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleModule(prop: PropertyRow, key: string) {
    setPropertiesFeedback(null);
    const nextVal = !prop.enabledModules[key];
    try {
      const res = await fetch(`/api/properties/${prop.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabledModules: { [key]: nextVal },
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Failed to update module");
        setPropertiesFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Module update failed", description: msg });
        return;
      }
      const okMsg = `${prop.name} · ${MODULE_LABELS[key] ?? key}: ${nextVal ? "Enabled" : "Disabled"}.`;
      setPropertiesFeedback({ type: "info", text: okMsg });
      toast({
        variant: "info",
        title: `${MODULE_LABELS[key] ?? key}: ${nextVal ? "Enabled" : "Disabled"}`,
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Failed to update module");
      setPropertiesFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Module update failed", description: msg });
    }
  }

  function openPolicyModal(prop: PropertyRow) {
    const readyApproval = thresholdApprovals.find(
      (a) => a.targetEntityId === prop.id && a.status === "APPROVED"
    );
    setPolicyError(null);
    setPolicyTarget(prop);
    setPolicyNoticeDays(String(prop.noticePeriodDays));
    setPolicyLateFeeRupees(String(Math.round((prop.lateFeePaise ?? 0) / 100)));
    setPolicyThresholdRupees(
      String(
        Math.round(
          (readyApproval ? readyApproval.amountPaise : prop.makerCheckerThresholdPaise) / 100
        )
      )
    );
    setPolicyReason("");
  }

  async function savePolicies(e: React.FormEvent) {
    e.preventDefault();
    if (!policyTarget) return;
    setSaving(true);
    setPolicyError(null);
    setPropertiesFeedback(null);
    try {
      const nextThresholdPaise = Math.round(Number(policyThresholdRupees || "0") * 100);
      const matchingApproval = thresholdApprovals.find(
        (a) =>
          a.targetEntityId === policyTarget.id &&
          a.status === "APPROVED" &&
          a.amountPaise === nextThresholdPaise
      );
      const payload: Record<string, unknown> = {
        noticePeriodDays: Number(policyNoticeDays),
        lateFeePaise: Math.round(Number(policyLateFeeRupees || "0") * 100),
        makerCheckerThresholdPaise: nextThresholdPaise,
        reason: policyReason.trim() || undefined,
        ...(matchingApproval ? { approvalRequestId: matchingApproval.id } : {}),
      };
      const res = await fetch(`/api/properties/${policyTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await readJsonSafe<{ pendingApproval?: boolean }>(res);
      if (!res.ok) {
        setPolicyError(formatApiErrorMessage(json, "Could not save property policies"));
        return;
      }
      if (json?.pendingApproval) {
        const msg = `Raising the approval threshold for ${policyTarget.name} to INR ${Number(
          policyThresholdRupees || "0"
        ).toLocaleString("en-IN")} requires a second approver. Request queued in Finance → Expenses & Approvals.`;
        setPropertiesFeedback({ type: "info", text: msg });
        toast({
          variant: "info",
          title: "Threshold change awaiting secondary approval",
          description: msg,
        });
        setPolicyTarget(null);
        await load();
        return;
      }
      setPropertiesFeedback({
        type: "success",
        text: `Updated policies for ${policyTarget.name}.`,
      });
      toast({ variant: "success", title: "Property policies updated" });
      setPolicyTarget(null);
      await load();
    } catch (err) {
      setPolicyError(toErrorMessage(err, "Could not save property policies"));
    } finally {
      setSaving(false);
    }
  }

  async function archiveProp(propId: string, reason: string) {
    setPropertiesFeedback(null);
    try {
      const res = await fetch(`/api/properties/${propId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not archive property");
        setPropertiesFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      setPropertiesFeedback({
        type: "success",
        text: "Property archived. Historical ledger, stays, and audit logs remain preserved.",
      });
      toast({
        variant: "success",
        title: "Property archived",
        description: "Historical ledger, stays, and audit logs remain preserved.",
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Could not archive property");
      setPropertiesFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  const totalSellable = properties.reduce(
    (sum, p) => sum + p.occupancy.sellableCapacity,
    0,
  );
  const totalOccupied = properties.reduce(
    (sum, p) => sum + p.occupancy.occupiedCount,
    0,
  );
  const totalVacant = properties.reduce(
    (sum, p) => sum + p.occupancy.vacantCount,
    0,
  );

  const propertiesPager = usePagination(properties, 6);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Portfolio & Modes"
        title="Properties & Settings"
        description="Choose how each property runs and turn optional features on or off."
        actions={
          <Button
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add Property
          </Button>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {!loading && properties.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard
            label="Active Properties"
            value={properties.length}
            subtext="Separate settings per property"
            icon={Building2}
            tone="primary"
          />
          <StatCard
            label="Overall Occupancy"
            value={`${totalOccupied}/${totalSellable}`}
            subtext={`${totalSellable > 0 ? Math.round((totalOccupied / totalSellable) * 100) : 0}% of rentable beds filled`}
            icon={Layers}
            tone="success"
          />
          <StatCard
            label="Available Beds"
            value={totalVacant}
            subtext="Ready for check-in"
            icon={Sparkles}
            tone={totalVacant > 0 ? "default" : "warning"}
            href="/rooms"
            hrefLabel="View Beds"
          />
        </div>
      )}

      {loading ? (
        <CardGridSkeleton count={2} />
      ) : properties.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No properties yet"
          description="Create your first PG, co-living, or institutional hostel property to set up floors, rooms, and features."
          action={
            <Button
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add First Property
            </Button>
          }
        />
      ) : (
        <>
        <ActionFeedback
          feedback={propertiesFeedback}
          onDismiss={() => setPropertiesFeedback(null)}
        />
        <div className="grid md:grid-cols-2 gap-4">
          {propertiesPager.pagedItems.map((prop) => {
            const occPct =
              prop.occupancy.sellableCapacity > 0
                ? Math.round(
                    (prop.occupancy.occupiedCount / prop.occupancy.sellableCapacity) *
                      100,
                  )
                : 0;
            const enabledCount = Object.values(prop.enabledModules).filter(Boolean).length;

            return (
              <Card key={prop.id} className="overflow-hidden">
                <CardHeader className="border-b bg-muted/20 pb-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-primary shrink-0" />
                        <span className="truncate">{prop.name}</span>
                      </CardTitle>
                      <CardDescription className="mt-1">
                        {prop.code} · {prop.city}, {prop.state} · Notice{" "}
                        {prop.noticePeriodDays}d
                      </CardDescription>
                    </div>
                    <Badge variant="occupied" className="shrink-0">
                      {prop.mode.replaceAll("_", " ")}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-5 space-y-4">
                  <div className="rounded-xl border bg-muted/35 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground font-medium">
                        Rentable Occupancy
                      </span>
                      <span className="font-semibold tabular-nums">
                        {prop.occupancy.occupiedCount}/{prop.occupancy.sellableCapacity} beds ({occPct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-500"
                        style={{ width: `${Math.min(100, occPct)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                      <div>
                        <span className="text-muted-foreground">Total</span>
                        <p className="font-semibold text-sm tabular-nums">
                          {prop.occupancy.physicalCapacity}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Rentable</span>
                        <p className="font-semibold text-sm tabular-nums">
                          {prop.occupancy.sellableCapacity}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Vacant</span>
                        <p className="font-semibold text-sm tabular-nums text-emerald-700 dark:text-emerald-400">
                          {prop.occupancy.vacantCount}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Configurable Modules
                      </p>
                      <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        {enabledCount}/{Object.keys(MODULE_LABELS).length} active
                      </span>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {Object.entries(MODULE_LABELS).map(([key, label]) => {
                        const enabled = Boolean(prop.enabledModules[key]);
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={enabled}
                            onClick={() => void toggleModule(prop, key)}
                            className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs text-left cursor-pointer transition-all ${
                              enabled
                                ? "border-primary/40 bg-primary/10 text-foreground font-medium shadow-2xs"
                                : "border-border text-muted-foreground hover:bg-secondary/50"
                            }`}
                          >
                            <span className="truncate flex items-center gap-1.5">
                              {enabled && (
                                <Check className="h-3 w-3 text-primary shrink-0" />
                              )}
                              <span className="truncate">{label}</span>
                            </span>
                            <span
                              className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                enabled
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {enabled ? "ON" : "OFF"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-3 border-t flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      Threshold:{" "}
                      <span className="font-medium text-foreground tabular-nums">
                        INR {(prop.makerCheckerThresholdPaise / 100).toLocaleString("en-IN")}
                      </span>
                      {" · "}Late fee:{" "}
                      <span className="font-medium text-foreground tabular-nums">
                        INR {((prop.lateFeePaise ?? 0) / 100).toLocaleString("en-IN")}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openPolicyModal(prop)}
                      >
                        <Settings2 className="h-3.5 w-3.5" /> Edit Policies
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setArchiveTarget(prop)}
                      >
                        <Archive className="h-3.5 w-3.5" /> Archive
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <PaginationControls
          page={propertiesPager.page}
          totalPages={propertiesPager.totalPages}
          totalItems={propertiesPager.totalItems}
          pageSize={propertiesPager.pageSize}
          onPageChange={propertiesPager.setPage}
          onPageSizeChange={propertiesPager.setPageSize}
          pageSizeOptions={[4, 6, 12, 24]}
          itemLabel="properties"
        />
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setCreateError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" />
              Add Property to Portfolio
            </DialogTitle>
            <DialogDescription>
              Each property operates its own rooms, mode defaults, and isolated billing & occupancy ledgers.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createProp} className="grid sm:grid-cols-2 gap-3.5 pt-2">
            {createError && (
              <div className="sm:col-span-2">
                <Alert variant="destructive">{createError}</Alert>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="p-name">Property Name</Label>
              <Input
                id="p-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Sapphire Residency Indiranagar"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-code">Unique Code</Label>
              <Input
                id="p-code"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="SAP-IND"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-mode">Operating Mode</Label>
              <Select
                id="p-mode"
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value })}
              >
                <option value="PG">PG</option>
                <option value="PRIVATE_HOSTEL">Private Hostel</option>
                <option value="CO_LIVING">Co-Living</option>
                <option value="COLLEGE_HOSTEL">College Hostel</option>
                <option value="SCHOOL_BOARDING">School Boarding</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="p-addr">Street Address</Label>
              <Input
                id="p-addr"
                required
                value={form.addressLine}
                onChange={(e) => setForm({ ...form, addressLine: e.target.value })}
                placeholder="100ft Road, Indiranagar"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-city">City</Label>
              <Input
                id="p-city"
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Bengaluru"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-state">State</Label>
              <Input
                id="p-state"
                required
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                placeholder="Karnataka"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={saving}>
                Create Property
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(policyTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setPolicyTarget(null);
            setPolicyError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-primary" />
              Edit Policies · {policyTarget?.name}
            </DialogTitle>
            <DialogDescription>
              Increasing the manager approval threshold requires confirmation from a second approver.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={savePolicies} className="space-y-3 pt-2">
            {policyError && <Alert variant="destructive">{policyError}</Alert>}
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pol-notice">Notice Period (Days)</Label>
                <Input
                  id="pol-notice"
                  type="number"
                  min={0}
                  max={180}
                  required
                  value={policyNoticeDays}
                  onChange={(e) => setPolicyNoticeDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pol-late">Late Fee (INR)</Label>
                <Input
                  id="pol-late"
                  type="number"
                  min={0}
                  max={10000}
                  required
                  value={policyLateFeeRupees}
                  onChange={(e) => setPolicyLateFeeRupees(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pol-thresh">Approval Threshold (INR)</Label>
                <Input
                  id="pol-thresh"
                  type="number"
                  min={0}
                  max={50000}
                  required
                  value={policyThresholdRupees}
                  onChange={(e) => setPolicyThresholdRupees(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pol-reason">Change Reason (Activity Log)</Label>
              <Input
                id="pol-reason"
                placeholder="Reason for updating property policy or threshold"
                value={policyReason}
                onChange={(e) => setPolicyReason(e.target.value)}
              />
            </div>
            {policyTarget && (() => {
              const readyApproval = thresholdApprovals.find(
                (a) => a.targetEntityId === policyTarget.id && a.status === "APPROVED"
              );
              const pendingApproval = thresholdApprovals.find(
                (a) => a.targetEntityId === policyTarget.id && a.status === "PENDING"
              );
              if (readyApproval) {
                return (
                  <Alert>
                    Secondary approval granted to raise threshold to INR{" "}
                    {(readyApproval.amountPaise / 100).toLocaleString("en-IN")}. Click Save Policy Changes to apply it.
                  </Alert>
                );
              }
              if (pendingApproval) {
                return (
                  <Alert>
                    A request to raise threshold to INR{" "}
                    {(pendingApproval.amountPaise / 100).toLocaleString("en-IN")} is awaiting secondary approval in Finance → Expenses &amp; Approvals.
                  </Alert>
                );
              }
              return null;
            })()}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPolicyTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={saving}>
                Save Policy Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        title={`Archive ${archiveTarget?.name ?? "Property"}`}
        description="Active resident stays must be transferred or checked out first. Financial and occupancy history is always preserved."
        confirmLabel="Archive Property"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (archiveTarget) await archiveProp(archiveTarget.id, reason);
        }}
      />
    </div>
  );
}
