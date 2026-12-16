"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Mail,
  RefreshCw,
  ShieldOff,
  Trash2,
  UserCheck,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  PaginationControls,
  usePagination,
  type ServerPaginationMeta,
} from "@/components/ui/pagination-controls";
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIN } from "@/lib/date";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatStatusLabel } from "@/lib/utils";
import { ROLE_LABELS, type RoleType } from "@/lib/rbac/policies";

export default function StaffAndAuditPage() {
  const { toast } = useToast();
  const [revokeAssignmentId, setRevokeAssignmentId] = React.useState<string | null>(
    null
  );
  const [assignments, setAssignments] = React.useState<
    Array<{
      assignmentId: string;
      fullName: string;
      email: string;
      role: RoleType;
      isActive: boolean;
      revokedAt: string | null;
    }>
  >([]);
  const [invites, setInvites] = React.useState<
    Array<{
      id: string;
      email: string;
      fullName: string;
      role: RoleType;
      propertyId: string | null;
      expiresAt: string;
      acceptedAt: string | null;
      revokedAt: string | null;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = React.useState<
    Array<{ id: string; actorRole: string; action: string; entityType: string; reason: string | null; createdAt: string }>
  >([]);
  const [properties, setProperties] = React.useState<Array<{ id: string; name: string }>>([]);
  const [form, setForm] = React.useState({
    fullName: "",
    email: "",
    role: "WARDEN",
    propertyId: "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [inviteFormFeedback, setInviteFormFeedback] =
    React.useState<FeedbackState>(null);
  const [invitesListFeedback, setInvitesListFeedback] =
    React.useState<FeedbackState>(null);
  const [rolesFeedback, setRolesFeedback] = React.useState<FeedbackState>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [busyItemId, setBusyItemId] = React.useState<string | null>(null);
  const [shareInvite, setShareInvite] = React.useState<{
    fullName: string;
    email: string;
    url: string;
    emailProvider?: "resend" | "fallback_log";
    emailSent?: boolean;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = React.useState(false);
  const [staffPagination, setStaffPagination] = React.useState<{
    assignments?: ServerPaginationMeta | null;
    invites?: ServerPaginationMeta | null;
  }>({});

  const load = React.useCallback(async (batchPage = 1) => {
    try {
      const qs = batchPage > 1 ? `?limit=100&page=${batchPage}` : "?limit=100";
      const [stRes, prRes] = await Promise.all([
        fetch(`/api/staff${qs}`),
        fetch("/api/properties"),
      ]);
      if (stRes.ok) {
        const json = await readJsonSafe<{
          assignments?: typeof assignments;
          invites?: typeof invites;
          recentAudit?: typeof auditLogs;
          pagination?: {
            assignments?: ServerPaginationMeta;
            invites?: ServerPaginationMeta;
          };
        }>(stRes);
        if (json) {
          setAssignments(json.assignments ?? []);
          setInvites(json.invites ?? []);
          setAuditLogs(json.recentAudit ?? []);
          setStaffPagination(json.pagination ?? {});
        }
      }
      if (prRes.ok) {
        const pJson = await readJsonSafe<{ properties?: typeof properties }>(prRes);
        if (pJson) setProperties(pJson.properties ?? []);
      }
    } catch (err) {
      setError(toErrorMessage(err, "Unable to load staff records"));
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/staff?limit=100"), fetch("/api/properties")])
      .then(async ([stRes, prRes]) => {
        if (!active) return;
        const [stJson, prJson] = await Promise.all([
          stRes.ok
            ? readJsonSafe<{
                assignments?: typeof assignments;
                invites?: typeof invites;
                recentAudit?: typeof auditLogs;
                pagination?: {
                  assignments?: ServerPaginationMeta;
                  invites?: ServerPaginationMeta;
                };
              }>(stRes)
            : null,
          prRes.ok ? readJsonSafe<{ properties?: typeof properties }>(prRes) : null,
        ]);
        if (!active) return;
        if (stJson) {
          setAssignments(stJson.assignments ?? []);
          setInvites(stJson.invites ?? []);
          setAuditLogs(stJson.recentAudit ?? []);
          setStaffPagination(stJson.pagination ?? {});
        }
        if (prJson) {
          setProperties(prJson.properties ?? []);
        }
      })
      .catch(() => {
        if (active) setError("Unable to load staff access page right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function sendOrRefreshInvite(
    payload: {
      fullName: string;
      email: string;
      role: string;
      propertyId: string | null;
    },
    source: "form" | "list" = "form"
  ) {
    setBusy(true);
    const setTargetFeedback =
      source === "list" ? setInvitesListFeedback : setInviteFormFeedback;
    setTargetFeedback(null);
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await readJsonSafe<{
        invitePath?: string;
        emailDispatch?: { sent?: boolean; provider?: "resend" | "fallback_log" };
      }>(res);
      if (!res.ok || !json?.invitePath) {
        const msg = formatApiErrorMessage(json, "Invite failed");
        setTargetFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not send invite", description: msg });
        return;
      }
      const fullUrl = `${window.location.origin}${json.invitePath}`;
      await navigator.clipboard?.writeText(fullUrl).catch(() => {});
      const emailViaResend =
        json.emailDispatch?.sent && json.emailDispatch.provider === "resend";
      setShareInvite({
        fullName: payload.fullName,
        email: payload.email,
        url: fullUrl,
        emailProvider: json.emailDispatch?.provider,
        emailSent: json.emailDispatch?.sent,
      });
      const okText = emailViaResend
        ? `Password-setup invitation emailed to ${payload.email} and copied to clipboard for ${payload.fullName}.`
        : `Private password-setup link copied to clipboard for ${payload.fullName}. Share it privately or click Email Invite below (configure RESEND_API_KEY + EMAIL_FROM for automatic email delivery).`;
      setTargetFeedback({ type: "success", text: okText });
      toast({
        variant: "success",
        title: emailViaResend ? "Staff invite emailed & copied" : "Staff invite ready",
        description: emailViaResend
          ? `${payload.email} can click the email link to set their password.`
          : `1-step password setup link copied for ${payload.fullName}.`,
      });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Could not create staff invite");
      setTargetFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not send invite", description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function inviteStaff(e: React.FormEvent) {
    e.preventDefault();
    await sendOrRefreshInvite(
      {
        fullName: form.fullName,
        email: form.email,
        role: form.role,
        propertyId: form.propertyId || null,
      },
      "form"
    );
    setForm({ fullName: "", email: "", role: "WARDEN", propertyId: "" });
  }

  async function revokeInvite(inviteId: string) {
    setBusyItemId(inviteId);
    setInvitesListFeedback(null);
    try {
      const res = await fetch(`/api/staff?inviteId=${encodeURIComponent(inviteId)}`, {
        method: "DELETE",
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Could not cancel invite");
        setInvitesListFeedback({ type: "error", text: msg });
        toast({ variant: "error", title: "Could not cancel invite", description: msg });
        return;
      }
      setInvitesListFeedback({ type: "info", text: "Invitation cancelled." });
      toast({ variant: "info", title: "Invitation cancelled" });
      await load();
    } catch (e) {
      const msg = toErrorMessage(e, "Could not cancel invite");
      setInvitesListFeedback({ type: "error", text: msg });
      toast({ variant: "error", title: "Could not cancel invite", description: msg });
    } finally {
      setBusyItemId(null);
    }
  }

  async function revokeRole(assignmentId: string, reason?: string) {
    if (!reason) {
      setRevokeAssignmentId(assignmentId);
      return;
    }
    setBusyItemId(assignmentId);
    setRolesFeedback(null);
    try {
      const res = await fetch(`/api/staff/${assignmentId}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        const msg = formatApiErrorMessage(json, "Revoke failed");
        setRolesFeedback({ type: "error", text: msg });
        throw new Error(msg);
      }
      setRolesFeedback({
        type: "info",
        text: "Access revoked. Active sessions for this user have been ended immediately.",
      });
      toast({
        variant: "info",
        title: "Access revoked",
        description: "Active sign-in sessions for this user have been ended immediately.",
      });
      await load();
    } catch (err) {
      const msg = toErrorMessage(err, "Revoke failed");
      setRolesFeedback({ type: "error", text: msg });
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setBusyItemId(null);
    }
  }

  const assignmentsPager = usePagination(assignments, 10);
  const invitesPager = usePagination(invites, 8);
  const auditPager = usePagination(auditLogs, 10);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Team"
        title="Staff Access & Activity"
        description="Give each staff member their own login with only the access they need. Removing access signs them out immediately and is recorded in the activity history."
      />

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : (
        <>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-4 w-4 text-primary" /> Invite Individual Staff Member
          </CardTitle>
          <CardDescription>No shared logins. Assign staff to specific properties when needed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ActionFeedback
            feedback={inviteFormFeedback}
            onDismiss={() => setInviteFormFeedback(null)}
          />
          <form onSubmit={inviteStaff} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Email</Label>
              <Input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="HOSTEL_ADMIN">Hostel Admin</option>
                <option value="WARDEN">Warden</option>
                <option value="ACCOUNTANT">Accountant</option>
                <option value="SECURITY_STAFF">Security Desk</option>
                <option value="MAINTENANCE_STAFF">Maintenance Staff</option>
                <option value="HOUSEKEEPING_STAFF">Housekeeping Staff</option>
                <option value="MESS_STAFF">Mess Staff</option>
                <option value="MEDICAL_SAFEGUARDING_OFFICER">Medical / Safeguarding</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Assigned Property</Label>
              <Select
                value={form.propertyId}
                onChange={(e) => setForm({ ...form, propertyId: e.target.value })}
              >
                <option value="">All Properties</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" isLoading={busy} className="sm:col-span-2 lg:col-span-1">
              Send Invite
            </Button>
          </form>
          {shareInvite && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-300/70 bg-indigo-50/40 dark:border-indigo-800/70 dark:bg-indigo-950/20 p-3.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-semibold text-primary">
                  Private 1-Step Password &amp; Workspace Setup Ready · {shareInvite.fullName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {shareInvite.emailProvider === "resend" && shareInvite.emailSent
                    ? `An invite email was dispatched to ${shareInvite.email} and the link is copied to your clipboard.`
                    : `Setup link copied to clipboard for ${shareInvite.email}. Send via Email Invite or WhatsApp/chat so they can set their own password (configure RESEND_API_KEY for automatic emailing).`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shareInvite.url);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 1800);
                  }}
                >
                  {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedInvite ? "Copied" : "Copy Private Link"}
                </Button>
                <a
                  href={`mailto:${encodeURIComponent(shareInvite.email)}?subject=${encodeURIComponent("Your HostelOps Staff Invite")}&body=${encodeURIComponent(`Hi ${shareInvite.fullName},\n\nClick this link to set your password and enter HostelOps in one step:\n${shareInvite.url}`)}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-card px-3 text-xs font-medium hover:bg-secondary transition-colors"
                >
                  <Mail className="h-3.5 w-3.5" /> Email Invite
                </a>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShareInvite(null)}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Staff Roles</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ActionFeedback
            feedback={rolesFeedback}
            onDismiss={() => setRolesFeedback(null)}
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assignmentsPager.pagedItems.map((a) => (
                <TableRow key={a.assignmentId}>
                  <TableCell className="font-medium">{a.fullName}</TableCell>
                  <TableCell className="text-xs">{a.email}</TableCell>
                  <TableCell className="text-xs">{ROLE_LABELS[a.role] ?? a.role}</TableCell>
                  <TableCell>
                    <Badge variant={a.isActive ? "vacant" : "maintenance"}>
                      {a.isActive ? "Active" : "Removed"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {a.isActive && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={busyItemId === a.assignmentId}
                        disabled={Boolean(busyItemId)}
                        onClick={() => void revokeRole(a.assignmentId)}
                      >
                        <ShieldOff className="h-3.5 w-3.5" /> Remove Access
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <PaginationControls
            page={assignmentsPager.page}
            totalPages={assignmentsPager.totalPages}
            totalItems={assignmentsPager.totalItems}
            pageSize={assignmentsPager.pageSize}
            onPageChange={assignmentsPager.setPage}
            onPageSizeChange={assignmentsPager.setPageSize}
            itemLabel="staff members"
            serverPagination={staffPagination.assignments}
            onServerPageChange={(nextBatch) => void load(nextBatch)}
          />
        </CardContent>
      </Card>

      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Staff Invitations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <ActionFeedback
              feedback={invitesListFeedback}
              onDismiss={() => setInvitesListFeedback(null)}
            />
            {invitesPager.pagedItems.map((i) => {
              const isPending = !i.acceptedAt && !i.revokedAt;
              return (
                <div
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                >
                  <span>
                    <strong className="text-foreground">{i.fullName}</strong> ({i.email}) ·{" "}
                    {ROLE_LABELS[i.role as RoleType] ?? i.role}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        i.acceptedAt ? "vacant" : i.revokedAt ? "maintenance" : "reserved"
                      }
                    >
                      {i.acceptedAt
                        ? "Accepted"
                        : i.revokedAt
                          ? "Revoked"
                          : `Pending (expires ${formatDateTimeIN(i.expiresAt)})`}
                    </Badge>
                    {isPending && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          disabled={busy}
                          onClick={() =>
                            void sendOrRefreshInvite(
                              {
                                fullName: i.fullName,
                                email: i.email,
                                role: i.role,
                                propertyId: i.propertyId ?? null,
                              },
                              "list"
                            )
                          }
                        >
                          <RefreshCw className="h-3 w-3" /> Refresh Link
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px] text-destructive"
                          isLoading={busyItemId === i.id}
                          disabled={busy || Boolean(busyItemId)}
                          onClick={() => void revokeInvite(i.id)}
                        >
                          <Trash2 className="h-3 w-3" /> Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            <PaginationControls
              page={invitesPager.page}
              totalPages={invitesPager.totalPages}
              totalItems={invitesPager.totalItems}
              pageSize={invitesPager.pageSize}
              onPageChange={invitesPager.setPage}
              onPageSizeChange={invitesPager.setPageSize}
              pageSizeOptions={[5, 8, 15, 25]}
              itemLabel="invitations"
              serverPagination={staffPagination.invites}
              onServerPageChange={(nextBatch) => void load(nextBatch)}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Activity History ({auditLogs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Staff Role</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Record</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {auditPager.pagedItems.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="text-xs">{formatDateTimeIN(l.createdAt)}</TableCell>
                  <TableCell className="text-xs">{ROLE_LABELS[l.actorRole as RoleType] ?? formatStatusLabel(l.actorRole)}</TableCell>
                  <TableCell className="font-mono text-xs">{formatStatusLabel(l.action)}</TableCell>
                  <TableCell className="text-xs">{formatStatusLabel(l.entityType)}</TableCell>
                  <TableCell className="text-xs">{l.reason ?? "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <PaginationControls
            page={auditPager.page}
            totalPages={auditPager.totalPages}
            totalItems={auditPager.totalItems}
            pageSize={auditPager.pageSize}
            onPageChange={auditPager.setPage}
            onPageSizeChange={auditPager.setPageSize}
            itemLabel="activity events"
          />
        </CardContent>
      </Card>
        </>
      )}

      <ReasonDialog
        open={Boolean(revokeAssignmentId)}
        onOpenChange={(open) => {
          if (!open) setRevokeAssignmentId(null);
        }}
        title="Remove Staff Access"
        description="Removing this role signs the staff member out of all active sessions immediately."
        confirmLabel="Remove Access Now"
        confirmVariant="destructive"
        onConfirm={async (reason) => {
          if (revokeAssignmentId) await revokeRole(revokeAssignmentId, reason);
        }}
      />
    </div>
  );
}
