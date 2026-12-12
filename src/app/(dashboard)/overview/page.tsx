"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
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
import { formatINR } from "@/lib/money";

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
      const propRes = await fetch("/api/properties");
      if (propRes.ok) {
        const propJson = await propRes.json();
        setProperties(propJson.properties ?? []);
      }

      const qs = propId ? `?propertyId=${encodeURIComponent(propId)}` : "";
      const res = await fetch(`/api/overview${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to load overview");
        return;
      }
      setSnapshot(data.snapshot);
      setInvoices(data.openInvoices ?? []);
    } catch {
      setError("Network error refreshing command center.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    const qs = selectedPropertyId
      ? `?propertyId=${encodeURIComponent(selectedPropertyId)}`
      : "";
    Promise.all([fetch("/api/properties"), fetch(`/api/overview${qs}`)])
      .then(async ([propRes, res]) => {
        if (!active) return;
        if (propRes.ok) {
          const propJson = await propRes.json();
          setProperties(propJson.properties ?? []);
        }
        const data = await res.json();
        if (!res.ok) {
          setError(data.error?.message ?? "Failed to load overview");
          return;
        }
        setSnapshot(data.snapshot);
        setInvoices(data.openInvoices ?? []);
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

  const totalPhysical = snapshot?.occupancy.physicalCapacity || 1;
  const occPct = Math.round(((snapshot?.occupancy.occupiedCount ?? 0) / totalPhysical) * 100);
  const resPct = Math.round(((snapshot?.occupancy.reservedCount ?? 0) / totalPhysical) * 100);
  const vacPct = Math.round(((snapshot?.occupancy.vacantCount ?? 0) / totalPhysical) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Operations Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            A focused view of overdue payments, bed availability, emergencies, and move-outs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {properties.length > 0 && (
            <Select
              aria-label="Filter by property"
              className="w-56 h-9 text-xs"
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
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
        </div>
      </div>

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
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
            <div className="grid lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <CardTitle className="text-base">Bed Capacity</CardTitle>
                      <CardDescription>
                        Total ({snapshot.occupancy.physicalCapacity}) vs available to rent ({snapshot.occupancy.sellableCapacity}) — cleaning and maintenance beds excluded
                      </CardDescription>
                    </div>
                    <OccupancyRing percentage={snapshot.occupancy.occupancyRatePct} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="h-3.5 w-full rounded-full bg-muted overflow-hidden flex">
                    <div
                      className="bg-blue-600 transition-all duration-500"
                      style={{ width: `${occPct}%` }}
                      title={`Occupied: ${snapshot.occupancy.occupiedCount}`}
                    />
                    <div
                      className="bg-amber-500 transition-all duration-500"
                      style={{ width: `${resPct}%` }}
                      title={`Reserved: ${snapshot.occupancy.reservedCount}`}
                    />
                    <div
                      className="bg-emerald-500 transition-all duration-500"
                      style={{ width: `${vacPct}%` }}
                      title={`Vacant: ${snapshot.occupancy.vacantCount}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Occupied</span>
                      <p className="font-bold text-sm tabular-nums">
                        {snapshot.occupancy.occupiedCount}
                      </p>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Reserved</span>
                      <p className="font-bold text-sm tabular-nums">
                        {snapshot.occupancy.reservedCount}
                      </p>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Vacant</span>
                      <p className="font-bold text-sm tabular-nums">
                        {snapshot.occupancy.vacantCount}
                      </p>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Cleaning</span>
                      <p className="font-bold text-sm tabular-nums">
                        {snapshot.occupancy.cleaningCount}
                      </p>
                    </div>
                    <div className="rounded-lg bg-muted/50 p-2">
                      <span className="text-muted-foreground">Repairs</span>
                      <p className="font-bold text-sm tabular-nums">
                        {snapshot.occupancy.maintenanceCount}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle className="text-base">Needs Your Attention</CardTitle>
                  <CardDescription>Daily tasks that need attention</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <Link
                    href="/finance"
                    className="flex items-center justify-between rounded-lg border p-2.5 hover:bg-secondary/60 transition-colors"
                  >
                    <span>Pending Payment Proofs</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Badge variant={snapshot.pendingPaymentProofsCount > 0 ? "reserved" : "secondary"}>
                        {snapshot.pendingPaymentProofsCount}
                      </Badge>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </span>
                  </Link>
                  <Link
                    href="/checkout"
                    className="flex items-center justify-between rounded-lg border p-2.5 hover:bg-secondary/60 transition-colors"
                  >
                    <span>Disputed Checkout Deductions</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Badge variant={snapshot.disputedCheckoutsCount > 0 ? "maintenance" : "secondary"}>
                        {snapshot.disputedCheckoutsCount}
                      </Badge>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </span>
                  </Link>
                  <Link
                    href="/maintenance"
                    className="flex items-center justify-between rounded-lg border p-2.5 hover:bg-secondary/60 transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                      Emergency & Open Repairs
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Badge variant={snapshot.emergencyTicketsCount > 0 ? "maintenance" : "secondary"}>
                        {snapshot.openTicketsCount}
                      </Badge>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </span>
                  </Link>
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
                      {invoices.slice(0, 8).map((inv) => (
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
                              {inv.status}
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
                )}
              </CardContent>
            </Card>
          </>
        )
      )}
    </div>
  );
}
