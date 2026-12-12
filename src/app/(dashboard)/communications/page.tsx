"use client";

import * as React from "react";
import { AlertTriangle, Bell, Megaphone, Plus, Send } from "lucide-react";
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
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIN } from "@/lib/date";
import { formatStatusLabel } from "@/lib/utils";

export default function CommunicationsPage() {
  const { toast } = useToast();
  const [properties, setProperties] = React.useState<Array<{ id: string; name: string }>>([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [announcements, setAnnouncements] = React.useState<
    Array<{ id: string; title: string; body: string; isUrgent: boolean; publishedAt: string }>
  >([]);
  const [notifications, setNotifications] = React.useState<
    Array<{ id: string; channel: string; previewTitle: string; safeBody: string; status: string; createdAt: string }>
  >([]);
  const [form, setForm] = React.useState({
    title: "",
    body: "",
    targetRole: "ALL",
    isUrgent: false,
  });
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/communications");
    if (res.ok) {
      const json = await res.json();
      setAnnouncements(json.announcements ?? []);
      setNotifications(json.notifications ?? []);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      const pRes = await fetch("/api/properties");
      if (!active) return;
      if (pRes.ok) {
        const list = (await pRes.json()).properties ?? [];
        setProperties(list);
        if (list.length > 0) setPropertyId(list[0].id);
      }
      await load();
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "PUBLISH_ANNOUNCEMENT",
          propertyId: propertyId || null,
          targetRoles: [form.targetRole],
          title: form.title,
          body: form.body,
          isUrgent: form.isUrgent,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Publish failed");
      setForm({ title: "", body: "", targetRole: "ALL", isUrgent: false });
      setMessage("Announcement published & scoped notifications queued.");
      toast({
        variant: "success",
        title: "Notice published",
        description: "Scoped residents & staff notifications queued.",
      });
      setComposeOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function sendOverdueReminders() {
    if (!propertyId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DISPATCH_OVERDUE_REMINDERS",
          propertyId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Reminder dispatch failed");
      const msg = `Sent ${json.sentCount} reminder(s), skipped ${json.deduplicatedCount} duplicate(s).`;
      setMessage(msg);
      toast({ variant: "info", title: "Reminders processed", description: msg });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  const urgentCount = announcements.filter((a) => a.isUrgent).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Notices & Reminders"
        title="Notices & Reminders"
        description="Private notification previews and overdue rent reminders for the selected property and role."
        actions={
          properties.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={sendOverdueReminders} isLoading={busy}>
                <Send className="h-3.5 w-3.5" /> Overdue Dues Reminders
              </Button>
              <Button size="sm" onClick={() => setComposeOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Publish Announcement
              </Button>
            </div>
          ) : undefined
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {!loading && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard
            label="Published Notices"
            value={announcements.length}
            subtext="Noticeboard announcements"
            icon={Megaphone}
            tone="primary"
          />
          <StatCard
            label="Urgent Alerts"
            value={urgentCount}
            subtext="Flagged high-priority notices"
            icon={AlertTriangle}
            tone={urgentCount > 0 ? "warning" : "default"}
          />
          <StatCard
            label="Notification Queue"
            value={notifications.length}
            subtext="Private queued previews"
            icon={Bell}
            tone="success"
          />
        </div>
      )}

      {loading ? (
        <CardGridSkeleton count={2} />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Megaphone className="h-4 w-4 text-primary" /> Published Announcements
              </CardTitle>
              <CardDescription>Visible to residents and staff in this property.</CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-3 text-xs">
              {announcements.length === 0 ? (
                <EmptyState
                  icon={Megaphone}
                  title="No notices published yet"
                  description="Share property maintenance windows, water shutoffs, or house meetings with everyone."
                  action={
                    properties.length > 0 ? (
                      <Button size="sm" onClick={() => setComposeOpen(true)}>
                        <Plus className="h-3.5 w-3.5" /> Publish First Notice
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                announcements.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                      a.isUrgent ? "border-amber-300/70 bg-amber-50/40 dark:bg-amber-950/15" : "bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{a.title}</span>
                      {a.isUrgent && <Badge variant="maintenance">Urgent</Badge>}
                    </div>
                    <p className="text-muted-foreground leading-relaxed">{a.body}</p>
                    <p className="text-[11px] text-muted-foreground pt-1">
                      {formatDateTimeIN(a.publishedAt)}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-primary" /> My Notifications
              </CardTitle>
              <CardDescription>Delivery history</CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-2.5 text-xs">
              {notifications.length === 0 ? (
                <EmptyState
                  icon={Bell}
                  title="No notifications yet"
                  description="Notification previews and overdue reminders appear here."
                />
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="rounded-xl border p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{n.previewTitle}</span>
                      <Badge variant="vacant">{formatStatusLabel(n.status)}</Badge>
                    </div>
                    <p className="text-muted-foreground">{n.safeBody}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatStatusLabel(n.channel)} · {formatDateTimeIN(n.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-primary" /> Publish Announcement
            </DialogTitle>
            <DialogDescription>
              Broadcast an announcement to the selected property and role scope with instant push previews.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={publish} className="space-y-3.5 pt-2">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="comm-prop">Scope Property</Label>
                <Select
                  id="comm-prop"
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
                <Label htmlFor="comm-role">Target Audience</Label>
                <Select
                  id="comm-role"
                  value={form.targetRole}
                  onChange={(e) => setForm({ ...form, targetRole: e.target.value })}
                >
                  <option value="ALL">All Residents & Staff</option>
                  <option value="RESIDENT">Residents Only</option>
                  <option value="WARDEN">Wardens Only</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comm-title">Title</Label>
              <Input
                id="comm-title"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Water tank maintenance window"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comm-body">Notice Message</Label>
              <Textarea
                id="comm-body"
                required
                rows={3}
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                placeholder="Write a concise, clear notice..."
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.isUrgent}
                onChange={(e) => setForm({ ...form, isUrgent: e.target.checked })}
                className="rounded border-input"
              />
              Mark notice as Urgent
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setComposeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Publish Notice
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
