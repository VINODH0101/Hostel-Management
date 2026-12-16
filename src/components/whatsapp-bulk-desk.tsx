"use client";

import * as React from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  Send,
} from "lucide-react";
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
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { useToast } from "@/components/ui/toast";

export type BulkWhatsAppItem = {
  key: string;
  residentName: string;
  phone: string;
  email?: string | null;
  subtitle?: string;
  amountFormatted?: string;
  dueDateFormatted?: string;
  isOverdue?: boolean;
  messageText?: string;
  manualWaUrl: string;
  deliveredVia?: string;
  reason?: string;
};

interface WhatsAppBulkDeskProps {
  title?: string;
  description?: string;
  items: BulkWhatsAppItem[];
  onDismiss: () => void;
}

export function WhatsAppBulkDesk({
  title = "Bulk WhatsApp Broadcast & Reminder Queue",
  description = "Auto-sent messages are marked immediately. For 1-click free WhatsApp Desk items, step through the queue or open individual chats below.",
  items,
  onDismiss,
}: WhatsAppBulkDeskProps) {
  const { toast } = useToast();
  const [completedState, setCompletedState] = React.useState<{
    itemsRef: BulkWhatsAppItem[];
    map: Record<string, boolean>;
  }>({ itemsRef: items, map: {} });
  const [filterMode, setFilterMode] = React.useState<"ALL" | "PENDING">("ALL");
  const [copiedAll, setCopiedAll] = React.useState(false);

  const completedKeys = React.useMemo(
    () => (completedState.itemsRef === items ? completedState.map : {}),
    [completedState, items]
  );

  const isSentOrDone = (item: BulkWhatsAppItem) =>
    item.deliveredVia === "WHATSAPP" || Boolean(completedKeys[item.key]);

  const visibleItems =
    filterMode === "PENDING" ? items.filter((i) => !isSentOrDone(i)) : items;

  const queuePager = usePagination(visibleItems, 8);

  if (items.length === 0) return null;

  const autoSentCount = items.filter((i) => i.deliveredVia === "WHATSAPP").length;
  const queuedItems = items.filter((i) => i.deliveredVia !== "WHATSAPP");
  const pendingQueue = queuedItems.filter((i) => !completedKeys[i.key]);
  const doneManualCount = queuedItems.length - pendingQueue.length;
  const nextPending = pendingQueue[0] ?? null;

  function markDone(key: string) {
    setCompletedState((prev) => ({
      itemsRef: items,
      map: { ...(prev.itemsRef === items ? prev.map : {}), [key]: true },
    }));
  }

  function handleSendNext() {
    if (!nextPending) return;
    window.open(nextPending.manualWaUrl, "_blank", "noopener,noreferrer");
    markDone(nextPending.key);
  }

  async function handleCopyAllMessages() {
    const bundle = items
      .map((item, idx) => {
        const header = `${idx + 1}. ${item.residentName} (${item.phone})${
          item.subtitle ? ` — ${item.subtitle}` : ""
        }`;
        const body = item.messageText?.trim() || item.manualWaUrl;
        return `${header}\n${body}`;
      })
      .join("\n\n---\n\n");

    try {
      await navigator.clipboard.writeText(bundle);
      setCopiedAll(true);
      toast({
        variant: "info",
        title: `Copied ${items.length} message(s)`,
        description: "Personalized messages copied to your clipboard.",
      });
      setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      toast({
        variant: "error",
        title: "Clipboard restricted",
        description: "Please allow clipboard permissions in your browser.",
      });
    }
  }

  return (
    <Card className="border-emerald-300/75 bg-emerald-50/35 dark:border-emerald-800/60 dark:bg-emerald-950/15">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-sm text-emerald-900 dark:text-emerald-200">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              {title} ({items.length})
            </CardTitle>
            <CardDescription className="text-xs">{description}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {nextPending && (
              <Button
                type="button"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={handleSendNext}
              >
                <Send className="h-3.5 w-3.5" />
                Send Next ({doneManualCount + 1} of {queuedItems.length})
                <ExternalLink className="h-3 w-3 opacity-80" />
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleCopyAllMessages()}
            >
              {copiedAll ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedAll ? "Copied" : "Copy All"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="vacant">Auto-Sent: {autoSentCount}</Badge>
            <Badge variant="reserved">Queued: {pendingQueue.length}</Badge>
            {doneManualCount > 0 && (
              <Badge variant="secondary">Opened: {doneManualCount}</Badge>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={filterMode === "ALL" ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-[11px]"
              onClick={() => setFilterMode("ALL")}
            >
              All ({items.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterMode === "PENDING" ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-[11px]"
              onClick={() => setFilterMode("PENDING")}
            >
              Pending ({pendingQueue.length})
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-2 text-xs">
        {visibleItems.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200/80 bg-background/80 p-3 text-emerald-800 dark:border-emerald-900/60 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            All queued WhatsApp messages in this batch have been processed.
          </div>
        ) : (
          <>
          <div className="space-y-1.5">
            {queuePager.pagedItems.map((item) => {
              const autoSent = item.deliveredVia === "WHATSAPP";
              const opened = Boolean(completedKeys[item.key]);
              return (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-foreground">
                        {item.residentName}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {item.phone}
                      </span>
                      {item.email && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Mail className="h-3 w-3" /> {item.email}
                        </span>
                      )}
                      {item.isOverdue && <Badge variant="maintenance">Overdue</Badge>}
                    </div>
                    {(item.subtitle || item.amountFormatted || item.dueDateFormatted) && (
                      <p className="text-[11px] text-muted-foreground">
                        {[
                          item.subtitle,
                          item.amountFormatted ? `Due: ${item.amountFormatted}` : null,
                          item.dueDateFormatted ? `By ${item.dueDateFormatted}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {autoSent ? (
                      <Badge variant="vacant">Auto-Sent</Badge>
                    ) : opened ? (
                      <Badge variant="secondary">Opened</Badge>
                    ) : (
                      <Badge variant="reserved">Ready</Badge>
                    )}

                    <a
                      href={item.manualWaUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => markDone(item.key)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 transition-colors"
                    >
                      <MessageSquare className="h-3 w-3" />
                      {autoSent || opened ? "Resend" : "Send"}
                      <ExternalLink className="h-2.5 w-2.5 opacity-80" />
                    </a>

                    {!autoSent && !opened && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => markDone(item.key)}
                      >
                        Mark Done
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <PaginationControls
            page={queuePager.page}
            totalPages={queuePager.totalPages}
            totalItems={queuePager.totalItems}
            pageSize={queuePager.pageSize}
            onPageChange={queuePager.setPage}
            onPageSizeChange={queuePager.setPageSize}
            pageSizeOptions={[5, 8, 15, 25]}
            itemLabel="queued messages"
          />
          </>
        )}
      </CardContent>
    </Card>
  );
}
