"use client";

import * as React from "react";
import {
  AlertOctagon as EmergencyUiIcon,
  CheckCircle2 as ResolvedUiIcon,
  Clock as SlaUiIcon,
  Plus as PlusUiIcon,
  Search as SearchUiIcon,
  Wrench as WrenchUiIcon,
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
import { PriorityBadge } from "@/components/status-badge";
import {
  ActionFeedback,
  type FeedbackState,
} from "@/components/ui/action-feedback";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatStatusLabel } from "@/lib/utils";

export default function MaintenancePage() {
  const { toast } = useToast();
  const [transitionTarget, setTransitionTarget] = React.useState<{
    ticketId: string;
    nextStatus: "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "REOPENED";
  } | null>(null);
  const [properties, setProperties] = React.useState<Array<{ id: string; name: string }>>([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [tickets, setTickets] = React.useState<
    Array<{
      id: string;
      ticketCode: string;
      category: string;
      priority: string;
      status: string;
      title: string;
      description: string;
      slaDueAt: string;
      reopenedCount: number;
    }>
  >([]);
  const [events, setEvents] = React.useState<
    Array<{ id: string; ticketId: string; toStatus: string; comment: string; createdAt: string }>
  >([]);
  const [form, setForm] = React.useState({
    category: "PLUMBING",
    priority: "MEDIUM",
    title: "",
    description: "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [queueFeedback, setQueueFeedback] = React.useState<FeedbackState>(null);
  const [loading, setLoading] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [ticketsMeta, setTicketsMeta] = React.useState<ServerPaginationMeta | null>(null);

  const load = React.useCallback(async (batchPage = 1) => {
    try {
      const qs = batchPage > 1 ? `?limit=100&page=${batchPage}` : "?limit=100";
      const res = await fetch(`/api/tickets${qs}`);
      if (res.ok) {
        const json = await readJsonSafe<{
          tickets?: typeof tickets;
          events?: typeof events;
          pagination?: ServerPaginationMeta;
        }>(res);
        if (json) {
          setTickets(json.tickets ?? []);
          setEvents(json.events ?? []);
          setTicketsMeta(json.pagination ?? null);
        }
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load tickets"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/properties"), fetch("/api/tickets?limit=100")])
      .then(async ([pRes, tRes]) => {
        if (!active) return;
        const [pJson, tJson] = await Promise.all([
          pRes.ok ? readJsonSafe<{ properties?: typeof properties }>(pRes) : null,
          tRes.ok
            ? readJsonSafe<{
                tickets?: typeof tickets;
                events?: typeof events;
                pagination?: ServerPaginationMeta;
              }>(tRes)
            : null,
        ]);
        if (!active) return;
        if (pJson) {
          const list = pJson.properties ?? [];
          setProperties(list);
          if (list.length > 0) setPropertyId(list[0]!.id);
        }
        if (tJson) {
          setTickets(tJson.tickets ?? []);
          setEvents(tJson.events ?? []);
          setTicketsMeta(tJson.pagination ?? null);
        }
      })
      .catch(() => {
        if (active) setError("Unable to load maintenance tickets right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function createTicket(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setCreateError(null);
    setQueueFeedback(null);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, ...form }),
      });
      const json = await readJsonSafe<{ ticket?: { ticketCode?: string } }>(res);
      if (!res.ok) {
        setCreateError(formatApiErrorMessage(json, "Ticket creation failed"));
        return;
      }
      setForm({ category: "PLUMBING", priority: "MEDIUM", title: "", description: "" });
      setCreateOpen(false);
      const okMsg = `Logged ticket ${json?.ticket?.ticketCode ?? ""}`.trim() + ".";
      setQueueFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: okMsg });
      await load();
    } catch (err) {
      setCreateError(toErrorMessage(err, "Ticket creation failed"));
    } finally {
      setBusy(false);
    }
  }

  async function transition(
    ticketId: string,
    nextStatus: "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "REOPENED",
    comment?: string
  ) {
    if (!comment) {
      setTransitionTarget({ ticketId, nextStatus });
      return;
    }
    setQueueFeedback(null);
    try {
      const res = await fetch(`/api/tickets/${ticketId}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nextStatus, comment }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Transition denied");
        setQueueFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      const okMsg = `Ticket updated to ${formatStatusLabel(nextStatus)}.`;
      setQueueFeedback({ type: "success", text: okMsg });
      toast({ variant: "success", title: `Ticket updated to ${nextStatus}` });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Transition failed");
      setQueueFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  const emergencyCount = tickets.filter(
    (t) => (t.priority === "EMERGENCY" || t.priority === "HIGH") && t.status !== "RESOLVED" && t.status !== "CLOSED",
  ).length;
  const openCount = tickets.filter(
    (t) => t.status !== "RESOLVED" && t.status !== "CLOSED",
  ).length;
  const resolvedCount = tickets.filter(
    (t) => t.status === "RESOLVED" || t.status === "CLOSED",
  ).length;

  const filteredTickets = tickets.filter((t) => {
    const matchesFilter =
      statusFilter === "ALL" ||
      (statusFilter === "OPEN" &&
        t.status !== "RESOLVED" &&
        t.status !== "CLOSED") ||
      (statusFilter === "EMERGENCY" && t.priority === "EMERGENCY") ||
      (statusFilter === "RESOLVED" &&
        (t.status === "RESOLVED" || t.status === "CLOSED"));
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.ticketCode.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });

  const ticketsPager = usePagination(filteredTickets, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Repairs & Response Times"
        title="Maintenance & Complaints"
        description="Emergency issues are routed immediately with a 2-hour response target. Reopened cases keep their full history."
        actions={
          properties.length > 0 ? (
            <Button
              size="sm"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <PlusUiIcon className="h-3.5 w-3.5" /> Raise Ticket
            </Button>
          ) : undefined
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {!loading && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Tickets"
            value={tickets.length}
            subtext="Tracked work orders"
            icon={WrenchUiIcon}
            tone="primary"
          />
          <StatCard
            label="Urgent / High Open"
            value={emergencyCount}
            subtext={emergencyCount > 0 ? "Needs urgent attention" : "No urgent blockers"}
            icon={EmergencyUiIcon}
            tone={emergencyCount > 0 ? "danger" : "success"}
          />
          <StatCard
            label="Active Queue"
            value={openCount}
            subtext="Open, assigned & in-progress"
            icon={SlaUiIcon}
            tone={openCount > 0 ? "warning" : "default"}
          />
          <StatCard
            label="Resolved / Closed"
            value={resolvedCount}
            subtext="Full history preserved"
            icon={ResolvedUiIcon}
            tone="success"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "ALL", label: "All Tickets" },
            { key: "OPEN", label: "Active Queue" },
            { key: "EMERGENCY", label: "Emergency (2h)" },
            { key: "RESOLVED", label: "Resolved" },
          ].map((pill) => (
            <Button
              key={pill.key}
              type="button"
              size="sm"
              variant={statusFilter === pill.key ? "default" : "outline"}
              onClick={() => setStatusFilter(pill.key)}
            >
              {pill.label}
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:w-60">
          <SearchUiIcon className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket code, title..."
            aria-label="Search maintenance tickets"
            className="h-9 pl-9 text-xs"
          />
        </div>
      </div>

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : filteredTickets.length === 0 ? (
        <EmptyState
          icon={WrenchUiIcon}
          title={
            tickets.length === 0
              ? "No maintenance tickets logged"
              : "No matching maintenance tickets"
          }
          description={
            tickets.length === 0
              ? "Raise a repair work order for plumbing, electrical, Wi-Fi, or safety issues with automatic priority routing."
              : "Try resetting the status filter or search query."
          }
          action={
            tickets.length === 0 && properties.length > 0 ? (
              <Button
                size="sm"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
              >
                <PlusUiIcon className="h-3.5 w-3.5" /> Raise Ticket
              </Button>
            ) : tickets.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSearch("");
                }}
              >
                Reset Filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          <ActionFeedback
            feedback={queueFeedback}
            onDismiss={() => setQueueFeedback(null)}
          />
          {ticketsPager.pagedItems.map((t) => {
            const tEvents = events.filter((e) => e.ticketId === t.id);
            return (
            <Card key={t.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <WrenchUiIcon className="h-4 w-4 text-primary" />
                    <span className="font-mono text-xs text-muted-foreground">
                      {t.ticketCode}
                    </span>
                    <CardTitle className="text-base">{t.title}</CardTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    <PriorityBadge priority={t.priority} />
                    <Badge variant="outline">{formatStatusLabel(t.status)}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-muted-foreground">{t.description}</p>
                <p>
                  Response Due: <strong>{formatDateTimeIN(t.slaDueAt)}</strong> · Reopened:{" "}
                  {t.reopenedCount}x
                </p>

                {tEvents.length > 0 && (
                  <div className="rounded bg-muted/50 p-2.5 space-y-1">
                    {tEvents.map((ev) => (
                      <div key={ev.id} className="flex justify-between gap-2">
                        <span>
                          <strong>{formatStatusLabel(ev.toStatus)}:</strong> {ev.comment}
                        </span>
                        <span className="text-muted-foreground shrink-0">
                          {formatDateTimeIN(ev.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {t.status !== "IN_PROGRESS" && t.status !== "CLOSED" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void transition(t.id, "IN_PROGRESS")}
                    >
                      Start Work
                    </Button>
                  )}
                  {t.status !== "RESOLVED" && t.status !== "CLOSED" && (
                    <Button size="sm" onClick={() => void transition(t.id, "RESOLVED")}>
                      Mark Resolved
                    </Button>
                  )}
                  {t.status === "RESOLVED" && (
                    <>
                      <Button size="sm" onClick={() => void transition(t.id, "CLOSED")}>
                        Close
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void transition(t.id, "REOPENED")}
                      >
                        Reopen
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
          <PaginationControls
            page={ticketsPager.page}
            totalPages={ticketsPager.totalPages}
            totalItems={ticketsPager.totalItems}
            pageSize={ticketsPager.pageSize}
            onPageChange={ticketsPager.setPage}
            onPageSizeChange={ticketsPager.setPageSize}
            pageSizeOptions={[5, 8, 15, 25]}
            itemLabel="tickets"
            serverPagination={ticketsMeta}
            onServerPageChange={(nextBatch) => void load(nextBatch)}
          />
        </div>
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
              <WrenchUiIcon className="h-4 w-4 text-primary" /> Raise Maintenance Ticket
            </DialogTitle>
            <DialogDescription>
              Higher priority tickets get shorter response deadlines, from 2 hours (Emergency) to 72 hours (Low).
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createTicket}
            className="grid sm:grid-cols-2 gap-3.5 pt-2"
          >
            {createError && (
              <div className="sm:col-span-2">
                <Alert variant="destructive">{createError}</Alert>
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="mt-prop">Property</Label>
              <Select
                id="mt-prop"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mt-cat">Category</Label>
              <Select
                id="mt-cat"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                <option value="PLUMBING">Plumbing</option>
                <option value="ELECTRICAL">Electrical</option>
                <option value="FURNITURE">Furniture</option>
                <option value="INTERNET">Wi-Fi / Internet</option>
                <option value="SAFETY">Safety</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mt-prio">Priority</Label>
              <Select
                id="mt-prio"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
              >
                <option value="LOW">Low (72-hour target)</option>
                <option value="MEDIUM">Medium (48-hour target)</option>
                <option value="HIGH">High (12-hour target)</option>
                <option value="EMERGENCY">Emergency (2-hour target)</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="mt-title">Summary Title</Label>
              <Input
                id="mt-title"
                required
                minLength={2}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Geyser MCB tripping in Room 104"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="mt-desc">Description</Label>
              <Textarea
                id="mt-desc"
                required
                minLength={2}
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe exact symptom and room/wing..."
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Submit Ticket
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={Boolean(transitionTarget)}
        onOpenChange={(open) => {
          if (!open) setTransitionTarget(null);
        }}
        title={`Update Ticket to ${transitionTarget ? formatStatusLabel(transitionTarget.nextStatus) : ""}`}
        description="Every status change is saved in the ticket history."
        label="Work / Resolution Note"
        initialValue={`Updated to ${transitionTarget ? formatStatusLabel(transitionTarget.nextStatus) : ""}`}
        confirmLabel="Save Update"
        onConfirm={async (comment) => {
          if (transitionTarget) {
            await transition(
              transitionTarget.ticketId,
              transitionTarget.nextStatus,
              comment
            );
          }
        }}
      />
    </div>
  );
}
