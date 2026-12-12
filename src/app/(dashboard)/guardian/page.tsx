"use client";

import * as React from "react";
import { ShieldCheck } from "lucide-react";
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
import { formatDateTimeIN } from "@/lib/date";
import { formatStatusLabel } from "@/lib/utils";

export default function GuardianPortalPage() {
  const [wards, setWards] = React.useState<
    Array<{ linkId: string; residentId: string; residentName: string; relationship: string; isMinor: boolean }>
  >([]);
  const [passes, setPasses] = React.useState<
    Array<{
      id: string;
      passCode: string;
      residentName: string;
      destination: string;
      reason: string;
      plannedExitAt: string;
      expectedReturnAt: string;
      status: string;
    }>
  >([]);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [wRes, pRes] = await Promise.all([
      fetch("/api/guardians"),
      fetch("/api/leave-passes"),
    ]);
    if (wRes.ok) setWards((await wRes.json()).wards ?? []);
    if (pRes.ok) setPasses((await pRes.json()).leavePasses ?? []);
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/guardians"), fetch("/api/leave-passes")]).then(
      async ([wRes, pRes]) => {
        if (!active) return;
        if (wRes.ok) setWards((await wRes.json()).wards ?? []);
        if (pRes.ok) setPasses((await pRes.json()).leavePasses ?? []);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  async function decidePass(passId: string, decision: "APPROVE" | "REJECT") {
    setError(null);
    const res = await fetch(`/api/leave-passes/${passId}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: "GUARDIAN", decision }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Approval action failed");
      return;
    }
    setMessage(`Leave pass updated to ${formatStatusLabel(json.leavePass.status)}.`);
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Parent & Guardian Portal</h1>
        <p className="text-sm text-muted-foreground">
          Only verified guardians can view resident details. Adult residents must give consent, and links can be removed at any time.
        </p>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      <div className="grid sm:grid-cols-2 gap-4">
        {wards.map((w) => (
          <Card key={w.linkId}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-primary" /> {w.residentName}
              </CardTitle>
              <CardDescription>
                Relationship: {w.relationship} · {w.isMinor ? "Minor — Protected" : "Adult — Consent Given"}
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Leave Requests</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {passes.length === 0 ? (
            <p className="text-muted-foreground">No leave requests for your linked wards.</p>
          ) : (
            passes.map((lp) => (
              <div
                key={lp.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border p-3"
              >
                <div>
                  <p className="font-semibold text-sm">
                    {lp.residentName} · {lp.destination}
                  </p>
                  <p className="text-muted-foreground">
                    {lp.reason} · Exit {formatDateTimeIN(lp.plannedExitAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="occupied">{formatStatusLabel(lp.status)}</Badge>
                  {lp.status === "PENDING_GUARDIAN" && (
                    <>
                      <Button size="sm" onClick={() => void decidePass(lp.id, "APPROVE")}>
                        Approve Leave
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void decidePass(lp.id, "REJECT")}
                      >
                        Decline
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
