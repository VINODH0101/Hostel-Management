"use client";

import * as React from "react";
import {
  CheckSquare,
  QrCode,
  ShieldAlert,
  Utensils,
  Zap,
} from "lucide-react";
import { GatePassQr } from "@/components/gate-pass-qr";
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
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatDateIN, formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { hasPermission, type RoleType } from "@/lib/rbac/policies";
import { formatStatusLabel } from "@/lib/utils";

type OperationsTab = "utilities" | "leave" | "gate" | "mess" | "safeguarding";

function defaultTabForRole(role: string): OperationsTab {
  if (role === "SECURITY_STAFF") return "gate";
  if (role === "MESS_STAFF") return "mess";
  if (role === "MEDICAL_SAFEGUARDING_OFFICER") return "safeguarding";
  if (role === "WARDEN") return "leave";
  return "utilities";
}

export default function CampusAndGateOperationsPage() {
  const { toast } = useToast();
  const [role, setRole] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<OperationsTab>("utilities");
  const [loading, setLoading] = React.useState(true);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);

  const [properties, setProperties] = React.useState<
    Array<{ id: string; name: string; enabledModules: Record<string, boolean> }>
  >([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [rooms, setRooms] = React.useState<Array<{ id: string; roomNumber: string }>>([]);
  const [readings, setReadings] = React.useState<
    Array<{
      id: string;
      roomNumber: string;
      utilityType: string;
      billingPeriodKey: string;
      previousReading: number;
      currentReading: number;
      unitsConsumed: number;
      totalChargePaise: number;
    }>
  >([]);
  const [leavePasses, setLeavePasses] = React.useState<
    Array<{
      id: string;
      passCode: string;
      residentName: string;
      destination: string;
      status: string;
      plannedExitAt: string;
      expectedReturnAt: string;
    }>
  >([]);
  const [attendanceSessions, setAttendanceSessions] = React.useState<
    Array<{ id: string; sessionDate: string; sessionSlot: string; recordedAt?: string }>
  >([]);
  const [attendanceMarks, setAttendanceMarks] = React.useState<
    Array<{ id: string; sessionId: string; residentId: string; status: string }>
  >([]);
  const [visitors, setVisitors] = React.useState<
    Array<{
      id: string;
      visitorName: string;
      visitorPhone: string;
      purpose: string;
      status: string;
      entryAt: string | null;
    }>
  >([]);
  const [messSubs, setMessSubs] = React.useState<
    Array<{
      id: string;
      residentName: string;
      planName: string;
      allergyInstructions: string | null;
    }>
  >([]);
  const [safeguarding, setSafeguarding] = React.useState<
    Array<{
      id: string;
      caseType: string;
      severity: string;
      title: string;
      confidentialNotes: string;
      emergencyInstructions: string | null;
    }>
  >([]);
  const [residentsList, setResidentsList] = React.useState<
    Array<{ id: string; fullName: string }>
  >([]);

  const [meterForm, setMeterForm] = React.useState({
    roomId: "",
    billingPeriodKey: new Date().toISOString().slice(0, 7),
    previousReading: 1000,
    currentReading: 1120,
    isMeterReset: false,
    resetNote: "",
    rateRupees: "10",
  });
  const [attendanceForm, setAttendanceForm] = React.useState({
    sessionDate: new Date().toISOString().slice(0, 10),
    sessionSlot: "EVENING" as "MORNING" | "EVENING",
    residentId: "",
    status: "PRESENT" as "PRESENT" | "ABSENT" | "APPROVED_LEAVE",
  });
  const [gateCode, setGateCode] = React.useState("");
  const [visitorForm, setVisitorForm] = React.useState({
    visitorName: "",
    visitorPhone: "",
    purpose: "",
  });
  const [safeguardForm, setSafeguardForm] = React.useState({
    residentId: "",
    caseType: "MEDICAL_ALERT",
    severity: "HIGH",
    title: "",
    confidentialNotes: "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [meterFeedback, setMeterFeedback] = React.useState<FeedbackState>(null);
  const [attendanceFeedback, setAttendanceFeedback] =
    React.useState<FeedbackState>(null);
  const [leaveFeedback, setLeaveFeedback] = React.useState<FeedbackState>(null);
  const [gateFeedback, setGateFeedback] = React.useState<FeedbackState>(null);
  const [visitorFeedback, setVisitorFeedback] =
    React.useState<FeedbackState>(null);
  const [safeguardFeedback, setSafeguardFeedback] =
    React.useState<FeedbackState>(null);
  const [messMeta, setMessMeta] = React.useState<ServerPaginationMeta | null>(null);

  const loadData = React.useCallback(async (pid: string, activeRole: string, messBatch = 1) => {
    if (!pid) return;
    try {
      const qs = `?propertyId=${encodeURIComponent(pid)}`;

      const [rmRes, utRes, lpRes, attRes, visRes, messRes, resRes, sgRes] =
        await Promise.all([
          fetch(`/api/rooms${qs}`),
          fetch(`/api/utilities${qs}&limit=100`),
          fetch(`/api/leave-passes${qs}&limit=100`),
          fetch(`/api/attendance${qs}&limit=100`),
          fetch(`/api/visitors${qs}&openOnly=true&limit=100`),
          fetch(`/api/mess${qs}&limit=100&page=${messBatch}`),
          fetch(`/api/residents${qs}&limit=100`),
          activeRole === "MEDICAL_SAFEGUARDING_OFFICER"
            ? fetch(`/api/health-safeguarding${qs}&limit=100`)
            : Promise.resolve(null),
        ]);

      const [
        rmJson,
        utJson,
        lpJson,
        attJson,
        visJson,
        messJson,
        resJson,
        sgJson,
      ] = await Promise.all([
        rmRes.ok ? readJsonSafe<{ rooms?: typeof rooms }>(rmRes) : null,
        utRes.ok ? readJsonSafe<{ readings?: typeof readings }>(utRes) : null,
        lpRes.ok ? readJsonSafe<{ leavePasses?: typeof leavePasses }>(lpRes) : null,
        attRes.ok
          ? readJsonSafe<{
              sessions?: typeof attendanceSessions;
              marks?: typeof attendanceMarks;
            }>(attRes)
          : null,
        visRes.ok ? readJsonSafe<{ visitors?: typeof visitors }>(visRes) : null,
        messRes.ok
          ? readJsonSafe<{
              subscriptions?: typeof messSubs;
              pagination?: ServerPaginationMeta;
            }>(messRes)
          : null,
        resRes.ok
          ? readJsonSafe<{ residents?: typeof residentsList }>(resRes)
          : null,
        sgRes && sgRes.ok
          ? readJsonSafe<{ cases?: typeof safeguarding }>(sgRes)
          : null,
      ]);

      if (rmJson?.rooms) {
        setRooms(rmJson.rooms);
        if (rmJson.rooms.length > 0) {
          setMeterForm((m) => (m.roomId ? m : { ...m, roomId: rmJson.rooms![0]!.id }));
        }
      }
      if (utJson?.readings) setReadings(utJson.readings);
      if (lpJson?.leavePasses) setLeavePasses(lpJson.leavePasses);
      if (attJson) {
        setAttendanceSessions(attJson.sessions ?? []);
        setAttendanceMarks(attJson.marks ?? []);
      }
      if (visJson?.visitors) setVisitors(visJson.visitors);
      if (messJson?.subscriptions) {
        setMessSubs(messJson.subscriptions);
        setMessMeta(messJson.pagination ?? null);
      }
      if (resJson?.residents) {
        const rList = resJson.residents;
        setResidentsList(rList);
        if (rList.length > 0) {
          setSafeguardForm((s) => (s.residentId ? s : { ...s, residentId: rList[0]!.id }));
          setAttendanceForm((a) => (a.residentId ? a : { ...a, residentId: rList[0]!.id }));
        }
      }
      if (sgJson?.cases) setSafeguarding(sgJson.cases);
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load operations data"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [meRes, propRes] = await Promise.all([
          fetch("/api/auth/me"),
          fetch("/api/properties"),
        ]);
        if (!active) return;

        let activeRole = "";
        if (meRes.ok) {
          const meJson = await readJsonSafe<{ user?: { activeRole?: string } }>(meRes);
          activeRole = meJson?.user?.activeRole ?? "";
          setRole(activeRole);
          setActiveTab(defaultTabForRole(activeRole));
        }
        if (propRes.ok) {
          const pJson = await readJsonSafe<{ properties?: typeof properties }>(propRes);
          const list = pJson?.properties ?? [];
          setProperties(list);
          if (list.length > 0) {
            setPropertyId(list[0]!.id);
            await loadData(list[0]!.id, activeRole);
          }
        }
      } catch {
        if (active) setError("Unable to load campus operations workspace.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadData]);

  async function submitMeter(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("meter");
    setMeterFeedback(null);
    try {
      const res = await fetch("/api/utilities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          roomId: meterForm.roomId,
          utilityType: "ELECTRICITY",
          billingPeriodKey: meterForm.billingPeriodKey,
          previousReading: Number(meterForm.previousReading),
          currentReading: Number(meterForm.currentReading),
          isMeterReset: meterForm.isMeterReset,
          resetNote: meterForm.resetNote || undefined,
          ratePerUnitPaise: rupeesToPaise(meterForm.rateRupees),
        }),
      });
      const json = await readJsonSafe<{
        reading?: { unitsConsumed: number; totalChargePaise: number };
        allocations?: unknown[];
      }>(res);
      if (!res.ok || !json?.reading) {
        const msg = formatApiErrorMessage(json, "Meter bill failed");
        setMeterFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not save meter reading", description: msg });
        return;
      }
      const okMsg = `Meter billed ${json.reading.unitsConsumed} units (${formatINR(json.reading.totalChargePaise)}) split across ${json.allocations?.length ?? 0} resident(s).`;
      setMeterFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: "Utility reading billed", description: okMsg });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Meter billing failed");
      setMeterFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Meter billing failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function submitAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!attendanceForm.residentId) {
      setAttendanceFeedback({
        type: "error",
        text: "Select a resident before recording attendance.",
      });
      return;
    }
    setBusyAction("attendance");
    setAttendanceFeedback(null);
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          sessionDate: attendanceForm.sessionDate,
          sessionSlot: attendanceForm.sessionSlot,
          marks: [
            {
              residentId: attendanceForm.residentId,
              status: attendanceForm.status,
            },
          ],
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not save roll call");
        setAttendanceFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Attendance failed", description: msg });
        return;
      }
      setAttendanceFeedback({ type: "success", text: "Roll call mark recorded." });
      toast({ variant: "success", title: "Attendance recorded" });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not save roll call");
      setAttendanceFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Attendance failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function decideLeave(id: string, decision: "APPROVE" | "REJECT" | "REVOKE") {
    setBusyAction(`leave:${id}`);
    setLeaveFeedback(null);
    try {
      const res = await fetch(`/api/leave-passes/${id}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: "WARDEN", decision }),
      });
      const json = await readJsonSafe<{ pass?: { status: string } }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Leave action failed");
        setLeaveFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Leave update failed", description: msg });
        return;
      }
      const nextStatus = formatStatusLabel(json?.pass?.status ?? decision);
      const okMsg = `Leave pass updated to ${nextStatus}.`;
      setLeaveFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: `Leave pass ${nextStatus}` });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Leave action failed");
      setLeaveFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Leave update failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function scanGate(action: "EXIT" | "RETURN") {
    if (!gateCode.trim()) {
      setGateFeedback({
        type: "error",
        text: "Enter a pass code to verify at the gate.",
      });
      return;
    }
    setBusyAction(`gate:${action}`);
    setGateFeedback(null);
    try {
      const res = await fetch("/api/gate/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passCode: gateCode.trim(), action }),
      });
      const json = await readJsonSafe<{
        leavePass?: { passCode: string; status: string };
      }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Gate scan rejected");
        setGateFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Gate scan rejected", description: msg });
        return;
      }
      const okMsg = `Pass ${json?.leavePass?.passCode ?? gateCode}: ${action} verified (${formatStatusLabel(json?.leavePass?.status ?? action)}).`;
      setGateFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: okMsg });
      setGateCode("");
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Gate scan failed");
      setGateFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Gate scan failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function checkInVisitor(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("visitor-in");
    setVisitorFeedback(null);
    try {
      const res = await fetch("/api/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, ...visitorForm, action: "CHECK_IN" }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Visitor check-in failed");
        setVisitorFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Visitor entry blocked", description: msg });
        return;
      }
      setVisitorForm({ visitorName: "", visitorPhone: "", purpose: "" });
      setVisitorFeedback({ type: "success", text: "Visitor checked in at gate desk." });
      toast({ variant: "success", title: "Visitor checked in" });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Visitor check-in failed");
      setVisitorFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Visitor check-in failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function checkOutVisitor(id: string) {
    setBusyAction(`visitor-out:${id}`);
    setVisitorFeedback(null);
    try {
      const res = await fetch("/api/visitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          visitorName: "Exit",
          visitorPhone: "00000000",
          purpose: "Exit",
          action: "CHECK_OUT",
          visitorLogId: id,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Visitor check-out failed");
        setVisitorFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Visitor check-out failed", description: msg });
        return;
      }
      setVisitorFeedback({ type: "info", text: "Visitor exit logged." });
      toast({ variant: "info", title: "Visitor exit logged" });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Visitor check-out failed");
      setVisitorFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Visitor check-out failed", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  async function addSafeguardingCase(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("safeguard");
    setSafeguardFeedback(null);
    try {
      const res = await fetch("/api/health-safeguarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, ...safeguardForm }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Failed to save restricted record");
        setSafeguardFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Record not saved", description: msg });
        return;
      }
      setSafeguardForm((s) => ({ ...s, title: "", confidentialNotes: "" }));
      setSafeguardFeedback({
        type: "success",
        text: "Confidential record created and audited.",
      });
      toast({ variant: "success", title: "Private safeguarding case logged" });
      await loadData(propertyId, role);
    } catch (err) {
      const msg = toErrorMessage(err, "Failed to save restricted record");
      setSafeguardFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Record not saved", description: msg });
    } finally {
      setBusyAction(null);
    }
  }

  const typedRole = (role || "WARDEN") as RoleType;
  const canUtilities = hasPermission(typedRole, "utility:manage");
  const canLeaveAndAttendance =
    hasPermission(typedRole, "attendance:manage") ||
    hasPermission(typedRole, "leave:approve_warden");
  const canGateOrVisitors =
    hasPermission(typedRole, "gate:verify") ||
    hasPermission(typedRole, "visitor:manage");
  const canMess = hasPermission(typedRole, "mess:manage");
  const canSafeguarding = role === "MEDICAL_SAFEGUARDING_OFFICER";

  const residentMap = new Map(residentsList.map((r) => [r.id, r.fullName]));
  const approvedPasses = leavePasses.filter((lp) => lp.status === "APPROVED");

  const readingsPager = usePagination(readings, 8);
  const sessionsPager = usePagination(attendanceSessions, 5);
  const leavePassesPager = usePagination(leavePasses, 6);
  const visitorsPager = usePagination(visitors, 8);
  const messPager = usePagination(messSubs, 10);
  const safeguardPager = usePagination(safeguarding, 6);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Campus, Gate, Utilities & Mess"
        description="Tools for attendance roll call, QR gate passes, visitors, utility splits, and mess allergies scoped by role."
        actions={
          properties.length > 0 ? (
            <Select
              aria-label="Select property"
              className="h-9 w-full sm:w-64 text-xs"
              value={propertyId}
              onChange={(e) => {
                setPropertyId(e.target.value);
                void loadData(e.target.value, role);
              }}
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          ) : null
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading ? (
        <CardGridSkeleton count={4} />
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as OperationsTab)}
        >
          <TabsList>
            {canUtilities && <TabsTrigger value="utilities">Utility Bills</TabsTrigger>}
            {canLeaveAndAttendance && (
              <TabsTrigger value="leave">Leave &amp; Roll Call</TabsTrigger>
            )}
            {canGateOrVisitors && (
              <TabsTrigger value="gate">Gate Pass &amp; Visitors</TabsTrigger>
            )}
            {canMess && <TabsTrigger value="mess">Mess &amp; Allergies</TabsTrigger>}
            {canSafeguarding && (
              <TabsTrigger value="safeguarding">
                Private Health &amp; Safeguarding
              </TabsTrigger>
            )}
          </TabsList>

          {canUtilities && (
            <TabsContent value="utilities" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Zap className="h-4 w-4 text-primary" /> Record Electricity Use &amp; Split Fairly
                  </CardTitle>
                  <CardDescription>
                    A lower reading is only accepted when a meter reset has been noted.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ActionFeedback
                    feedback={meterFeedback}
                    onDismiss={() => setMeterFeedback(null)}
                  />
                  <form onSubmit={submitMeter} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                    <div className="space-y-1.5">
                      <Label>Room</Label>
                      <Select
                        value={meterForm.roomId}
                        onChange={(e) => setMeterForm({ ...meterForm, roomId: e.target.value })}
                      >
                        {rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            Room {r.roomNumber}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Previous Reading</Label>
                      <Input
                        type="number"
                        value={meterForm.previousReading}
                        onChange={(e) =>
                          setMeterForm({ ...meterForm, previousReading: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Current Reading</Label>
                      <Input
                        type="number"
                        value={meterForm.currentReading}
                        onChange={(e) =>
                          setMeterForm({ ...meterForm, currentReading: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Rate / Unit (INR)</Label>
                      <Input
                        value={meterForm.rateRupees}
                        onChange={(e) =>
                          setMeterForm({ ...meterForm, rateRupees: e.target.value })
                        }
                      />
                    </div>
                    <label className="sm:col-span-2 flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={meterForm.isMeterReset}
                        onChange={(e) =>
                          setMeterForm({ ...meterForm, isMeterReset: e.target.checked })
                        }
                      />
                      Meter was reset or replaced (note required)
                    </label>
                    {meterForm.isMeterReset && (
                      <Input
                        placeholder="Reason for meter reset"
                        value={meterForm.resetNote}
                        onChange={(e) =>
                          setMeterForm({ ...meterForm, resetNote: e.target.value })
                        }
                      />
                    )}
                    <Button type="submit" isLoading={busyAction === "meter"} disabled={!meterForm.roomId}>
                      Bill &amp; Split Among Residents
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <div className="space-y-2 text-xs">
                {readings.length === 0 ? (
                  <EmptyState
                    icon={Zap}
                    title="No meter bills recorded yet"
                    description="Submit a room's previous & current electricity reading above to generate resident splits."
                  />
                ) : (
                  <>
                  {readingsPager.pagedItems.map((r) => (
                    <div key={r.id} className="flex justify-between rounded-xl border p-3 bg-card">
                      <span>
                        Room {r.roomNumber} ({r.billingPeriodKey}): {r.previousReading} &rarr;{" "}
                        {r.currentReading} ({r.unitsConsumed} units)
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatINR(r.totalChargePaise)}
                      </span>
                    </div>
                  ))}
                  <PaginationControls
                    page={readingsPager.page}
                    totalPages={readingsPager.totalPages}
                    totalItems={readingsPager.totalItems}
                    pageSize={readingsPager.pageSize}
                    onPageChange={readingsPager.setPage}
                    onPageSizeChange={readingsPager.setPageSize}
                    pageSizeOptions={[5, 8, 15, 25]}
                    itemLabel="meter readings"
                  />
                  </>
                )}
              </div>
            </TabsContent>
          )}

          {canLeaveAndAttendance && (
            <TabsContent value="leave" className="space-y-5">
              {/* Attendance Roll Call Card */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CheckSquare className="h-4 w-4 text-primary" /> Evening &amp; Morning Roll Call
                  </CardTitle>
                  <CardDescription>
                    Record attendance marks per session. Leave passes automatically appear below for warden sign-off.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ActionFeedback
                    feedback={attendanceFeedback}
                    onDismiss={() => setAttendanceFeedback(null)}
                  />
                  <form onSubmit={submitAttendance} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
                    <div className="space-y-1.5">
                      <Label>Date</Label>
                      <Input
                        type="date"
                        required
                        value={attendanceForm.sessionDate}
                        onChange={(e) =>
                          setAttendanceForm({ ...attendanceForm, sessionDate: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Slot</Label>
                      <Select
                        value={attendanceForm.sessionSlot}
                        onChange={(e) =>
                          setAttendanceForm({
                            ...attendanceForm,
                            sessionSlot: e.target.value as "MORNING" | "EVENING",
                          })
                        }
                      >
                        <option value="MORNING">Morning Roll Call</option>
                        <option value="EVENING">Evening Roll Call</option>
                      </Select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Resident</Label>
                      <Select
                        value={attendanceForm.residentId}
                        onChange={(e) =>
                          setAttendanceForm({ ...attendanceForm, residentId: e.target.value })
                        }
                      >
                        {residentsList.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.fullName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Status</Label>
                      <Select
                        value={attendanceForm.status}
                        onChange={(e) =>
                          setAttendanceForm({
                            ...attendanceForm,
                            status: e.target.value as "PRESENT" | "ABSENT" | "APPROVED_LEAVE",
                          })
                        }
                      >
                        <option value="PRESENT">Present</option>
                        <option value="ABSENT">Absent</option>
                        <option value="APPROVED_LEAVE">Approved Leave</option>
                      </Select>
                    </div>
                    <Button
                      type="submit"
                      isLoading={busyAction === "attendance"}
                      disabled={!attendanceForm.residentId}
                      className="sm:col-span-2 lg:col-span-5 sm:w-fit"
                    >
                      Save Roll Call Mark
                    </Button>
                  </form>

                  {attendanceSessions.length > 0 && (
                    <div className="space-y-2 text-xs pt-2 border-t border-border/75">
                      <p className="font-semibold text-muted-foreground">Roll Call Sessions</p>
                      {sessionsPager.pagedItems.map((s) => {
                        const sessionMarks = attendanceMarks.filter((m) => m.sessionId === s.id);
                        return (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                          >
                            <span className="font-medium">
                              {formatDateIN(s.sessionDate)} · {formatStatusLabel(s.sessionSlot)}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {sessionMarks.map((m) => (
                                <Badge
                                  key={m.id}
                                  variant={
                                    m.status === "PRESENT"
                                      ? "vacant"
                                      : m.status === "ABSENT"
                                        ? "maintenance"
                                        : "reserved"
                                  }
                                >
                                  {residentMap.get(m.residentId) ?? "Resident"}:{" "}
                                  {formatStatusLabel(m.status)}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                      <PaginationControls
                        page={sessionsPager.page}
                        totalPages={sessionsPager.totalPages}
                        totalItems={sessionsPager.totalItems}
                        pageSize={sessionsPager.pageSize}
                        onPageChange={sessionsPager.setPage}
                        onPageSizeChange={sessionsPager.setPageSize}
                        pageSizeOptions={[5, 10, 20]}
                        itemLabel="sessions"
                      />
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Leave Pass Approvals */}
              <ActionFeedback
                feedback={leaveFeedback}
                onDismiss={() => setLeaveFeedback(null)}
              />
              {leavePasses.length === 0 ? (
                <EmptyState
                  icon={QrCode}
                  title="No leave passes yet"
                  description="Resident leave requests (and minor guardian approvals) appear here for warden QR issuance."
                />
              ) : (
                <>
                {leavePassesPager.pagedItems.map((lp) => (
                  <Card key={lp.id}>
                    <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-sm">
                          {lp.residentName} · <span className="font-mono">{lp.passCode}</span>
                        </p>
                        <p className="text-muted-foreground">
                          {lp.destination} · Return {formatDateTimeIN(lp.expectedReturnAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="occupied">{formatStatusLabel(lp.status)}</Badge>
                        {lp.status === "PENDING_WARDEN" && (
                          <>
                            <Button
                              size="sm"
                              isLoading={busyAction === `leave:${lp.id}`}
                              disabled={Boolean(busyAction)}
                              onClick={() => void decideLeave(lp.id, "APPROVE")}
                            >
                              Approve &amp; Issue QR
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={Boolean(busyAction)}
                              onClick={() => void decideLeave(lp.id, "REJECT")}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                        {lp.status === "APPROVED" && (
                          <>
                            <GatePassQr passCode={lp.passCode} id={lp.id} />
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={busyAction === `leave:${lp.id}`}
                              disabled={Boolean(busyAction)}
                              onClick={() => void decideLeave(lp.id, "REVOKE")}
                            >
                              Cancel Pass
                            </Button>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls
                  page={leavePassesPager.page}
                  totalPages={leavePassesPager.totalPages}
                  totalItems={leavePassesPager.totalItems}
                  pageSize={leavePassesPager.pageSize}
                  onPageChange={leavePassesPager.setPage}
                  onPageSizeChange={leavePassesPager.setPageSize}
                  pageSizeOptions={[5, 6, 12, 24]}
                  itemLabel="leave passes"
                />
                </>
              )}
            </TabsContent>
          )}

          {canGateOrVisitors && (
            <TabsContent value="gate" className="space-y-5">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <QrCode className="h-4 w-4 text-primary" /> Gate Pass Check
                  </CardTitle>
                  <CardDescription>
                    Enter or scan a pass code to record physical exit or campus return.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <ActionFeedback
                    feedback={gateFeedback}
                    onDismiss={() => setGateFeedback(null)}
                  />
                  <div className="flex flex-wrap gap-2 items-center">
                    <Input
                      className="max-w-xs font-mono"
                      value={gateCode}
                      onChange={(e) => setGateCode(e.target.value)}
                      placeholder="PASS-XXXX"
                    />
                    <Button
                      isLoading={busyAction === "gate:EXIT"}
                      disabled={Boolean(busyAction)}
                      onClick={() => void scanGate("EXIT")}
                    >
                      Verify Exit
                    </Button>
                    <Button
                      variant="outline"
                      isLoading={busyAction === "gate:RETURN"}
                      disabled={Boolean(busyAction)}
                      onClick={() => void scanGate("RETURN")}
                    >
                      Log Return
                    </Button>
                  </div>
                  {approvedPasses.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-muted-foreground">Active passes:</span>
                      {approvedPasses.slice(0, 4).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setGateCode(p.passCode)}
                          className="rounded-full border px-2.5 py-0.5 font-mono text-[11px] hover:border-primary/50 hover:text-primary cursor-pointer"
                        >
                          {p.passCode} ({p.residentName})
                        </button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Visitor Desk (Open Visits)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ActionFeedback
                    feedback={visitorFeedback}
                    onDismiss={() => setVisitorFeedback(null)}
                  />
                  <form onSubmit={checkInVisitor} className="grid sm:grid-cols-4 gap-2">
                    <Input
                      required
                      minLength={2}
                      placeholder="Visitor Name"
                      value={visitorForm.visitorName}
                      onChange={(e) =>
                        setVisitorForm({ ...visitorForm, visitorName: e.target.value })
                      }
                    />
                    <Input
                      required
                      minLength={8}
                      maxLength={15}
                      placeholder="Phone (8-15 digits)"
                      value={visitorForm.visitorPhone}
                      onChange={(e) =>
                        setVisitorForm({ ...visitorForm, visitorPhone: e.target.value })
                      }
                    />
                    <Input
                      required
                      minLength={2}
                      placeholder="Purpose"
                      value={visitorForm.purpose}
                      onChange={(e) =>
                        setVisitorForm({ ...visitorForm, purpose: e.target.value })
                      }
                    />
                    <Button type="submit" isLoading={busyAction === "visitor-in"}>
                      Log Gate Entry
                    </Button>
                  </form>
                  <div className="space-y-2 text-xs">
                    {visitors.length === 0 ? (
                      <p className="text-muted-foreground">No visitors currently inside campus.</p>
                    ) : (
                      <>
                      {visitorsPager.pagedItems.map((v) => (
                        <div
                          key={v.id}
                          className="flex items-center justify-between rounded-lg border p-2.5"
                        >
                          <span>
                            <strong>{v.visitorName}</strong> ({v.visitorPhone}) · {v.purpose}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            isLoading={busyAction === `visitor-out:${v.id}`}
                            disabled={Boolean(busyAction)}
                            onClick={() => void checkOutVisitor(v.id)}
                          >
                            Mark Exit
                          </Button>
                        </div>
                      ))}
                      <PaginationControls
                        page={visitorsPager.page}
                        totalPages={visitorsPager.totalPages}
                        totalItems={visitorsPager.totalItems}
                        pageSize={visitorsPager.pageSize}
                        onPageChange={visitorsPager.setPage}
                        onPageSizeChange={visitorsPager.setPageSize}
                        pageSizeOptions={[5, 8, 15, 25]}
                        itemLabel="visitors"
                      />
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          )}

          {canMess && (
            <TabsContent value="mess" className="space-y-3">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Utensils className="h-4 w-4 text-primary" /> Dietary &amp; Allergy Instructions
                  </CardTitle>
                  <CardDescription>
                    Mess staff only see allergy needs, not financial or identity details.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {messSubs.length === 0 ? (
                    <EmptyState
                      icon={Utensils}
                      title="No mess subscriptions recorded"
                      description="Active resident meal plans and food allergy flags will appear here."
                    />
                  ) : (
                    <>
                    {messPager.pagedItems.map((m) => (
                      <div key={m.id} className="flex justify-between rounded-xl border p-3">
                        <div>
                          <p className="font-semibold">{m.residentName}</p>
                          <p className="text-muted-foreground">{m.planName}</p>
                        </div>
                        <Badge variant={m.allergyInstructions ? "maintenance" : "secondary"}>
                          {m.allergyInstructions ?? "No allergies recorded"}
                        </Badge>
                      </div>
                    ))}
                    <PaginationControls
                      page={messPager.page}
                      totalPages={messPager.totalPages}
                      totalItems={messPager.totalItems}
                      pageSize={messPager.pageSize}
                      onPageChange={messPager.setPage}
                      onPageSizeChange={messPager.setPageSize}
                      itemLabel="meal records"
                      serverPagination={messMeta}
                      onServerPageChange={(nextBatch) =>
                        void loadData(propertyId, role, nextBatch)
                      }
                    />
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          )}

          {canSafeguarding && (
            <TabsContent value="safeguarding" className="space-y-4">
              <Alert variant="warning" title="Private Health Records">
                Hostel owners and general staff cannot access these records. Every view and entry is recorded in the access history.
              </Alert>
              <Card>
                <CardContent className="pt-5 space-y-4">
                  <ActionFeedback
                    feedback={safeguardFeedback}
                    onDismiss={() => setSafeguardFeedback(null)}
                  />
                  <form onSubmit={addSafeguardingCase} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                    <div className="space-y-1.5">
                      <Label>Resident</Label>
                      <Select
                        value={safeguardForm.residentId}
                        onChange={(e) =>
                          setSafeguardForm({ ...safeguardForm, residentId: e.target.value })
                        }
                      >
                        {residentsList.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.fullName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Case Title</Label>
                      <Input
                        required
                        minLength={3}
                        placeholder="Case Title"
                        value={safeguardForm.title}
                        onChange={(e) =>
                          setSafeguardForm({ ...safeguardForm, title: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Confidential Notes</Label>
                      <Input
                        required
                        minLength={3}
                        placeholder="Confidential Notes"
                        value={safeguardForm.confidentialNotes}
                        onChange={(e) =>
                          setSafeguardForm({
                            ...safeguardForm,
                            confidentialNotes: e.target.value,
                          })
                        }
                      />
                    </div>
                    <Button
                      type="submit"
                      isLoading={busyAction === "safeguard"}
                      disabled={!safeguardForm.residentId}
                    >
                      Save Private Case
                    </Button>
                  </form>
                </CardContent>
              </Card>
              {safeguardPager.pagedItems.map((c) => (
                <Card key={c.id}>
                  <CardContent className="p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 text-destructive" />
                        {c.title}
                      </span>
                      <Badge variant="maintenance">{formatStatusLabel(c.severity)}</Badge>
                    </div>
                    <p>{c.confidentialNotes}</p>
                  </CardContent>
                </Card>
              ))}
              <PaginationControls
                page={safeguardPager.page}
                totalPages={safeguardPager.totalPages}
                totalItems={safeguardPager.totalItems}
                pageSize={safeguardPager.pageSize}
                onPageChange={safeguardPager.setPage}
                onPageSizeChange={safeguardPager.setPageSize}
                pageSizeOptions={[5, 6, 12]}
                itemLabel="cases"
              />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
