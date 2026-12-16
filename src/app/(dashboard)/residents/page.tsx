"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  MessageSquare,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import {
  ResidentInviteShareDialog,
  type ResidentOnboardingShareContext,
} from "@/components/resident-invite-share-dialog";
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
import { PasswordInput } from "@/components/ui/password-input";
import {
  PaginationControls,
  usePagination,
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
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
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import {
  normalizeWhatsAppDigits,
  type ResidentOnboardingWhatsAppDispatch,
} from "@/lib/notifications/whatsapp-links";
import { formatStatusLabel } from "@/lib/utils";

type ResidentRow = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  whatsappOptIn?: boolean;
  onboardingStatus: string;
  hasOnboardingLink?: boolean;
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
  const [rejectResidentId, setRejectResidentId] = React.useState<string | null>(null);
  const [verifyBusyId, setVerifyBusyId] = React.useState<string | null>(null);
  const [residentsMeta, setResidentsMeta] = React.useState<ServerPaginationMeta | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [directoryFeedback, setDirectoryFeedback] = React.useState<FeedbackState>(null);
  const [migrationFeedback, setMigrationFeedback] = React.useState<FeedbackState>(null);
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [submitting, setSubmitting] = React.useState(false);
  const [copyingResidentId, setCopyingResidentId] = React.useState<string | null>(null);
  const [openingShareId, setOpeningShareId] = React.useState<string | null>(null);
  const [whatsappCloudActive, setWhatsappCloudActive] = React.useState(false);
  const [shareDialogOpen, setShareDialogOpen] = React.useState(false);
  const [shareContext, setShareContext] =
    React.useState<ResidentOnboardingShareContext | null>(null);

  const [newRes, setNewRes] = React.useState({
    fullName: "",
    phone: "",
    whatsappSameAsRegistered: true,
    whatsappPhone: "",
    sendToRegisteredPhone: true,
    sendWhatsAppNow: true,
    sendEmailNow: true,
    noEmailYet: false,
    email: "",
    portalPassword: "",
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

  const load = React.useCallback(async (pid?: string, batchPage = 1) => {
    try {
      const sp = new URLSearchParams();
      if (pid) sp.set("propertyId", pid);
      sp.set("limit", "100");
      if (batchPage > 1) sp.set("page", String(batchPage));
      const res = await fetch(`/api/residents?${sp.toString()}`);
      const json = await readJsonSafe<{
        residents?: ResidentRow[];
        documents?: DocRow[];
        whatsappAvailability?: { active?: boolean };
        pagination?: ServerPaginationMeta;
      }>(res);
      if (res.ok && json) {
        setResidents(json.residents ?? []);
        setDocuments(json.documents ?? []);
        setWhatsappCloudActive(Boolean(json.whatsappAvailability?.active));
        setResidentsMeta(json.pagination ?? null);
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to refresh residents"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/properties"), fetch("/api/residents?limit=100")])
      .then(async ([propRes, resRes]) => {
        if (!active) return;
        if (propRes.ok) {
          const json = await readJsonSafe<{ properties?: typeof properties }>(propRes);
          const list = json?.properties ?? [];
          setProperties(list);
          if (list.length > 0) setPropertyId(list[0]!.id);
        }
        if (resRes.ok) {
          const rJson = await readJsonSafe<{
            residents?: ResidentRow[];
            documents?: DocRow[];
            whatsappAvailability?: { active?: boolean };
            pagination?: ServerPaginationMeta;
          }>(resRes);
          if (rJson) {
            setResidents(rJson.residents ?? []);
            setDocuments(rJson.documents ?? []);
            setWhatsappCloudActive(Boolean(rJson.whatsappAvailability?.active));
            setResidentsMeta(rJson.pagination ?? null);
          }
        }
      })
      .catch(() => {
        if (active) setError("Unable to load resident directory right now.");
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
    setInviteError(null);
    setDirectoryFeedback(null);
    try {
      const chosenWhatsapp = newRes.whatsappSameAsRegistered
        ? newRes.phone
        : newRes.whatsappPhone.trim();
      const sendToReg = newRes.whatsappSameAsRegistered
        ? true
        : newRes.sendToRegisteredPhone;

      const effectiveEmail = newRes.noEmailYet ? null : newRes.email.trim() || null;
      const res = await fetch("/api/residents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          fullName: newRes.fullName,
          phone: newRes.phone,
          email: effectiveEmail,
          portalPassword: newRes.portalPassword.trim() || undefined,
          emergencyContactName: newRes.emergencyContactName,
          emergencyContactPhone: newRes.emergencyContactPhone,
          createPortalAccount:
            Boolean(effectiveEmail) && Boolean(newRes.portalPassword.trim()),
          whatsappPhone: chosenWhatsapp || null,
          sendToRegisteredPhone: sendToReg,
          sendWhatsApp: newRes.sendWhatsAppNow,
          sendEmail: Boolean(effectiveEmail) && newRes.sendEmailNow,
        }),
      });
      const json = await readJsonSafe<{
        resumed?: boolean;
        resident?: { id: string; fullName: string; phone: string; email?: string | null };
        onboardingPath?: string;
        whatsappDispatch?: ResidentOnboardingWhatsAppDispatch | null;
        emailDispatch?: { sent?: boolean; provider?: string } | null;
      }>(res);
      if (!res.ok || !json?.resident) {
        setInviteError(formatApiErrorMessage(json, "Failed to invite resident"));
        return;
      }

      const fullUrl = json.onboardingPath
        ? `${window.location.origin}${json.onboardingPath}`
        : null;
      const deliveries = json.whatsappDispatch?.deliveries ?? [];
      const sentViaCloudCount = deliveries.filter(
        (d) => d.deliveredVia === "WHATSAPP"
      ).length;
      const selectedPropertyName =
        properties.find((p) => p.id === propertyId)?.name ?? null;
      const emailNote = json.emailDispatch?.sent
        ? ` Email invite queued for ${json.resident.email ?? effectiveEmail}.`
        : "";

      if (sentViaCloudCount > 0) {
        const msg = `Onboarding invite sent automatically via WhatsApp to ${sentViaCloudCount} ${sentViaCloudCount === 1 ? "number" : "numbers"} for ${json.resident.fullName}.${emailNote}`;
        setDirectoryFeedback({ type: "success", text: msg });
        toast({
          variant: "success",
          title: "WhatsApp invite sent",
          description: msg,
        });
      } else {
        if (fullUrl) {
          await navigator.clipboard?.writeText(fullUrl).catch(() => {});
        }
        const msg = json.resumed
          ? `Resumed onboarding for ${json.resident.fullName}.${emailNote} Send via WhatsApp or copy link in the dialog.`
          : `Onboarding profile created for ${json.resident.fullName}.${emailNote} Send via WhatsApp cleanly.`;
        setDirectoryFeedback({ type: "success", text: msg });
        toast({
          variant: "success",
          title: json.resumed ? "Onboarding resumed" : "Resident invited",
          description: json.emailDispatch?.sent
            ? `Email invite sent & WhatsApp / Desk QR ready.`
            : "Private link ready to send via WhatsApp or Desk QR.",
        });
        if (fullUrl) {
          setShareContext({
            residentId: json.resident.id,
            fullName: json.resident.fullName,
            registeredPhone: json.resident.phone,
            propertyName: selectedPropertyName,
            whatsappPhone: chosenWhatsapp || json.resident.phone,
            onboardingUrl: fullUrl,
            cloudApiActive: Boolean(
              json.whatsappDispatch?.cloudApiActive ?? whatsappCloudActive
            ),
            deliveries,
          });
          setShareDialogOpen(true);
        }
      }

      setInviteOpen(false);
      setNewRes({
        fullName: "",
        phone: "",
        whatsappSameAsRegistered: true,
        whatsappPhone: "",
        sendToRegisteredPhone: true,
        sendWhatsAppNow: true,
        sendEmailNow: true,
        noEmailYet: false,
        email: "",
        portalPassword: "",
        emergencyContactName: "",
        emergencyContactPhone: "",
        createPortalAccount: true,
      });
      await load(propertyId);
    } catch (err) {
      setInviteError(toErrorMessage(err, "Failed to invite resident"));
    } finally {
      setSubmitting(false);
    }
  }

  async function openDirectWhatsAppDialog(
    residentId: string,
    fullName: string,
    phone: string
  ) {
    const selectedPropertyName =
      properties.find((p) => p.id === propertyId)?.name ?? null;
    setShareContext({
      mode: "MESSAGE",
      residentId,
      fullName,
      registeredPhone: phone,
      propertyName: selectedPropertyName,
      whatsappPhone: phone,
      onboardingUrl: null,
      cloudApiActive: whatsappCloudActive,
      deliveries: [],
    });
    setShareDialogOpen(true);
  }

  async function openOnboardingShareDialog(
    residentId: string,
    fullName: string,
    phone: string
  ) {
    setDirectoryFeedback(null);
    setOpeningShareId(residentId);
    try {
      const res = await fetch(`/api/residents/${residentId}/onboarding-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendWhatsApp: false }),
      });
      const json = await readJsonSafe<{
        onboardingPath?: string;
        registeredPhone?: string;
        propertyName?: string | null;
      }>(res);
      if (!res.ok || !json?.onboardingPath) {
        const msg = formatApiErrorMessage(json, "Could not prepare onboarding invite");
        setDirectoryFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not prepare invite", description: msg });
        return;
      }

      const fullUrl = `${window.location.origin}${json.onboardingPath}`;
      setShareContext({
        residentId,
        fullName,
        registeredPhone: json.registeredPhone ?? phone,
        propertyName: json.propertyName ?? null,
        whatsappPhone: json.registeredPhone ?? phone,
        onboardingUrl: fullUrl,
        cloudApiActive: whatsappCloudActive,
        deliveries: [],
      });
      setShareDialogOpen(true);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not prepare onboarding invite");
      setDirectoryFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not prepare invite", description: msg });
    } finally {
      setOpeningShareId(null);
    }
  }

  async function copyPrivateOnboardingLink(residentId: string, fullName: string) {
    setDirectoryFeedback(null);
    setCopyingResidentId(residentId);
    try {
      const res = await fetch(`/api/residents/${residentId}/onboarding-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendWhatsApp: false }),
      });
      const json = await readJsonSafe<{ onboardingPath?: string }>(res);
      if (!res.ok || !json?.onboardingPath) {
        const msg = formatApiErrorMessage(json, "Could not issue onboarding link");
        setDirectoryFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Copy failed", description: msg });
        return;
      }
      const fullUrl = `${window.location.origin}${json.onboardingPath}`;
      await navigator.clipboard?.writeText(fullUrl).catch(() => {});
      const msg = `Private onboarding link copied for ${fullName}.`;
      setDirectoryFeedback({ type: "info", text: msg });
      toast({
        variant: "info",
        title: "Private onboarding link copied",
        description: `Ready to share privately with ${fullName}.`,
      });
    } catch (err) {
      const msg = toErrorMessage(err, "Could not issue onboarding link");
      setDirectoryFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Copy failed", description: msg });
    } finally {
      setCopyingResidentId(null);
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

    setDirectoryFeedback(null);
    try {
      const res = await fetch(`/api/documents/${docId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not update document status");
        setDirectoryFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Document review failed", description: msg });
        if (decision === "REJECTED") throw new Error(msg);
        return;
      }
      const msg = `Document marked ${decision.toLowerCase()}.`;
      setDirectoryFeedback({
        type: decision === "VERIFIED" ? "success" : "info",
        text: msg,
      });
      toast({
        variant: decision === "VERIFIED" ? "success" : "info",
        title: `Document ${decision}`,
      });
      await load(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not update document status");
      setDirectoryFeedback({ type: "error", text: msg });
      if (decision === "REJECTED") throw new Error(msg);
    }
  }

  async function verifyResident(
    residentId: string,
    decision: "VERIFIED" | "REJECTED",
    reason?: string
  ) {
    if (decision === "REJECTED" && !reason) {
      setRejectResidentId(residentId);
      return;
    }

    setDirectoryFeedback(null);
    setVerifyBusyId(residentId);
    try {
      const res = await fetch(`/api/residents/${residentId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reason }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not update verification status");
        setDirectoryFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Verification failed", description: msg });
        if (decision === "REJECTED") throw new Error(msg);
        return;
      }
      const msg =
        decision === "VERIFIED"
          ? "Resident KYC marked verified."
          : "Returned resident onboarding for requested updates.";
      setDirectoryFeedback({
        type: decision === "VERIFIED" ? "success" : "info",
        text: msg,
      });
      toast({
        variant: decision === "VERIFIED" ? "success" : "info",
        title:
          decision === "VERIFIED"
            ? "Resident KYC verified"
            : "Returned resident to onboarding",
      });
      await load(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Could not update verification status");
      setDirectoryFeedback({ type: "error", text: msg });
      if (decision === "REJECTED") throw new Error(msg);
    } finally {
      setVerifyBusyId(null);
    }
  }

  async function runDryRun() {
    setSubmitting(true);
    setMigrationFeedback(null);
    try {
      const res = await fetch("/api/migration/dry-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, csvText }),
      });
      const json = await readJsonSafe<DryRunResult>(res);
      if (!res.ok || !json) {
        const msg = formatApiErrorMessage(json, "Could not preview spreadsheet");
        setMigrationFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Preview failed", description: msg });
        return;
      }
      setDryRun(json);
      setMigrationFeedback({
        type: "info",
        text: `Preview complete: ${json.validRows.length} valid row(s), ${json.invalidRows.length} invalid row(s).`,
      });
    } catch (err) {
      const msg = toErrorMessage(err, "Could not preview spreadsheet");
      setMigrationFeedback({ type: "error", text: msg });
    } finally {
      setSubmitting(false);
    }
  }

  async function commitMigration() {
    setSubmitting(true);
    setMigrationFeedback(null);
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
      const json = await readJsonSafe<{
        idempotentReplay?: boolean;
        batch?: { validRows?: number };
      }>(res);
      if (!res.ok || !json) {
        const msg = formatApiErrorMessage(json, "Migration commit failed");
        setMigrationFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Import failed", description: msg });
        return;
      }
      const msg = json.idempotentReplay
        ? "This spreadsheet batch was already imported earlier — duplicate entries skipped."
        : `Imported ${json.batch?.validRows ?? 0} resident(s) with opening balances reconciled.`;
      setMigrationFeedback({ type: "success", text: msg });
      toast({ variant: "success", title: "Spreadsheet import complete", description: msg });
      await load(propertyId);
    } catch (err) {
      const msg = toErrorMessage(err, "Migration commit failed");
      setMigrationFeedback({ type: "error", text: msg });
    } finally {
      setSubmitting(false);
    }
  }

  const verifiedCount = residents.filter((r) => r.onboardingStatus === "VERIFIED").length;
  const submittedCount = residents.filter((r) => r.onboardingStatus === "SUBMITTED").length;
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

  const residentsPager = usePagination(filteredResidents, 10);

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
                className="h-9 w-full sm:w-60 text-xs"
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
            <Button
              size="sm"
              onClick={() => {
                setInviteError(null);
                setInviteOpen(true);
              }}
            >
              <UserPlus className="h-3.5 w-3.5" /> Invite Resident
            </Button>
          </div>
        }
      />

      {error && <Alert variant="destructive">{error}</Alert>}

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
            label="Ready to Verify"
            value={submittedCount + pendingDocsCount}
            subtext={
              submittedCount > 0
                ? `${submittedCount} submitted form(s)`
                : pendingDocsCount > 0
                  ? `${pendingDocsCount} uploaded ID(s)`
                  : "All caught up"
            }
            icon={FileCheck2}
            tone={submittedCount + pendingDocsCount > 0 ? "warning" : "success"}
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
                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                    <div className="relative w-full sm:w-56">
                      <Search className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search name, phone, email..."
                        aria-label="Search residents"
                        className="h-9 pl-9 text-xs"
                      />
                    </div>
                    <Select
                      aria-label="Filter onboarding status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="h-9 w-full sm:w-44 text-xs"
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
              <CardContent className="pt-4 space-y-4">
                <ActionFeedback
                  feedback={directoryFeedback}
                  onDismiss={() => setDirectoryFeedback(null)}
                />
                {submittedCount > 0 && (
                  <Alert
                    variant="info"
                    title={`${submittedCount} resident onboarding submission(s) ready for verification`}
                  >
                    Review any uploaded ID in the Documents column (if provided) or verify desk KYC, then click{" "}
                    <strong>Verify KYC</strong> in Onboarding Actions to mark them Verified.
                  </Alert>
                )}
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
                  <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Onboarding</TableHead>
                        <TableHead>Onboarding Actions</TableHead>
                        <TableHead>Documents</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {residentsPager.pagedItems.map((r) => {
                        const rDocs = documents.filter((d) => d.residentId === r.id);
                        return (
                          <TableRow key={r.id}>
                            <TableCell className="font-medium">{r.fullName}</TableCell>
                            <TableCell className="text-xs">
                              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                                <span>{r.phone}</span>
                                {!normalizeWhatsAppDigits(r.phone) && (
                                  <Badge variant="maintenance">Check Phone</Badge>
                                )}
                                {r.whatsappOptIn === false && (
                                  <Badge variant="reserved">WA Opt-Out</Badge>
                                )}
                              </div>
                              <div className="text-muted-foreground">
                                {r.email ?? "No email added yet"}
                              </div>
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
                                {formatStatusLabel(r.onboardingStatus)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              {r.onboardingStatus === "VERIFIED" ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                    KYC Verified
                                  </span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[11px] border-emerald-600/35 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                                    onClick={() =>
                                      void openDirectWhatsAppDialog(
                                        r.id,
                                        r.fullName,
                                        r.phone
                                      )
                                    }
                                  >
                                    <MessageSquare className="h-3 w-3" /> WhatsApp
                                  </Button>
                                </div>
                              ) : r.onboardingStatus === "SUBMITTED" ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    isLoading={verifyBusyId === r.id}
                                    disabled={Boolean(verifyBusyId)}
                                    onClick={() => void verifyResident(r.id, "VERIFIED")}
                                  >
                                    <ShieldCheck className="h-3.5 w-3.5" /> Verify KYC
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={Boolean(verifyBusyId)}
                                    onClick={() => void verifyResident(r.id, "REJECTED")}
                                  >
                                    Request Fix
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    title="Send WhatsApp / Copy Onboarding Link"
                                    aria-label={`Send WhatsApp or share link for ${r.fullName}`}
                                    isLoading={openingShareId === r.id}
                                    onClick={() =>
                                      void openOnboardingShareDialog(
                                        r.id,
                                        r.fullName,
                                        r.phone
                                      )
                                    }
                                  >
                                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                                  </Button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="border-emerald-600/35 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                                    isLoading={openingShareId === r.id}
                                    disabled={
                                      Boolean(openingShareId) ||
                                      Boolean(copyingResidentId)
                                    }
                                    onClick={() =>
                                      void openOnboardingShareDialog(
                                        r.id,
                                        r.fullName,
                                        r.phone
                                      )
                                    }
                                  >
                                    <MessageSquare className="h-3 w-3" /> Send Invite
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    title="Verify resident KYC directly after checking physical ID at desk"
                                    isLoading={verifyBusyId === r.id}
                                    disabled={Boolean(verifyBusyId)}
                                    onClick={() => void verifyResident(r.id, "VERIFIED")}
                                  >
                                    <Check className="h-3 w-3" /> Verify KYC
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    title="Copy private onboarding link"
                                    aria-label={`Copy private onboarding link for ${r.fullName}`}
                                    isLoading={copyingResidentId === r.id}
                                    disabled={
                                      Boolean(openingShareId) ||
                                      Boolean(copyingResidentId)
                                    }
                                    onClick={() =>
                                      void copyPrivateOnboardingLink(r.id, r.fullName)
                                    }
                                  >
                                    <Copy className="h-3 w-3" />
                                  </Button>
                                </div>
                              )}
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
                                      {formatStatusLabel(d.docType)}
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
                                      {formatStatusLabel(d.verificationStatus)}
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
                  <PaginationControls
                    page={residentsPager.page}
                    totalPages={residentsPager.totalPages}
                    totalItems={residentsPager.totalItems}
                    pageSize={residentsPager.pageSize}
                    onPageChange={residentsPager.setPage}
                    onPageSizeChange={residentsPager.setPageSize}
                    itemLabel="residents"
                    serverPagination={residentsMeta}
                    onServerPageChange={(nextBatch) => void load(propertyId, nextBatch)}
                  />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <Dialog
          open={inviteOpen}
          onOpenChange={(open) => {
            setInviteOpen(open);
            if (!open) setInviteError(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-primary" /> Quick Invite Resident
              </DialogTitle>
              <DialogDescription>
                Capture Mobile &amp; Email together to auto-enable Resident Portal access and send their onboarding invite via WhatsApp &amp; Email without exposing raw tokens.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={createResident} className="grid sm:grid-cols-2 gap-3.5 pt-2">
              {inviteError && (
                <div className="sm:col-span-2">
                  <Alert variant="destructive">{inviteError}</Alert>
                </div>
              )}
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
                <Label htmlFor="res-phone">Registered Mobile Number (10-15 digits)</Label>
                <Input
                  id="res-phone"
                  required
                  value={newRes.phone}
                  onChange={(e) => setNewRes({ ...newRes, phone: e.target.value })}
                  placeholder="9811223344"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="res-email">
                  Email Address (Portal Login, Rent Bills &amp; Receipts)
                </Label>
                <Input
                  id="res-email"
                  type="email"
                  required={!newRes.noEmailYet}
                  disabled={newRes.noEmailYet}
                  value={newRes.noEmailYet ? "" : newRes.email}
                  onChange={(e) => setNewRes({ ...newRes, email: e.target.value })}
                  placeholder={newRes.noEmailYet ? "Skipped (phone-only)" : "resident@example.com"}
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <label className="flex items-center gap-2 text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRes.noEmailYet}
                    onChange={(e) =>
                      setNewRes({ ...newRes, noEmailYet: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  Resident doesn&apos;t have an email yet (collect during KYC link)
                </label>
                {!newRes.noEmailYet && (
                  <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRes.sendEmailNow}
                      onChange={(e) =>
                        setNewRes({ ...newRes, sendEmailNow: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    Also send onboarding invite via Email
                  </label>
                )}
              </div>
              {!newRes.noEmailYet && newRes.email.trim() && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="res-pass">
                    Portal Login Password (Optional — leave blank to let resident create their own password via onboarding link)
                  </Label>
                  <PasswordInput
                    id="res-pass"
                    minLength={8}
                    value={newRes.portalPassword}
                    onChange={(e) =>
                      setNewRes({ ...newRes, portalPassword: e.target.value })
                    }
                    placeholder="Min 8 characters (optional)"
                  />
                </div>
              )}
              <div className="sm:col-span-2 rounded-xl border border-border/75 bg-muted/20 p-3 space-y-2.5 text-xs">
                <label className="flex items-center gap-2.5 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRes.whatsappSameAsRegistered}
                    onChange={(e) =>
                      setNewRes({
                        ...newRes,
                        whatsappSameAsRegistered: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  WhatsApp number is same as registered mobile
                </label>

                {!newRes.whatsappSameAsRegistered && (
                  <div className="space-y-2.5 pt-1 border-t border-border/60">
                    <div className="space-y-1.5">
                      <Label htmlFor="res-wa-phone">Dedicated WhatsApp Number</Label>
                      <Input
                        id="res-wa-phone"
                        required
                        value={newRes.whatsappPhone}
                        onChange={(e) =>
                          setNewRes({ ...newRes, whatsappPhone: e.target.value })
                        }
                        placeholder="9899887766"
                      />
                    </div>
                    <label className="flex items-center gap-2.5 text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newRes.sendToRegisteredPhone}
                        onChange={(e) =>
                          setNewRes({
                            ...newRes,
                            sendToRegisteredPhone: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                      Also send onboarding invite to registered mobile number
                    </label>
                  </div>
                )}

                <label className="flex items-center gap-2.5 text-muted-foreground cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={newRes.sendWhatsAppNow}
                    onChange={(e) =>
                      setNewRes({ ...newRes, sendWhatsAppNow: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  Send WhatsApp invite right after saving
                </label>
              </div>
              <details className="sm:col-span-2 rounded-xl border border-border/75 bg-muted/25 px-3 py-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                  Optional: Add Emergency / Guardian Contact now
                </summary>
                <div className="mt-3 grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="res-ec-n">Emergency Contact</Label>
                    <Input
                      id="res-ec-n"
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
                      value={newRes.emergencyContactPhone}
                      onChange={(e) =>
                        setNewRes({ ...newRes, emergencyContactPhone: e.target.value })
                      }
                      placeholder="9811000001"
                    />
                  </div>
                </div>
              </details>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInviteOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={submitting}>
                  {newRes.sendWhatsAppNow ? "Invite & Send WhatsApp" : "Create Invite"}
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
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="mig-src">Source of Opening Balance (Register Name)</Label>
                  <Input
                    id="mig-src"
                    value={sourceRegisterName}
                    onChange={(e) => setSourceRegisterName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mig-key">Import Reference Code</Label>
                  <Input
                    id="mig-key"
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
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

              <ActionFeedback
                feedback={migrationFeedback}
                onDismiss={() => setMigrationFeedback(null)}
              />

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

      <ReasonDialog
        open={Boolean(rejectResidentId)}
        onOpenChange={(open) => {
          if (!open) setRejectResidentId(null);
        }}
        title="Request Onboarding Changes"
        description="Explain what details or ID document the resident needs to update before KYC verification."
        confirmLabel="Return to Resident"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (rejectResidentId) await verifyResident(rejectResidentId, "REJECTED", reason);
        }}
      />

      <ResidentInviteShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        context={shareContext}
        onUpdatedContext={(next) => setShareContext(next)}
      />
    </div>
  );
}
