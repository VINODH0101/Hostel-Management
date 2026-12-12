"use client";

import * as React from "react";
import { QrCode, ShieldAlert, Utensils, Zap } from "lucide-react";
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
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTimeIN } from "@/lib/date";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function CampusAndGateOperationsPage() {
  const [role, setRole] = React.useState("");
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
  const [gateCode, setGateCode] = React.useState("PASS-DEMO01");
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
  const [message, setMessage] = React.useState<string | null>(null);

  const loadData = React.useCallback(async (pid: string, activeRole: string) => {
    if (!pid) return;
    const qs = `?propertyId=${encodeURIComponent(pid)}`;

    const [rmRes, utRes, lpRes, visRes, messRes, resRes] = await Promise.all([
      fetch(`/api/rooms${qs}`),
      fetch(`/api/utilities${qs}`),
      fetch(`/api/leave-passes${qs}`),
      fetch(`/api/visitors${qs}&openOnly=true`),
      fetch(`/api/mess${qs}`),
      fetch(`/api/residents${qs}`),
    ]);

    if (rmRes.ok) {
      const rmJson = await rmRes.json();
      setRooms(rmJson.rooms ?? []);
      if (rmJson.rooms?.length > 0 && !meterForm.roomId) {
        setMeterForm((m) => ({ ...m, roomId: rmJson.rooms[0].id }));
      }
    }
    if (utRes.ok) setReadings((await utRes.json()).readings ?? []);
    if (lpRes.ok) setLeavePasses((await lpRes.json()).leavePasses ?? []);
    if (visRes.ok) setVisitors((await visRes.json()).visitors ?? []);
    if (messRes.ok) setMessSubs((await messRes.json()).subscriptions ?? []);
    if (resRes.ok) {
      const rList = (await resRes.json()).residents ?? [];
      setResidentsList(rList);
      if (rList.length > 0 && !safeguardForm.residentId) {
        setSafeguardForm((s) => ({ ...s, residentId: rList[0].id }));
      }
    }

    if (activeRole === "MEDICAL_SAFEGUARDING_OFFICER") {
      const sgRes = await fetch(`/api/health-safeguarding${qs}`);
      if (sgRes.ok) setSafeguarding((await sgRes.json()).cases ?? []);
    }
  }, [meterForm.roomId, safeguardForm.residentId]);

  React.useEffect(() => {
    (async () => {
      const [meRes, propRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/properties"),
      ]);
      let activeRole = "";
      if (meRes.ok) {
        activeRole = (await meRes.json()).user?.activeRole ?? "";
        setRole(activeRole);
      }
      if (propRes.ok) {
        const list = (await propRes.json()).properties ?? [];
        setProperties(list);
        if (list.length > 0) {
          setPropertyId(list[0].id);
          await loadData(list[0].id, activeRole);
        }
      }
    })();
  }, [loadData]);

  async function submitMeter(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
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
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Meter bill failed");
      return;
    }
    setMessage(
      `Meter billed ${json.reading.unitsConsumed} units (${formatINR(json.reading.totalChargePaise)}) split across ${json.allocations.length} resident(s).`
    );
    await loadData(propertyId, role);
  }

  async function decideLeave(id: string, decision: "APPROVE" | "REJECT" | "REVOKE") {
    setError(null);
    const res = await fetch(`/api/leave-passes/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: "WARDEN", decision }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Leave action failed");
      return;
    }
    setMessage(`Leave pass updated to ${formatStatusLabel(json.pass.status)}.`);
    await loadData(propertyId, role);
  }

  async function scanGate(action: "EXIT" | "RETURN") {
    setError(null);
    const res = await fetch("/api/gate/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passCode: gateCode, action }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Gate scan rejected");
      return;
    }
    setMessage(
      `Pass ${json.leavePass.passCode}: ${action} verified (${formatStatusLabel(json.leavePass.status)}).`
    );
    await loadData(propertyId, role);
  }

  async function checkInVisitor(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/visitors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, ...visitorForm, action: "CHECK_IN" }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Visitor check-in failed");
      return;
    }
    setVisitorForm({ visitorName: "", visitorPhone: "", purpose: "" });
    setMessage("Visitor checked in at gate desk.");
    await loadData(propertyId, role);
  }

  async function checkOutVisitor(id: string) {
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
    if (res.ok) await loadData(propertyId, role);
  }

  async function addSafeguardingCase(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/health-safeguarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, ...safeguardForm }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Failed to save restricted record");
      return;
    }
    setSafeguardForm((s) => ({ ...s, title: "", confidentialNotes: "" }));
    setMessage("Confidential record created and audited.");
    await loadData(propertyId, role);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Campus, Gate, Utilities & Mess
          </h1>
          <p className="text-sm text-muted-foreground">
            Tools for the gate, utilities, and mess, matched to the enabled features for each property and staff access.
          </p>
        </div>
        {properties.length > 0 && (
          <Select
            className="w-60 h-9 text-xs"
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
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      <Tabs defaultValue={role === "SECURITY_STAFF" ? "gate" : role === "MESS_STAFF" ? "mess" : "utilities"}>
        <TabsList>
          <TabsTrigger value="utilities">Utility Bills</TabsTrigger>
          <TabsTrigger value="leave">Leave & Roll Call</TabsTrigger>
          <TabsTrigger value="gate">Gate Pass & Visitors</TabsTrigger>
          <TabsTrigger value="mess">Mess & Allergies</TabsTrigger>
          {role === "MEDICAL_SAFEGUARDING_OFFICER" && (
            <TabsTrigger value="safeguarding">Private Health & Safeguarding</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="utilities" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Zap className="h-4 w-4 text-primary" /> Record Electricity Use & Split Fairly
              </CardTitle>
              <CardDescription>
                A lower reading is only accepted when a meter reset has been noted.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitMeter} className="grid sm:grid-cols-4 gap-3 items-end">
                <div className="space-y-1">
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
                <div className="space-y-1">
                  <Label>Previous Reading</Label>
                  <Input
                    type="number"
                    value={meterForm.previousReading}
                    onChange={(e) =>
                      setMeterForm({ ...meterForm, previousReading: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Current Reading</Label>
                  <Input
                    type="number"
                    value={meterForm.currentReading}
                    onChange={(e) =>
                      setMeterForm({ ...meterForm, currentReading: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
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
                <Button type="submit">Bill & Split Among Residents</Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2 text-xs">
            {readings.map((r) => (
              <div key={r.id} className="flex justify-between rounded border p-3 bg-card">
                <span>
                  Room {r.roomNumber} ({r.billingPeriodKey}): {r.previousReading} &rarr;{" "}
                  {r.currentReading} ({r.unitsConsumed} units)
                </span>
                <span className="font-semibold">{formatINR(r.totalChargePaise)}</span>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="leave" className="space-y-4">
          {leavePasses.length === 0 ? (
            <p className="text-sm text-muted-foreground">No leave passes visible.</p>
          ) : (
            leavePasses.map((lp) => (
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
                  <div className="flex items-center gap-2">
                    <Badge variant="occupied">{formatStatusLabel(lp.status)}</Badge>
                    {lp.status === "PENDING_WARDEN" && (
                      <>
                        <Button size="sm" onClick={() => void decideLeave(lp.id, "APPROVE")}>
                          Approve & Issue QR
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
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
                          onClick={() => void decideLeave(lp.id, "REVOKE")}
                        >
                          Cancel Pass
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="gate" className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="h-4 w-4 text-primary" /> Gate Pass Check
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2 items-center">
              <Input
                className="max-w-xs font-mono"
                value={gateCode}
                onChange={(e) => setGateCode(e.target.value)}
                placeholder="PASS-XXXX"
              />
              <Button onClick={() => void scanGate("EXIT")}>Verify Exit</Button>
              <Button variant="outline" onClick={() => void scanGate("RETURN")}>
                Log Return
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Visitor Desk (Open Visits)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={checkInVisitor} className="grid sm:grid-cols-4 gap-2">
                <Input
                  required
                  placeholder="Visitor Name"
                  value={visitorForm.visitorName}
                  onChange={(e) =>
                    setVisitorForm({ ...visitorForm, visitorName: e.target.value })
                  }
                />
                <Input
                  required
                  placeholder="Phone"
                  value={visitorForm.visitorPhone}
                  onChange={(e) =>
                    setVisitorForm({ ...visitorForm, visitorPhone: e.target.value })
                  }
                />
                <Input
                  required
                  placeholder="Purpose"
                  value={visitorForm.purpose}
                  onChange={(e) =>
                    setVisitorForm({ ...visitorForm, purpose: e.target.value })
                  }
                />
                <Button type="submit">Log Gate Entry</Button>
              </form>
              <div className="space-y-2 text-xs">
                {visitors.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded border p-2.5"
                  >
                    <span>
                      <strong>{v.visitorName}</strong> ({v.visitorPhone}) · {v.purpose}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void checkOutVisitor(v.id)}
                    >
                      Mark Exit
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mess" className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Utensils className="h-4 w-4 text-primary" /> Dietary & Allergy Instructions
              </CardTitle>
              <CardDescription>
                Mess staff only see allergy needs, not financial or identity details.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {messSubs.map((m) => (
                <div key={m.id} className="flex justify-between rounded border p-3">
                  <div>
                    <p className="font-semibold">{m.residentName}</p>
                    <p className="text-muted-foreground">{m.planName}</p>
                  </div>
                  <Badge variant={m.allergyInstructions ? "maintenance" : "secondary"}>
                    {m.allergyInstructions ?? "No allergies recorded"}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {role === "MEDICAL_SAFEGUARDING_OFFICER" && (
          <TabsContent value="safeguarding" className="space-y-4">
            <Alert variant="warning" title="Private Health Records">
              Hostel owners and general staff cannot access these records. Every view and entry is recorded in the access history.
            </Alert>
            <Card>
              <CardContent className="pt-5">
                <form onSubmit={addSafeguardingCase} className="grid sm:grid-cols-3 gap-3 items-end">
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
                  <Input
                    required
                    placeholder="Case Title"
                    value={safeguardForm.title}
                    onChange={(e) =>
                      setSafeguardForm({ ...safeguardForm, title: e.target.value })
                    }
                  />
                  <Input
                    required
                    placeholder="Confidential Notes"
                    value={safeguardForm.confidentialNotes}
                    onChange={(e) =>
                      setSafeguardForm({
                        ...safeguardForm,
                        confidentialNotes: e.target.value,
                      })
                    }
                  />
                  <Button type="submit">Save Private Case</Button>
                </form>
              </CardContent>
            </Card>
            {safeguarding.map((c) => (
              <Card key={c.id}>
                <CardContent className="p-4 text-xs space-y-1">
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
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
