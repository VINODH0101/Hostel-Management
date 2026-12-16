"use client";

import * as React from "react";
import { Download, LifeBuoy, Shield } from "lucide-react";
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
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatINR } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

export default function PlatformAndSupportPage() {
  const { toast } = useToast();
  const [role, setRole] = React.useState("");
  const [data, setData] = React.useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [caseForm, setCaseForm] = React.useState({ subject: "", description: "" });
  const [orgsFeedback, setOrgsFeedback] = React.useState<FeedbackState>(null);
  const [caseFeedback, setCaseFeedback] = React.useState<FeedbackState>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [meRes, plRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/platform"),
      ]);
      const [meJson, plJson] = await Promise.all([
        meRes.ok ? readJsonSafe<{ user?: { activeRole?: string } }>(meRes) : null,
        readJsonSafe<Record<string, unknown>>(plRes),
      ]);
      if (meJson) setRole(meJson.user?.activeRole ?? "");
      if (plRes.ok && plJson) {
        setData(plJson);
      } else if (!plRes.ok) {
        setError(formatApiErrorMessage(plJson, "Unable to load platform console"));
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load platform console"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/auth/me"), fetch("/api/platform")])
      .then(async ([meRes, plRes]) => {
        if (!active) return;
        const [meJson, plJson] = await Promise.all([
          meRes.ok ? readJsonSafe<{ user?: { activeRole?: string } }>(meRes) : null,
          readJsonSafe<Record<string, unknown>>(plRes),
        ]);
        if (!active) return;
        if (meJson) setRole(meJson.user?.activeRole ?? "");
        if (plRes.ok && plJson) {
          setData(plJson);
        } else if (!plRes.ok) {
          setError(formatApiErrorMessage(plJson, "Unable to load platform data"));
        }
      })
      .catch(() => {
        if (active) setError("Unable to load platform data right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitSupportCase(e: React.FormEvent) {
    e.preventDefault();
    setCaseFeedback(null);
    setBusy(true);
    try {
      const res = await fetch("/api/platform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CREATE_SUPPORT_CASE", ...caseForm }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Failed to create case");
        setCaseFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not submit case", description: msg });
        return;
      }
      setCaseForm({ subject: "", description: "" });
      setCaseFeedback({ type: "success", text: "Support case submitted." });
      toast({ variant: "success", title: "Support case submitted" });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Failed to create case");
      setCaseFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not submit case", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function updateSub(
    organizationId: string,
    tier: string,
    status: string
  ) {
    setOrgsFeedback(null);
    setBusy(true);
    try {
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
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Subscription update blocked");
        setOrgsFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Subscription update blocked", description: msg });
        return;
      }
      const msg = `Updated subscription to ${formatStatusLabel(tier)} (${formatStatusLabel(status)}).`;
      setOrgsFeedback({ type: "success", text: msg });
      toast({ variant: "success", title: "Subscription updated", description: msg });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Subscription update failed");
      setOrgsFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Subscription update failed", description: msg });
    } finally {
      setBusy(false);
    }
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

  const orgsPager = usePagination(orgs, 8);
  const casesPager = usePagination(cases, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Subscriptions, Limits & Support"
        description="You can still export your data during a grace period, even if a payment is late."
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href="/api/reports/finance?format=csv">
              <Download className="h-3.5 w-3.5" /> Export Organization Data
            </a>
          </Button>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : (
        <>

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
          <ActionFeedback
            feedback={orgsFeedback}
            onDismiss={() => setOrgsFeedback(null)}
          />
          {orgsPager.pagedItems.map((o) => {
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
                        className="h-9 w-full sm:w-48 text-xs"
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
          <PaginationControls
            page={orgsPager.page}
            totalPages={orgsPager.totalPages}
            totalItems={orgsPager.totalItems}
            pageSize={orgsPager.pageSize}
            onPageChange={orgsPager.setPage}
            onPageSizeChange={orgsPager.setPageSize}
            pageSizeOptions={[5, 8, 15, 25]}
            itemLabel="organizations"
          />
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <LifeBuoy className="h-4 w-4 text-primary" /> Support Cases
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ActionFeedback
            feedback={caseFeedback}
            onDismiss={() => setCaseFeedback(null)}
          />
          {role !== "PLATFORM_SUPER_ADMIN" && (
            <form onSubmit={submitSupportCase} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Subject</Label>
                <Input
                  required
                  value={caseForm.subject}
                  onChange={(e) => setCaseForm({ ...caseForm, subject: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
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
              <Button type="submit" isLoading={busy}>Open Support Ticket</Button>
            </form>
          )}
          <div className="space-y-2.5 text-xs">
            {casesPager.pagedItems.map((c) => (
              <div key={c.id} className="rounded-xl border p-3.5 space-y-1.5">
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
          <PaginationControls
            page={casesPager.page}
            totalPages={casesPager.totalPages}
            totalItems={casesPager.totalItems}
            pageSize={casesPager.pageSize}
            onPageChange={casesPager.setPage}
            onPageSizeChange={casesPager.setPageSize}
            pageSizeOptions={[5, 8, 15, 25]}
            itemLabel="support cases"
          />
        </CardContent>
      </Card>
        </>
      )}
    </div>
  );
}
