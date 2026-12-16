"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BedDouble,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  FileText,
  RefreshCw,
  Wrench,
} from "lucide-react";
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
import { OccupancyRing } from "@/components/ui/occupancy-ring";
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
} from "@/components/ui/pagination-controls";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateIN, formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe } from "@/lib/http";
import { formatINR } from "@/lib/money";
import { formatStatusLabel } from "@/lib/utils";

type Snapshot = {
  occupancy: {
    physicalCapacity: number;
    sellableCapacity: number;
    vacantCount: number;
    reservedCount: number;
    occupiedCount: number;
    cleaningCount: number;
    maintenanceCount: number;
    occupancyRatePct: number;
  };
  overdueCount: number;
  overdueAmountPaise: number;
  openTicketsCount: number;
  emergencyTicketsCount: number;
  activeHoldsCount: number;
  pendingCheckoutsCount: number;
  disputedCheckoutsCount: number;
  pendingPaymentProofsCount: number;
  lastRefreshedAt: string;
};

type PropertyItem = {
  id: string;
  name: string;
  code: string;
  mode: string;
};

export default function OverviewPage() {
  const [properties, setProperties] = React.useState<PropertyItem[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = React.useState<string>("");
  const [snapshot, setSnapshot] = React.useState<Snapshot | null>(null);
  const [invoices, setInvoices] = React.useState<
    Array<{
      id: string;
      invoiceNumber: string;
      totalPaise: number;
      paidPaise: number;
      dueDate: string;
      status: string;
    }>
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async (propId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = propId ? `?propertyId=${encodeURIComponent(propId)}` : "";
      const res = await fetch(`/api/overview${qs}`);
      const data = await readJsonSafe<{
        snapshot?: Snapshot;
        openInvoices?: typeof invoices;
      }>(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(data, "Failed to load overview"));
        return;
      }
      if (data?.snapshot) setSnapshot(data.snapshot);
      setInvoices(data?.openInvoices ?? []);
    } catch {
      setError("Network error refreshing command center.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/properties")
      .then(async (propRes) => {
        if (!active || !propRes.ok) return;
        const propJson = await readJsonSafe<{ properties?: PropertyItem[] }>(propRes);
        if (active && propJson?.properties) {
          setProperties(propJson.properties);
        }
      })
      .catch(() => {
        // Property switcher falls back gracefully if properties list fails
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    const qs = selectedPropertyId
      ? `?propertyId=${encodeURIComponent(selectedPropertyId)}`
      : "";
    fetch(`/api/overview${qs}`)
      .then(async (res) => {
        if (!active) return;
        const data = await readJsonSafe<{
          snapshot?: Snapshot;
          openInvoices?: typeof invoices;
        }>(res);
        if (!res.ok) {
          setError(formatApiErrorMessage(data, "Failed to load overview"));
          return;
        }
        if (data?.snapshot) setSnapshot(data.snapshot);
        setInvoices(data?.openInvoices ?? []);
      })
      .catch(() => {
        if (active) setError("Network error refreshing command center.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPropertyId]);

  const totalSellable = snapshot?.occupancy.sellableCapacity || 0;
  const occPct =
    totalSellable > 0
      ? Math.round(((snapshot?.occupancy.occupiedCount ?? 0) / totalSellable) * 100)
      : 0;
  const resPct =
    totalSellable > 0
      ? Math.round(((snapshot?.occupancy.reservedCount ?? 0) / totalSellable) * 100)
      : 0;
  const vacPct =
    totalSellable > 0
      ? Math.round(((snapshot?.occupancy.vacantCount ?? 0) / totalSellable) * 100)
      : 0;

  const invoicesPager = usePagination(invoices, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command Center"
        title="Operations Dashboard"
        description="A focused view of overdue payments, bed availability, emergencies, and move-outs."
        actions={
          <>
            {properties.length > 0 && (
              <Select
                aria-label="Filter by property"
                className="h-9 w-full sm:w-60 text-xs"
                value={selectedPropertyId}
                onChange={(e) => {
                  setLoading(true);
                  setSelectedPropertyId(e.target.value);
                }}
              >
                <option value="">All Portfolio Properties</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </Select>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(selectedPropertyId || undefined)}
              isLoading={loading}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/api/reports/finance?format=csv">
                <Download className="h-3.5 w-3.5" /> Export Spreadsheet
              </a>
            </Button>
          </>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {snapshot && snapshot.emergencyTicketsCount > 0 && (
        <Alert variant="destructive" title="Immediate Attention Required">
          {snapshot.emergencyTicketsCount} emergency maintenance ticket(s) open (2-hour response target).{" "}
          <Link href="/maintenance" className="underline font-semibold">
            Review & route immediately &rarr;
          </Link>
        </Alert>
      )}

      {loading && !snapshot ? (
        <CardGridSkeleton count={4} />
      ) : (
        snapshot && (
          <>
            <div className="grid animate-fade-in-up gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Occupied Beds"
                value={
                  <>
                    {snapshot.occupancy.occupiedCount} / {snapshot.occupancy.sellableCapacity}{" "}
                    <span className="text-sm font-medium text-muted-foreground">
                      ({snapshot.occupancy.occupancyRatePct}%)
                    </span>
                  </>
                }
                subtext={`Total: ${snapshot.occupancy.physicalCapacity} · Empty: ${snapshot.occupancy.vacantCount}`}
                icon={BedDouble}
                tone="primary"
                href="/rooms"
                hrefLabel="Occupancy Board"
              />
              <StatCard
                label="Overdue Dues"
                value={
                  <span className="text-destructive">
                    {formatINR(snapshot.overdueAmountPaise)}
                  </span>
                }
                subtext={`${snapshot.overdueCount} overdue · ${snapshot.pendingPaymentProofsCount} proof(s)`}
                icon={CreditCard}
                tone="danger"
                href="/finance"
                hrefLabel="Review Payments"
              />
              <StatCard
                label="Checkouts & Holds"
                value={`${snapshot.pendingCheckoutsCount} / ${snapshot.activeHoldsCount}`}
                subtext={`${snapshot.disputedCheckoutsCount} disputed · ${snapshot.activeHoldsCount} holds`}
                icon={Clock}
                tone="warning"
                href="/checkout"
                hrefLabel="Settlements"
              />
              <StatCard
                label="Maintenance Queue"
                value={`${snapshot.openTicketsCount} Open`}
                subtext={`${snapshot.emergencyTicketsCount} emergency · ${formatDateTimeIN(snapshot.lastRefreshedAt)}`}
                icon={Wrench}
                tone={snapshot.emergencyTicketsCount > 0 ? "danger" : "default"}
                href="/maintenance"
                hrefLabel="Tickets"
              />
            </div>

            {/* Portfolio Capacity Bar + Priority Action Queue */}
            <div className="grid animate-fade-in-up gap-4 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <CardTitle className="text-base">Bed Capacity</CardTitle>
                      <CardDescription>
                        {snapshot.occupancy.sellableCapacity} rentable beds of {snapshot.occupancy.physicalCapacity} total (% below based on rentable capacity; cleaning and repairs excluded)
                      </CardDescription>
                    </div>
                    <OccupancyRing percentage={snapshot.occupancy.occupancyRatePct} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="h-3.5 w-full rounded-full bg-muted/90 overflow-hidden flex ring-1 ring-inset ring-border/40">
                    <div
                      className="bg-gradient-to-r from-indigo-600 to-indigo-500 transition-all duration-500"
                      style={{ width: `${occPct}%` }}
                      title={`Occupied: ${snapshot.occupancy.occupiedCount}`}
                    />
                    <div
                      className="bg-gradient-to-r from-amber-500 to-amber-400 transition-all duration-500"
                      style={{ width: `${resPct}%` }}
                      title={`Reserved: ${snapshot.occupancy.reservedCount}`}
                    />
                    <div
                      className="bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
                      style={{ width: `${vacPct}%` }}
                      title={`Vacant: ${snapshot.occupancy.vacantCount}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-5">
                    {[
                      {
                        label: "Occupied",
                        value: snapshot.occupancy.occupiedCount,
                        pct: `${occPct}%`,
                        dot: "bg-indigo-600",
                        tile: "border-indigo-200/70 bg-indigo-50/45 dark:border-indigo-900/50 dark:bg-indigo-950/20",
                      },
                      {
                        label: "Reserved",
                        value: snapshot.occupancy.reservedCount,
                        pct: `${resPct}%`,
                        dot: "bg-amber-500",
                        tile: "border-amber-200/70 bg-amber-50/45 dark:border-amber-900/50 dark:bg-amber-950/20",
                      },
                      {
                        label: "Vacant",
                        value: snapshot.occupancy.vacantCount,
                        pct: `${vacPct}%`,
                        dot: "bg-emerald-500",
                        tile: "border-emerald-200/70 bg-emerald-50/45 dark:border-emerald-900/50 dark:bg-emerald-950/20",
                      },
                      {
                        label: "Cleaning",
                        value: snapshot.occupancy.cleaningCount,
                        pct: null,
                        dot: "bg-violet-500",
                        tile: "border-violet-200/70 bg-violet-50/45 dark:border-violet-900/50 dark:bg-violet-950/20",
                      },
                      {
                        label: "Repairs",
                        value: snapshot.occupancy.maintenanceCount,
                        pct: null,
                        dot: "bg-rose-500",
                        tile: "border-rose-200/70 bg-rose-50/45 dark:border-rose-900/50 dark:bg-rose-950/20",
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className={`rounded-xl border p-2.5 ${item.tile}`}
                      >
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <span
                            className={`h-2 w-2 rounded-full ${item.dot}`}
                            aria-hidden="true"
                          />
                          {item.label}
                        </span>
                        <p className="mt-0.5 text-sm font-bold tabular-nums">
                          {item.value}
                          {item.pct && (
                            <span className="ml-1 text-[11px] font-medium text-muted-foreground">
                              {item.pct}
                            </span>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle className="text-base">Needs Your Attention</CardTitle>
                  <CardDescription>Tasks and approvals awaiting you</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {snapshot.pendingPaymentProofsCount === 0 &&
                  snapshot.disputedCheckoutsCount === 0 &&
                  snapshot.openTicketsCount === 0 ? (
                    <div className="flex items-center gap-2.5 rounded-xl border border-green-200/70 bg-green-50/60 p-3 text-green-800 dark:border-green-900/60 dark:bg-green-950/30 dark:text-green-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>You&apos;re all caught up — no urgent items right now.</span>
                    </div>
                  ) : (
                    <>
                      <Link
                        href="/finance"
                        className="group flex items-center gap-3 rounded-xl border border-border/70 p-2.5 transition-all hover:border-primary/30 hover:bg-secondary/40"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                          <CreditCard className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-foreground">
                            Pending payment proofs
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            Verify uploaded receipts
                          </span>
                        </span>
                        <Badge
                          variant={
                            snapshot.pendingPaymentProofsCount > 0
                              ? "reserved"
                              : "secondary"
                          }
                        >
                          {snapshot.pendingPaymentProofsCount}
                        </Badge>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>

                      <Link
                        href="/checkout"
                        className="group flex items-center gap-3 rounded-xl border border-border/70 p-2.5 transition-all hover:border-primary/30 hover:bg-secondary/40"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-400">
                          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-foreground">
                            Disputed checkout deductions
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            Resolve before refunds close
                          </span>
                        </span>
                        <Badge
                          variant={
                            snapshot.disputedCheckoutsCount > 0
                              ? "maintenance"
                              : "secondary"
                          }
                        >
                          {snapshot.disputedCheckoutsCount}
                        </Badge>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>

                      <Link
                        href="/maintenance"
                        className="group flex items-center gap-3 rounded-xl border border-border/70 p-2.5 transition-all hover:border-primary/30 hover:bg-secondary/40"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400">
                          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-foreground">
                            Emergency &amp; open repairs
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {snapshot.emergencyTicketsCount} emergency · route or close
                          </span>
                        </span>
                        <Badge
                          variant={
                            snapshot.emergencyTicketsCount > 0
                              ? "maintenance"
                              : "secondary"
                          }
                        >
                          {snapshot.openTicketsCount}
                        </Badge>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Recent Invoices & Dues</CardTitle>
                    <CardDescription>
                      Detailed records with PDF downloads
                    </CardDescription>
                  </div>
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/finance">Open Finance</Link>
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {invoices.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="No Invoices Yet"
                    description="Invoices appear here once billing cycles run for active stays."
                    action={
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/finance">Go to Billing</Link>
                      </Button>
                    }
                  />
                ) : (
                  <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Due Date</TableHead>
                        <TableHead>Billed</TableHead>
                        <TableHead>Balance Due</TableHead>
                        <TableHead>PDF</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoicesPager.pagedItems.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono text-xs">
                            {inv.invoiceNumber}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                inv.status === "PAID"
                                  ? "vacant"
                                  : inv.status === "PARTIAL"
                                    ? "reserved"
                                    : "occupied"
                              }
                            >
                              {formatStatusLabel(inv.status)}
                            </Badge>
                          </TableCell>
                          <TableCell>{formatDateIN(inv.dueDate)}</TableCell>
                          <TableCell className="tabular-nums">{formatINR(inv.totalPaise)}</TableCell>
                          <TableCell className="font-semibold tabular-nums">
                            {formatINR(Math.max(0, inv.totalPaise - inv.paidPaise))}
                          </TableCell>
                          <TableCell>
                            <a
                              href={`/api/invoices/${inv.id}/pdf`}
                              className="text-xs text-primary font-medium hover:underline"
                            >
                              Download PDF
                            </a>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <PaginationControls
                    page={invoicesPager.page}
                    totalPages={invoicesPager.totalPages}
                    totalItems={invoicesPager.totalItems}
                    pageSize={invoicesPager.pageSize}
                    onPageChange={invoicesPager.setPage}
                    onPageSizeChange={invoicesPager.setPageSize}
                    pageSizeOptions={[5, 8, 15, 25]}
                    itemLabel="open invoices"
                  />
                  </>
                )}
              </CardContent>
            </Card>
          </>
        )
      )}
    </div>
  );
}
