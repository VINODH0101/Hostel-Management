"use client";

import * as React from "react";
import {
  AlertTriangle,
  Bell,
  ExternalLink,
  Megaphone,
  MessageSquare,
  Plus,
  Send,
} from "lucide-react";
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
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  WhatsAppBulkDesk,
  type BulkWhatsAppItem,
} from "@/components/whatsapp-bulk-desk";
import { formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { normalizeWhatsAppDigits } from "@/lib/notifications/whatsapp-links";
import { formatStatusLabel } from "@/lib/utils";

type NotificationRow = {
  id: string;
  channel: string;
  previewTitle: string;
  safeBody: string;
  status: string;
  createdAt: string;
  recipientName?: string;
  recipientPhone?: string;
  manualWaUrl?: string | null;
};

export default function CommunicationsPage() {
  const { toast } = useToast();
  const [properties, setProperties] = React.useState<Array<{ id: string; name: string }>>([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [announcements, setAnnouncements] = React.useState<
    Array<{ id: string; title: string; body: string; isUrgent: boolean; publishedAt: string }>
  >([]);
  const [notifications, setNotifications] = React.useState<NotificationRow[]>([]);
  const [bulkWaItems, setBulkWaItems] = React.useState<BulkWhatsAppItem[]>([]);
  const [form, setForm] = React.useState({
    title: "",
    body: "",
    targetRole: "ALL",
    isUrgent: false,
    sendWhatsApp: true,
    sendEmail: true,
  });
  const [reminderOpen, setReminderOpen] = React.useState(false);
  const [reminderForm, setReminderForm] = React.useState({
    scope: "ALL_UNPAID" as "ALL_UNPAID" | "OVERDUE_ONLY",
    includeEmail: true,
  });
  const [whatsappStatus, setWhatsappStatus] = React.useState<{
    cloudApiConfigured: boolean;
    orgLinked: boolean;
    active: boolean;
    mode: string;
    whatsappEnabled: boolean;
    phoneNumberId: string | null;
    whatsappBusinessNumber: string | null;
  } | null>(null);
  const [capabilities, setCapabilities] = React.useState({
    canPublishAnnouncements: false,
    canSendBulkRentReminders: false,
    canManageWhatsApp: false,
  });
  const [waForm, setWaForm] = React.useState({
    whatsappEnabled: false,
    whatsappPhoneNumberId: "",
    whatsappBusinessNumber: "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [waFeedback, setWaFeedback] = React.useState<FeedbackState>(null);
  const [commsFeedback, setCommsFeedback] = React.useState<FeedbackState>(null);
  const [composeError, setComposeError] = React.useState<string | null>(null);
  const [reminderError, setReminderError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [commsPagination, setCommsPagination] = React.useState<{
    announcements?: ServerPaginationMeta;
    notifications?: ServerPaginationMeta;
  }>({});

  const load = React.useCallback(async (batchPage = 1) => {
    try {
      const qs = batchPage > 1 ? `?limit=100&page=${batchPage}` : "?limit=100";
      const res = await fetch(`/api/communications${qs}`);
      if (res.ok) {
        const json = await readJsonSafe<{
          announcements?: typeof announcements;
          notifications?: NotificationRow[];
          whatsappStatus?: typeof whatsappStatus;
          capabilities?: typeof capabilities;
          pagination?: {
            announcements?: ServerPaginationMeta;
            notifications?: ServerPaginationMeta;
          };
        }>(res);
        if (!json) return;
        setAnnouncements(json.announcements ?? []);
        setNotifications(json.notifications ?? []);
        if (json.pagination) setCommsPagination(json.pagination);
        if (json.capabilities) setCapabilities(json.capabilities);
        if (json.whatsappStatus) {
          setWhatsappStatus(json.whatsappStatus);
          setWaForm({
            whatsappEnabled: Boolean(json.whatsappStatus.whatsappEnabled),
            whatsappPhoneNumberId: json.whatsappStatus.phoneNumberId ?? "",
            whatsappBusinessNumber: json.whatsappStatus.whatsappBusinessNumber ?? "",
          });
        }
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load communications"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/properties"), fetch("/api/communications?limit=100")])
      .then(async ([pRes, cRes]) => {
        if (!active) return;
        const [pJson, json] = await Promise.all([
          pRes.ok ? readJsonSafe<{ properties?: typeof properties }>(pRes) : null,
          cRes.ok
            ? readJsonSafe<{
                announcements?: typeof announcements;
                notifications?: NotificationRow[];
                whatsappStatus?: typeof whatsappStatus;
                capabilities?: typeof capabilities;
                pagination?: {
                  announcements?: ServerPaginationMeta;
                  notifications?: ServerPaginationMeta;
                };
              }>(cRes)
            : null,
        ]);
        if (!active) return;
        if (pJson) {
          const list = pJson.properties ?? [];
          setProperties(list);
          if (list.length > 0) setPropertyId(list[0]!.id);
        }
        if (json) {
          setAnnouncements(json.announcements ?? []);
          setNotifications(json.notifications ?? []);
          if (json.pagination) setCommsPagination(json.pagination);
          if (json.capabilities) setCapabilities(json.capabilities);
          if (json.whatsappStatus) {
            setWhatsappStatus(json.whatsappStatus);
            setWaForm({
              whatsappEnabled: Boolean(json.whatsappStatus.whatsappEnabled),
              whatsappPhoneNumberId: json.whatsappStatus.phoneNumberId ?? "",
              whatsappBusinessNumber: json.whatsappStatus.whatsappBusinessNumber ?? "",
            });
          }
        }
      })
      .catch(() => {
        if (active) setError("Unable to load notices and alerts right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setComposeError(null);
    setCommsFeedback(null);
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
          sendWhatsApp: form.sendWhatsApp,
          sendEmail: form.sendEmail,
        }),
      });
      const json = await readJsonSafe<{
        announcement?: {
          emailStats?: {
            totalWithEmail?: number;
            emailSentCount?: number;
          };
          whatsappStats?: {
            totalTargeted?: number;
            whatsappSentCount?: number;
            fallbackInAppCount?: number;
            whatsappReadyLinks?: Array<{
              residentId?: string;
              residentName: string;
              phone: string;
              email?: string | null;
              messageText?: string;
              manualWaUrl: string;
              deliveredVia?: string;
              reason?: string;
            }>;
          };
        };
      }>(res);
      if (!res.ok) {
        setComposeError(formatApiErrorMessage(json, "Could not publish notice"));
        return;
      }
      setForm({
        title: "",
        body: "",
        targetRole: "ALL",
        isUrgent: false,
        sendWhatsApp: true,
        sendEmail: true,
      });
      const stats = json?.announcement?.whatsappStats;
      const emailStats = json?.announcement?.emailStats;
      if (stats?.whatsappReadyLinks) {
        setBulkWaItems(
          stats.whatsappReadyLinks.map((w, idx) => ({
            key: w.residentId ?? `${w.phone}-${idx}`,
            residentName: w.residentName,
            phone: w.phone,
            email: w.email,
            subtitle: "Notice Broadcast",
            messageText: w.messageText,
            manualWaUrl: w.manualWaUrl,
            deliveredVia: w.deliveredVia,
            reason: w.reason,
          }))
        );
      }
      const statsMsg = stats
        ? stats.whatsappSentCount
          ? ` Sent directly on WhatsApp to ${stats.whatsappSentCount} recipient(s).`
          : ` Bulk WhatsApp queue ready for ${stats.whatsappReadyLinks?.length ?? stats.fallbackInAppCount ?? 0} recipient(s).`
        : "";
      const emailMsg = emailStats?.emailSentCount
        ? ` Notice email links sent to ${emailStats.emailSentCount} user(s).`
        : "";
      setCommsFeedback({ type: "success", text: `Notice published.${statsMsg}${emailMsg}` });
      toast({
        variant: "success",
        title: "Notice published",
        description: `${statsMsg}${emailMsg}`.trim() || "Residents and staff can view this notice immediately.",
      });
      setComposeOpen(false);
      await load();
    } catch (e) {
      setComposeError(toErrorMessage(e, "Could not publish notice"));
    } finally {
      setBusy(false);
    }
  }

  async function sendBulkRentReminders(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setReminderError(null);
    setCommsFeedback(null);
    try {
      const res = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DISPATCH_BULK_RENT_REMINDERS",
          propertyId: propertyId || null,
          scope: reminderForm.scope,
          includeEmail: reminderForm.includeEmail,
        }),
      });
      const json = await readJsonSafe<{
        sentCount?: number;
        totalMatched?: number;
        whatsappSentCount?: number;
        emailSentCount?: number;
        fallbackInAppCount?: number;
        deduplicatedCount?: number;
        whatsappReadyLinks?: Array<{
          residentId?: string;
          invoiceId?: string;
          residentName: string;
          phone: string;
          email?: string | null;
          invoiceNumber?: string;
          amountFormatted?: string;
          dueDateFormatted?: string;
          isOverdue?: boolean;
          messageText?: string;
          manualWaUrl: string;
          deliveredVia?: string;
          reason?: string;
        }>;
      }>(res);
      if (!res.ok) {
        setReminderError(formatApiErrorMessage(json, "Could not send rent reminders"));
        return;
      }
      const links = json?.whatsappReadyLinks ?? [];
      setBulkWaItems(
        links.map((w, idx) => ({
          key: w.invoiceId ?? `${w.phone}-${idx}`,
          residentName: w.residentName,
          phone: w.phone,
          email: w.email,
          subtitle: w.invoiceNumber,
          amountFormatted: w.amountFormatted,
          dueDateFormatted: w.dueDateFormatted,
          isOverdue: w.isOverdue,
          messageText: w.messageText,
          manualWaUrl: w.manualWaUrl,
          deliveredVia: w.deliveredVia,
          reason: w.reason,
        }))
      );
      const directSent = json?.whatsappSentCount ?? 0;
      const emailSent = json?.emailSentCount ?? 0;
      const matched = json?.totalMatched ?? 0;
      const msg =
        matched === 0
          ? "No unpaid rent invoices matched this filter."
          : directSent > 0
            ? `Sent ${directSent} WhatsApp reminder(s)${emailSent > 0 ? ` and ${emailSent} email(s)` : ""} automatically.`
            : links.length > 0
              ? `Prepared ${links.length} WhatsApp payment reminder(s) in Bulk Queue below${emailSent > 0 ? ` and sent ${emailSent} email(s)` : ""}.`
              : "All matching rent reminders for today have already been processed.";
      setCommsFeedback({ type: matched === 0 ? "info" : "success", text: msg });
      toast({ variant: "info", title: "Bulk rent reminders ready", description: msg });
      setReminderOpen(false);
      await load();
    } catch (e) {
      setReminderError(toErrorMessage(e, "Could not process reminders"));
    } finally {
      setBusy(false);
    }
  }

  async function saveWhatsAppSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setWaFeedback(null);
    try {
      const res = await fetch("/api/communications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "LINK_WHATSAPP",
          whatsappEnabled: waForm.whatsappEnabled,
          whatsappPhoneNumberId: waForm.whatsappPhoneNumberId || null,
          whatsappBusinessNumber: waForm.whatsappBusinessNumber || null,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not update WhatsApp settings");
        setWaFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Save failed", description: msg });
        return;
      }
      setWaFeedback({ type: "success", text: "WhatsApp messaging settings saved." });
      toast({ variant: "success", title: "WhatsApp preferences updated" });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Could not update WhatsApp settings");
      setWaFeedback({ type: "error", text: msg });
    } finally {
      setBusy(false);
    }
  }

  const urgentCount = announcements.filter((a) => a.isUrgent).length;
  const whatsappReadyCount = notifications.filter((n) => Boolean(n.manualWaUrl)).length;

  const announcementsPager = usePagination(announcements, 6);
  const notificationsPager = usePagination(notifications, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Notices & WhatsApp Alerts"
        title="Notices, Alerts & WhatsApp"
        description="Send hostel notices and rent reminders automatically to valid registered mobile numbers via free WhatsApp Cloud API or 1-click WhatsApp Desk."
        actions={
          capabilities.canPublishAnnouncements || capabilities.canSendBulkRentReminders ? (
            <div className="flex flex-wrap gap-2">
              {(capabilities.canSendBulkRentReminders || capabilities.canPublishAnnouncements) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setReminderError(null);
                    setReminderOpen(true);
                  }}
                  isLoading={busy}
                >
                  <Send className="h-3.5 w-3.5" /> Bulk Rent Reminders
                </Button>
              )}
              {capabilities.canPublishAnnouncements && (
                <Button
                  size="sm"
                  onClick={() => {
                    setComposeError(null);
                    setComposeOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Publish &amp; Broadcast Notice
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {capabilities.canManageWhatsApp && whatsappStatus && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                  WhatsApp Delivery Setup (Free Options Ready)
                </CardTitle>
                <CardDescription>
                  Connect Meta&apos;s free Cloud API (1,000 free conversations/month) for automatic alerts, or keep 1-click free WhatsApp Desk enabled for instant messages to valid registered numbers.
                </CardDescription>
              </div>
              <Badge variant={whatsappStatus.active ? "vacant" : "reserved"}>
                {whatsappStatus.active
                  ? "Auto-WhatsApp Connected"
                  : "1-Click Free WhatsApp Desk"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={saveWhatsAppSettings} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end text-xs">
              <div className="space-y-1.5">
                <Label htmlFor="wa-num">WhatsApp Business Phone</Label>
                <Input
                  id="wa-num"
                  placeholder="+91 98XXXXXXXX"
                  value={waForm.whatsappBusinessNumber}
                  onChange={(e) =>
                    setWaForm({ ...waForm, whatsappBusinessNumber: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wa-pid">Meta Business Phone ID (Free API)</Label>
                <Input
                  id="wa-pid"
                  placeholder="Optional Meta Phone ID"
                  value={waForm.whatsappPhoneNumberId}
                  onChange={(e) =>
                    setWaForm({ ...waForm, whatsappPhoneNumberId: e.target.value })
                  }
                />
              </div>
              <label className="flex items-center gap-2 h-10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={waForm.whatsappEnabled}
                  onChange={(e) =>
                    setWaForm({ ...waForm, whatsappEnabled: e.target.checked })
                  }
                  className="rounded border-input"
                />
                Enable auto-send when connected
              </label>
              <Button type="submit" size="sm" variant="outline" isLoading={busy}>
                Save Preferences
              </Button>
            </form>
            <ActionFeedback
              feedback={waFeedback}
              onDismiss={() => setWaFeedback(null)}
            />
          </CardContent>
        </Card>
      )}

      <ActionFeedback
        feedback={commsFeedback}
        onDismiss={() => setCommsFeedback(null)}
      />

      <WhatsAppBulkDesk
        items={bulkWaItems}
        onDismiss={() => setBulkWaItems([])}
      />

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
            label={capabilities.canPublishAnnouncements ? "WhatsApp Ready Alerts" : "My Alerts"}
            value={capabilities.canPublishAnnouncements ? whatsappReadyCount : notifications.length}
            subtext={
              capabilities.canPublishAnnouncements
                ? "Queued alerts to valid mobile numbers"
                : "Personal notices & reminders"
            }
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
                    capabilities.canPublishAnnouncements && properties.length > 0 ? (
                      <Button size="sm" onClick={() => setComposeOpen(true)}>
                        <Plus className="h-3.5 w-3.5" /> Publish First Notice
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                {announcementsPager.pagedItems.map((a) => (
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
                ))}
                <PaginationControls
                  page={announcementsPager.page}
                  totalPages={announcementsPager.totalPages}
                  totalItems={announcementsPager.totalItems}
                  pageSize={announcementsPager.pageSize}
                  onPageChange={announcementsPager.setPage}
                  onPageSizeChange={announcementsPager.setPageSize}
                  pageSizeOptions={[5, 6, 12, 24]}
                  itemLabel="announcements"
                  serverPagination={commsPagination.announcements}
                  onServerPageChange={(nextBatch) => void load(nextBatch)}
                />
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b bg-muted/20 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-primary" />
                {capabilities.canPublishAnnouncements
                  ? "WhatsApp & Alert Delivery Log"
                  : "My Notifications"}
              </CardTitle>
              <CardDescription>
                {capabilities.canPublishAnnouncements
                  ? "One-click WhatsApp send buttons appear automatically for valid registered mobile numbers."
                  : "Your recent hostel alerts and reminders."}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-2.5 text-xs">
              {notifications.length === 0 ? (
                <EmptyState
                  icon={Bell}
                  title="No alerts sent yet"
                  description="Notice alerts and overdue rent reminders will show here with delivery status."
                />
              ) : (
                <>
                {notificationsPager.pagedItems.map((n) => {
                  const phoneValid = Boolean(normalizeWhatsAppDigits(n.recipientPhone));
                  const statusLabel =
                    n.channel === "WHATSAPP"
                      ? "Sent via WhatsApp"
                      : n.manualWaUrl
                        ? "Ready for WhatsApp"
                        : formatStatusLabel(n.status);
                  return (
                    <div key={n.id} className="rounded-xl border p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm">
                          {n.recipientName ? `${n.recipientName} · ${n.previewTitle}` : n.previewTitle}
                        </span>
                        <Badge variant={n.channel === "WHATSAPP" ? "vacant" : "reserved"}>
                          {statusLabel}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">{n.safeBody}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-muted-foreground">
                          {n.recipientPhone
                            ? `${n.recipientPhone}${phoneValid ? " · Valid WhatsApp" : " · Check Number"} · `
                            : ""}
                          {formatDateTimeIN(n.createdAt)}
                        </span>
                        {n.manualWaUrl && capabilities.canPublishAnnouncements && (
                          <a
                            href={n.manualWaUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 transition-colors"
                          >
                            <MessageSquare className="h-3 w-3" />
                            Send on WhatsApp
                            <ExternalLink className="h-2.5 w-2.5 opacity-80" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
                <PaginationControls
                  page={notificationsPager.page}
                  totalPages={notificationsPager.totalPages}
                  totalItems={notificationsPager.totalItems}
                  pageSize={notificationsPager.pageSize}
                  onPageChange={notificationsPager.setPage}
                  onPageSizeChange={notificationsPager.setPageSize}
                  pageSizeOptions={[5, 8, 15, 25]}
                  itemLabel="alerts"
                  serverPagination={commsPagination.notifications}
                  onServerPageChange={(nextBatch) => void load(nextBatch)}
                />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog
        open={composeOpen}
        onOpenChange={(open) => {
          setComposeOpen(open);
          if (!open) setComposeError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-primary" /> Publish Notice
            </DialogTitle>
            <DialogDescription>
              Broadcast an announcement to residents and staff and deliver directly via WhatsApp to valid registered numbers.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={publish} className="space-y-3.5 pt-2">
            {composeError && <Alert variant="destructive">{composeError}</Alert>}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="comm-prop">Property</Label>
                <Select
                  id="comm-prop"
                  value={propertyId}
                  onChange={(e) => setPropertyId(e.target.value)}
                >
                  <option value="">All Properties (Organization-Wide)</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="comm-role">Audience</Label>
                <Select
                  id="comm-role"
                  value={form.targetRole}
                  onChange={(e) => setForm({ ...form, targetRole: e.target.value })}
                >
                  <option value="ALL">All Residents &amp; Staff</option>
                  <option value="RESIDENT">Residents Only</option>
                  <option value="WARDEN">Wardens Only</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comm-title">Notice Title</Label>
              <Input
                id="comm-title"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Water tank maintenance window"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comm-body">Message Details</Label>
              <Textarea
                id="comm-body"
                required
                rows={3}
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                placeholder="Write a clear message that will be delivered to residents..."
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
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.sendWhatsApp}
                onChange={(e) => setForm({ ...form, sendWhatsApp: e.target.checked })}
                className="rounded border-input accent-emerald-600"
              />
              Send via WhatsApp to valid registered mobile numbers
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.sendEmail}
                onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })}
                className="rounded border-input accent-indigo-600"
              />
              Email notice with portal link to registered users
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setComposeOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                Publish &amp; Notify
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={reminderOpen}
        onOpenChange={(open) => {
          setReminderOpen(open);
          if (!open) setReminderError(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-4 w-4 text-primary" /> Bulk Rent Due Reminders
            </DialogTitle>
            <DialogDescription>
              Broadcast personalized rent due reminders (with exact balance &amp; online pay link) across your property or entire organization in one batch.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={sendBulkRentReminders} className="space-y-3.5 pt-2 text-xs">
            {reminderError && <Alert variant="destructive">{reminderError}</Alert>}
            <div className="space-y-1.5">
              <Label htmlFor="rem-prop">Property Scope</Label>
              <Select
                id="rem-prop"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                <option value="">All Properties (Organization-Wide)</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rem-scope">Dues Filter</Label>
              <Select
                id="rem-scope"
                value={reminderForm.scope}
                onChange={(e) =>
                  setReminderForm({
                    ...reminderForm,
                    scope: e.target.value as "ALL_UNPAID" | "OVERDUE_ONLY",
                  })
                }
              >
                <option value="ALL_UNPAID">All Unpaid Dues (Monthly + Overdue)</option>
                <option value="OVERDUE_ONLY">Overdue Invoices Only</option>
              </Select>
            </div>
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={reminderForm.includeEmail}
                onChange={(e) =>
                  setReminderForm({ ...reminderForm, includeEmail: e.target.checked })
                }
                className="rounded border-input accent-emerald-600"
              />
              Also send Email payment link when resident has email on file
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReminderOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={busy}>
                <Send className="h-3.5 w-3.5" /> Send Bulk Reminders
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
