"use client";

import * as React from "react";
import { Download, LifeBuoy, Shield } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { formatDateTimeIN } from "@/lib/date";
import { formatINR } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function PlatformAndSupportPage() {
  const [role, setRole] = React.useState("");
  const [data, setData] = React.useState<Record<string, unknown> | null>(null);
  const [caseForm, setCaseForm] = React.useState({ subject: "", description: "" });
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [meRes, plRes] = await Promise.all([
      fetch("/api/auth/me"),
      fetch("/api/platform"),
    ]);
    if (meRes.ok) setRole((await meRes.json()).user?.activeRole ?? "");
    if (plRes.ok) setData(await plRes.json());
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/auth/me"), fetch("/api/platform")]).then(
      async ([meRes, plRes]) => {
        if (!active) return;
        if (meRes.ok) setRole((await meRes.json()).user?.activeRole ?? "");
        if (plRes.ok) setData(await plRes.json());
      }
    );
    return () => {
      active = false;
    };
  }, []);

  async function submitSupportCase(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/platform", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CREATE_SUPPORT_CASE", ...caseForm }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Failed to create case");
      return;
    }
    setCaseForm({ subject: "", description: "" });
    setMessage("Support case submitted.");
    await load();
  }

  async function updateSub(
    organizationId: string,
    tier: string,
    status: string
  ) {
    setError(null);
    const res = await fetch("/api/platform", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPDATE_SUBSCRIPTION",
        organizationId,
        tier,
        status,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Subscription update blocked");
      return;
    }
    setMessage(`Updated subscription to ${formatStatusLabel(tier)} (${formatStatusLabel(status)}).`);
    await load();
  }

  const orgs = (data?.orgs as Array<{ id: string; name: string; contactEmail: string }>) ?? [];
  const subs =
    (data?.subs as Array<{
      id: string;
      organizationId: string;
      tier: string;
      status: string;
      maxBeds: number;
      maxProperties: number;
      monthlyPricePaise: number;
    }>) ?? [];
  const singleSub = data?.sub as
    | {
        tier: string;
        status: string;
        maxBeds: number;
        maxProperties: number;
        monthlyPricePaise: number;
      }
    | undefined;
  const cases =
    (data?.cases as Array<{ id: string; subject: string; description: string; status: string; createdAt: string }>) ??
    [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Subscriptions, Limits & Support
          </h1>
          <p className="text-sm text-muted-foreground">
            You can still export your data during a grace period, even if a payment is late.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <a href="/api/reports/finance?format=csv">
            <Download className="h-3.5 w-3.5" /> Export Organization Data
          </a>
        </Button>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {singleSub && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Active Plan: {formatStatusLabel(singleSub.tier)}</CardTitle>
              <Badge variant={singleSub.status === "ACTIVE" ? "vacant" : "reserved"}>
                {formatStatusLabel(singleSub.status)}
              </Badge>
            </div>
            <CardDescription>
              Plan Limits: {singleSub.maxBeds} beds · {singleSub.maxProperties} properties ·{" "}
              {formatINR(singleSub.monthlyPricePaise)}/mo
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {role === "PLATFORM_SUPER_ADMIN" && orgs.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" /> Organizations & Plans
          </h2>
          {orgs.map((o) => {
            const sub = subs.find((s) => s.organizationId === o.id);
            return (
              <Card key={o.id}>
                <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-sm">{o.name}</p>
                    <p className="text-muted-foreground">{o.contactEmail}</p>
                    {sub && (
                      <p className="mt-1">
                        Tier: <strong>{formatStatusLabel(sub.tier)}</strong> ({sub.maxBeds} beds / {sub.maxProperties} properties) ·{" "}
                        <Badge variant={sub.status === "SUSPENDED_READ_ONLY" ? "maintenance" : "vacant"}>
                          {formatStatusLabel(sub.status)}
                        </Badge>
                      </p>
                    )}
                  </div>
                  {sub && (
                    <div className="flex flex-wrap gap-2 items-center">
                      <Select
                        aria-label="Tier"
                        className="w-40 h-9 text-xs"
                        defaultValue={sub.tier}
                        onChange={(e) => void updateSub(o.id, e.target.value, sub.status)}
                      >
                        <option value="FREE">Free (10 beds)</option>
                        <option value="STARTER">Starter (50 beds)</option>
                        <option value="PROFESSIONAL">Professional (200 beds)</option>
                        <option value="BUSINESS">Business (750 beds)</option>
                        <option value="INSTITUTIONAL">Institutional</option>
                      </Select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void updateSub(
                            o.id,
                            sub.tier,
                            sub.status === "SUSPENDED_READ_ONLY"
                              ? "ACTIVE"
                              : "SUSPENDED_READ_ONLY"
                          )
                        }
                      >
                        {sub.status === "SUSPENDED_READ_ONLY"
                          ? "Reactivate"
                          : "Switch to Read-Only"}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <LifeBuoy className="h-4 w-4 text-primary" /> Support Cases
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {role !== "PLATFORM_SUPER_ADMIN" && (
            <form onSubmit={submitSupportCase} className="space-y-3">
              <div className="space-y-1">
                <Label>Subject</Label>
                <Input
                  required
                  value={caseForm.subject}
                  onChange={(e) => setCaseForm({ ...caseForm, subject: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <Textarea
                  required
                  rows={2}
                  value={caseForm.description}
                  onChange={(e) =>
                    setCaseForm({ ...caseForm, description: e.target.value })
                  }
                />
              </div>
              <Button type="submit">Open Support Ticket</Button>
            </form>
          )}
          <div className="space-y-2 text-xs">
            {cases.map((c) => (
              <div key={c.id} className="rounded border p-3">
                <div className="flex justify-between">
                  <span className="font-semibold">{c.subject}</span>
                  <Badge variant="outline">{formatStatusLabel(c.status)}</Badge>
                </div>
                <p className="text-muted-foreground mt-1">{c.description}</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {formatDateTimeIN(c.createdAt)}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
