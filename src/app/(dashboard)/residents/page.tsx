"use client";

import * as React from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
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
import { ReasonDialog } from "@/components/ui/reason-dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatINR } from "@/lib/money";

type ResidentRow = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  onboardingStatus: string;
  onboardingToken: string;
};

type DocRow = {
  id: string;
  residentId: string;
  docType: string;
  originalFilename: string;
  verificationStatus: string;
};

type DryRunResult = {
  totalRows: number;
  validRows: Array<{
    rowNumber: number;
    fullName: string;
    phone: string;
    bedCode: string;
    monthlyRentPaise: number;
    depositHeldPaise: number;
    openingDuePaise: number;
  }>;
  invalidRows: Array<{
    rowNumber: number;
    errors: string[];
  }>;
  totals: {
    monthlyRentPaise: number;
    depositHeldPaise: number;
    openingDuePaise: number;
  };
};

export default function ResidentsAndMigrationPage() {
  const { toast } = useToast();
  const [properties, setProperties] = React.useState<
    Array<{ id: string; name: string; code: string }>
  >([]);
  const [propertyId, setPropertyId] = React.useState("");
  const [residents, setResidents] = React.useState<ResidentRow[]>([]);
  const [documents, setDocuments] = React.useState<DocRow[]>([]);
  const [rejectDocId, setRejectDocId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [submitting, setSubmitting] = React.useState(false);

  const [newRes, setNewRes] = React.useState({
    fullName: "",
    phone: "",
    email: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    createPortalAccount: true,
  });

  // Bulk migration state
  const [csvText, setCsvText] = React.useState(
    [
      "fullName,phone,email,emergencyContactName,emergencyContactPhone,bedCode,monthlyRentRupees,depositHeldRupees,openingDueRupees,checkInDate",
      "Ishaan Verma,9899001122,ishaan@example.com,Alok Verma,9899001100,102-B,9500,10000,1500,2026-11-01",
    ].join("\n")
  );
  const [sourceRegisterName, setSourceRegisterName] = React.useState(
    "November Hostel Excel Register"
  );
  const [idempotencyKey, setIdempotencyKey] = React.useState(
    `batch-${new Date().toISOString().slice(0, 10)}`
  );
  const [dryRun, setDryRun] = React.useState<DryRunResult | null>(null);

  const load = React.useCallback(async (pid?: string) => {
    const qs = pid ? `?propertyId=${encodeURIComponent(pid)}` : "";
    const res = await fetch(`/api/residents${qs}`);
    if (res.ok) {
      const json = await res.json();
      setResidents(json.residents ?? []);
      setDocuments(json.documents ?? []);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/properties"), fetch("/api/residents")])
      .then(async ([propRes, resRes]) => {
        if (!active) return;
        if (propRes.ok) {
          const json = await propRes.json();
          const list = json.properties ?? [];
          setProperties(list);
          if (list.length > 0) setPropertyId(list[0].id);
        }
        if (resRes.ok) {
          const rJson = await resRes.json();
          setResidents(rJson.residents ?? []);
          setDocuments(rJson.documents ?? []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function createResident(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/residents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          ...newRes,
          email: newRes.email || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to invite resident");
        return;
      }
      const msg = json.resumed
        ? `Resumed incomplete onboarding for ${json.resident.fullName} (no duplicate created).`
        : `Created onboarding invite link: /onboarding/${json.resident.onboardingToken}`;
      setMessage(msg);
      toast({
        variant: "success",
        title: json.resumed ? "Onboarding resumed" : "Resident invited",
        description: msg,
      });
      setInviteOpen(false);
      setNewRes({
        fullName: "",
        phone: "",
        email: "",
        emergencyContactName: "",
        emergencyContactPhone: "",
        createPortalAccount: true,
      });
      await load(propertyId);
    } finally {
      setSubmitting(false);
    }
  }

  async function reviewDoc(
    docId: string,
    decision: "VERIFIED" | "REJECTED",
    reason?: string
  ) {
    if (decision === "REJECTED" && !reason) {
      setRejectDocId(docId);
      return;
    }

    const res = await fetch(`/api/documents/${docId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    });
    if (res.ok) {
      toast({
        variant: decision === "VERIFIED" ? "success" : "info",
        title: `Document ${decision}`,
      });
      await load(propertyId);
    }
  }

  async function runDryRun() {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/migration/dry-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, csvText }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Dry run failed");
        return;
      }
      setDryRun(json);
    } finally {
      setSubmitting(false);
    }
  }

  async function commitMigration() {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/migration/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          idempotencyKey,
          sourceRegisterName,
          asOfDate: new Date().toISOString().slice(0, 10),
          csvText,
          skipInvalidRows: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Migration commit failed");
        return;
      }
      setMessage(
        json.idempotentReplay
          ? "Idempotent replay: this batch was already committed (0 duplicates created)."
          : `Imported ${json.batch.validRows} resident(s) with opening balances reconciled.`
      );
      await load(propertyId);
    } finally {
      setSubmitting(false);
    }
  }

  const verifiedCount = residents.filter((r) => r.onboardingStatus === "VERIFIED").length;
  const resumableCount = residents.filter(
    (r) => r.onboardingStatus === "INVITED" || r.onboardingStatus === "IN_PROGRESS",
  ).length;
  const pendingDocsCount = documents.filter(
    (d) => d.verificationStatus === "PENDING",
  ).length;

  const filteredResidents = residents.filter((r) => {
    const matchesStatus =
      statusFilter === "ALL" ||
      (statusFilter === "IN_PROGRESS"
        ? r.onboardingStatus === "INVITED" || r.onboardingStatus === "IN_PROGRESS"
        : r.onboardingStatus === statusFilter);
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      r.fullName.toLowerCase().includes(q) ||
      r.phone.toLowerCase().includes(q) ||
      (r.email ?? "").toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Residents & Onboarding"
        title="Residents, Onboarding & Bulk Import"
        description="Residents can complete verification in stages, staff can review documents securely, and spreadsheets can be previewed before import."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {properties.length > 0 && (
              <Select
                aria-label="Property"
                className="w-48 sm:w-56 h-9 text-xs"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" /> Invite Resident
            </Button>
          </div>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      {!loading && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Total Residents"
            value={residents.length}
            subtext="Active & onboarding profiles"
            icon={Users}
            tone="primary"
          />
          <StatCard
            label="Identity Verified"
            value={verifiedCount}
            subtext="Cleared for check-in"
            icon={ShieldCheck}
            tone="success"
          />
          <StatCard
            label="Onboarding Invites"
            value={resumableCount}
            subtext="Not finished yet"
            icon={UserPlus}
            tone="default"
          />
          <StatCard
            label="Documents to Review"
            value={pendingDocsCount}
            subtext={pendingDocsCount > 0 ? "Needs staff sign-off" : "All caught up"}
            icon={FileCheck2}
            tone={pendingDocsCount > 0 ? "warning" : "success"}
          />
        </div>
      )}

      <Tabs defaultValue="directory">
        <TabsList>
          <TabsTrigger value="directory">Residents & Verification</TabsTrigger>
          <TabsTrigger value="migration">Bulk Spreadsheet Import</TabsTrigger>
        </TabsList>

        <TabsContent value="directory" className="space-y-5">
          {loading ? (
            <CardGridSkeleton count={2} />
          ) : (
            <Card>
              <CardHeader className="border-b bg-muted/20 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle>
                      Resident Directory ({filteredResidents.length})
                    </CardTitle>
                    <CardDescription>
                      ID documents and onboarding links that residents can complete in stages.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search name, phone, email..."
                        aria-label="Search residents"
                        className="h-8 pl-8 w-52 text-xs"
                      />
                    </div>
                    <Select
                      aria-label="Filter onboarding status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="h-8 w-36 text-xs"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="VERIFIED">Verified</option>
                      <option value="SUBMITTED">Submitted</option>
                      <option value="IN_PROGRESS">Invited / Draft</option>
                      <option value="REJECTED">Rejected</option>
                    </Select>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                {filteredResidents.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title={
                      residents.length === 0
                        ? "No residents onboarded yet"
                        : "No matching residents"
                    }
                    description={
                      residents.length === 0
                        ? "Invite your first resident with an onboarding link they can resume, or import a batch from a spreadsheet."
                        : "Try clearing the search query or onboarding status filter."
                    }
                    action={
                      residents.length === 0 ? (
                        <Button size="sm" onClick={() => setInviteOpen(true)}>
                          <UserPlus className="h-3.5 w-3.5" /> Invite Resident
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSearch("");
                            setStatusFilter("ALL");
                          }}
                        >
                          Reset Filters
                        </Button>
                      )
                    }
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Onboarding</TableHead>
                        <TableHead>Resumable Invite Link</TableHead>
                        <TableHead>Documents</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredResidents.map((r) => {
                        const rDocs = documents.filter((d) => d.residentId === r.id);
                        return (
                          <TableRow key={r.id}>
                            <TableCell className="font-medium">{r.fullName}</TableCell>
                            <TableCell className="text-xs">
                              <div className="tabular-nums">{r.phone}</div>
                              <div className="text-muted-foreground">{r.email}</div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  r.onboardingStatus === "VERIFIED"
                                    ? "vacant"
                                    : r.onboardingStatus === "REJECTED"
                                      ? "maintenance"
                                      : "reserved"
                                }
                              >
                                {r.onboardingStatus}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="flex items-center gap-1.5">
                                <Link
                                  href={`/onboarding/${r.onboardingToken}`}
                                  className="text-primary underline truncate max-w-[180px]"
                                >
                                  /onboarding/{r.onboardingToken}
                                </Link>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-1.5"
                                  aria-label="Copy onboarding link"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(
                                      `${window.location.origin}/onboarding/${r.onboardingToken}`
                                    );
                                    toast({
                                      variant: "info",
                                      title: "Onboarding link copied",
                                    });
                                  }}
                                >
                                  <Copy className="h-3 w-3" />
                                </Button>
                              </div>
                            </TableCell>
                            <TableCell className="space-y-1 text-xs">
                              {rDocs.length === 0 ? (
                                <span className="text-muted-foreground">None</span>
                              ) : (
                                rDocs.map((d) => (
                                  <div key={d.id} className="flex items-center gap-2">
                                    <a
                                      href={`/api/files/${d.id}`}
                                      target="_blank"
                                      className="text-primary underline"
                                    >
                                      {d.docType}
                                    </a>
                                    <Badge
                                      variant={
                                        d.verificationStatus === "VERIFIED"
                                          ? "vacant"
                                          : d.verificationStatus === "REJECTED"
                                            ? "maintenance"
                                            : "reserved"
                                      }
                                    >
                                      {d.verificationStatus}
                                    </Badge>
                                    {d.verificationStatus === "PENDING" && (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          aria-label={`Verify ${d.docType}`}
                                          onClick={() => void reviewDoc(d.id, "VERIFIED")}
                                        >
                                          <Check className="h-3.5 w-3.5 text-green-600" />
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          aria-label={`Reject ${d.docType}`}
                                          onClick={() => void reviewDoc(d.id, "REJECTED")}
                                        >
                                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                ))
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-primary" /> Invite / Onboard Resident
              </DialogTitle>
              <DialogDescription>
                Entering an existing phone in INVITED or IN_PROGRESS resumes onboarding without creating a duplicate profile.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={createResident} className="grid sm:grid-cols-2 gap-3.5 pt-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="res-name">Full Name</Label>
                <Input
                  id="res-name"
                  required
                  value={newRes.fullName}
                  onChange={(e) => setNewRes({ ...newRes, fullName: e.target.value })}
                  placeholder="Rohan Verma"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-phone">Phone (10-15 digits)</Label>
                <Input
                  id="res-phone"
                  required
                  value={newRes.phone}
                  onChange={(e) => setNewRes({ ...newRes, phone: e.target.value })}
                  placeholder="9811223344"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-email">Email (Portal Login)</Label>
                <Input
                  id="res-email"
                  type="email"
                  value={newRes.email}
                  onChange={(e) => setNewRes({ ...newRes, email: e.target.value })}
                  placeholder="resident@example.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-ec-n">Emergency Contact</Label>
                <Input
                  id="res-ec-n"
                  required
                  value={newRes.emergencyContactName}
                  onChange={(e) =>
                    setNewRes({ ...newRes, emergencyContactName: e.target.value })
                  }
                  placeholder="Guardian / Parent name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-ec-p">Emergency Phone</Label>
                <Input
                  id="res-ec-p"
                  required
                  value={newRes.emergencyContactPhone}
                  onChange={(e) =>
                    setNewRes({ ...newRes, emergencyContactPhone: e.target.value })
                  }
                  placeholder="9811000001"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInviteOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={submitting}>
                  Create / Resume Invite
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        <TabsContent value="migration" className="space-y-5">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileSpreadsheet className="h-4 w-4 text-primary" /> Guided Spreadsheet Import
                  </CardTitle>
                  <CardDescription>
                    Preview checks every row before saving. Repeating an import never creates duplicates.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <a href="/api/migration/template">
                    <Download className="h-3.5 w-3.5" /> Spreadsheet Template
                  </a>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="mig-src">Source of Opening Balance (Register Name)</Label>
                  <Input
                    id="mig-src"
                    value={sourceRegisterName}
                    onChange={(e) => setSourceRegisterName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mig-key">Import Reference Code</Label>
                  <Input
                    id="mig-key"
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="mig-csv">Paste Spreadsheet Data (or upload a .csv file)</Label>
                <Input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setCsvText(await f.text());
                  }}
                />
                <Textarea
                  id="mig-csv"
                  rows={6}
                  className="font-mono text-xs"
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={runDryRun} isLoading={submitting}>
                  1. Preview & Check Rows
                </Button>
                <Button onClick={commitMigration} isLoading={submitting}>
                  2. Import Rows
                </Button>
              </div>

              {dryRun && (
                <div className="rounded-lg border p-4 space-y-3 bg-muted/40 text-xs">
                  <div className="flex flex-wrap gap-4 font-semibold">
                    <span>Total Rows: {dryRun.totalRows}</span>
                    <span className="text-green-700 dark:text-green-400">
                      Valid: {dryRun.validRows.length}
                    </span>
                    <span className="text-destructive">
                      Invalid: {dryRun.invalidRows.length}
                    </span>
                    <span>
                      Opening Deposits: {formatINR(dryRun.totals.depositHeldPaise)}
                    </span>
                    <span>
                      Opening Dues: {formatINR(dryRun.totals.openingDuePaise)}
                    </span>
                  </div>
                  {dryRun.invalidRows.map((inv) => (
                    <Alert key={inv.rowNumber} variant="warning">
                      Row {inv.rowNumber}: {inv.errors.join(", ")}
                    </Alert>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ReasonDialog
        open={Boolean(rejectDocId)}
        onOpenChange={(open) => {
          if (!open) setRejectDocId(null);
        }}
        title="Request Document Re-upload"
        description="Provide a clear reason so the resident can resume and retry verification."
        confirmLabel="Reject & Allow Retry"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (rejectDocId) await reviewDoc(rejectDocId, "REJECTED", reason);
        }}
      />
    </div>
  );
}
