"use client";

import * as React from "react";
import { ShieldCheck } from "lucide-react";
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
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatStatusLabel } from "@/lib/utils";

export default function GuardianPortalPage() {
  const { toast } = useToast();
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
  const [loading, setLoading] = React.useState(true);
  const [busyPassId, setBusyPassId] = React.useState<string | null>(null);
  const [leaveFeedback, setLeaveFeedback] = React.useState<FeedbackState>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [wRes, pRes] = await Promise.all([
        fetch("/api/guardians"),
        fetch("/api/leave-passes?limit=100"),
      ]);
      const [wJson, pJson] = await Promise.all([
        wRes.ok ? readJsonSafe<{ wards?: typeof wards }>(wRes) : null,
        pRes.ok ? readJsonSafe<{ leavePasses?: typeof passes }>(pRes) : null,
      ]);
      if (wJson) setWards(wJson.wards ?? []);
      if (pJson) setPasses(pJson.leavePasses ?? []);
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load guardian portal"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/guardians"), fetch("/api/leave-passes?limit=100")])
      .then(async ([wRes, pRes]) => {
        if (!active) return;
        const [wJson, pJson] = await Promise.all([
          wRes.ok ? readJsonSafe<{ wards?: typeof wards }>(wRes) : null,
          pRes.ok ? readJsonSafe<{ leavePasses?: typeof passes }>(pRes) : null,
        ]);
        if (!active) return;
        if (wJson) setWards(wJson.wards ?? []);
        if (pJson) setPasses(pJson.leavePasses ?? []);
      })
      .catch(() => {
        if (active) setError("Unable to load guardian portal right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function decidePass(passId: string, decision: "APPROVE" | "REJECT") {
    setLeaveFeedback(null);
    setBusyPassId(passId);
    try {
      const res = await fetch(`/api/leave-passes/${passId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: "GUARDIAN", decision }),
      });
      const json = await readJsonSafe<{ leavePass?: { status: string } }>(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Approval action failed");
        setLeaveFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not update leave pass", description: msg });
        return;
      }
      const nextStatus = formatStatusLabel(json?.leavePass?.status ?? decision);
      const okMsg = `Leave pass updated to ${nextStatus}.`;
      setLeaveFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: `Leave pass ${nextStatus}` });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Approval action failed");
      setLeaveFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not update leave pass", description: msg });
    } finally {
      setBusyPassId(null);
    }
  }

  const wardsPager = usePagination(wards, 6);
  const passesPager = usePagination(passes, 6);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Family"
        title="Parent & Guardian Portal"
        description="Only verified guardians can view resident details. Adult residents must give consent, and links can be removed at any time."
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : (
        <>
          {wards.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No active linked wards"
              description="Verified minor links or adult-consented ward links will appear here."
            />
          ) : (
            <>
            <div className="grid sm:grid-cols-2 gap-4">
              {wardsPager.pagedItems.map((w) => (
                <Card key={w.linkId}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-4 w-4 text-primary" /> {w.residentName}
                    </CardTitle>
                    <CardDescription>
                      Relationship: {w.relationship} ·{" "}
                      {w.isMinor ? "Minor — Protected" : "Adult — Consent Given"}
                    </CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>
            <PaginationControls
              page={wardsPager.page}
              totalPages={wardsPager.totalPages}
              totalItems={wardsPager.totalItems}
              pageSize={wardsPager.pageSize}
              onPageChange={wardsPager.setPage}
              onPageSizeChange={wardsPager.setPageSize}
              pageSizeOptions={[4, 6, 12]}
              itemLabel="linked wards"
            />
            </>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Leave Requests</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <ActionFeedback
                feedback={leaveFeedback}
                onDismiss={() => setLeaveFeedback(null)}
              />
              {passes.length === 0 ? (
                <p className="text-muted-foreground">No leave requests for your linked wards.</p>
              ) : (
                <>
                {passesPager.pagedItems.map((lp) => (
                  <div
                    key={lp.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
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
                          <Button
                            size="sm"
                            isLoading={busyPassId === lp.id}
                            disabled={Boolean(busyPassId)}
                            onClick={() => void decidePass(lp.id, "APPROVE")}
                          >
                            Approve Leave
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyPassId)}
                            onClick={() => void decidePass(lp.id, "REJECT")}
                          >
                            Decline
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                <PaginationControls
                  page={passesPager.page}
                  totalPages={passesPager.totalPages}
                  totalItems={passesPager.totalItems}
                  pageSize={passesPager.pageSize}
                  onPageChange={passesPager.setPage}
                  onPageSizeChange={passesPager.setPageSize}
                  pageSizeOptions={[5, 6, 12, 24]}
                  itemLabel="leave requests"
                />
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
