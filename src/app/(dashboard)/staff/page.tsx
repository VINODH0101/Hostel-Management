"use client";

import * as React from "react";
import { ShieldOff, UserCheck } from "lucide-react";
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
import { ReasonDialog } from "@/components/ui/reason-dialog";
import { Select } from "@/components/ui/select";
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
    Array<{ id: string; email: string; fullName: string; role: RoleType; token: string; acceptedAt: string | null }>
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
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const [stRes, prRes] = await Promise.all([
      fetch("/api/staff"),
      fetch("/api/properties"),
    ]);
    if (stRes.ok) {
      const json = await stRes.json();
      setAssignments(json.assignments ?? []);
      setInvites(json.invites ?? []);
      setAuditLogs(json.recentAudit ?? []);
    }
    if (prRes.ok) {
      setProperties((await prRes.json()).properties ?? []);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/staff"), fetch("/api/properties")]).then(
      async ([stRes, prRes]) => {
        if (!active) return;
        if (stRes.ok) {
          const json = await stRes.json();
          setAssignments(json.assignments ?? []);
          setInvites(json.invites ?? []);
          setAuditLogs(json.recentAudit ?? []);
        }
        if (prRes.ok) {
          setProperties((await prRes.json()).properties ?? []);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  async function inviteStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          propertyId: form.propertyId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message ?? "Invite failed");
      setMessage(`Invite link created: /invite/${json.invite.token}`);
      setForm({ fullName: "", email: "", role: "WARDEN", propertyId: "" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function revokeRole(assignmentId: string, reason?: string) {
    if (!reason) {
      setRevokeAssignmentId(assignmentId);
      return;
    }
    setError(null);
    const res = await fetch(`/api/staff/${assignmentId}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error?.message ?? "Revoke failed");
      return;
    }
    toast({
      variant: "info",
      title: "Access revoked",
      description: "Active JWT sessions for this user have been invalidated immediately.",
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Staff Access & Activity</h1>
        <p className="text-sm text-muted-foreground">
          Give each staff member their own login with only the access they need. Removing access signs them out immediately and is recorded in the activity history.
        </p>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-4 w-4 text-primary" /> Invite Individual Staff Member
          </CardTitle>
          <CardDescription>No shared logins. Assign staff to specific properties when needed.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={inviteStaff} className="grid sm:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Email</Label>
              <Input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="space-y-1">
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
            <div className="space-y-1">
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
            <Button type="submit" isLoading={busy}>
              Send Invite
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Staff Roles</CardTitle>
        </CardHeader>
        <CardContent>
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
              {assignments.map((a) => (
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
        </CardContent>
      </Card>

      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Staff Invitations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {invites.map((i) => (
              <div key={i.id} className="flex justify-between rounded border p-2.5">
                <span>
                  {i.fullName} ({i.email}) · {ROLE_LABELS[i.role as RoleType] ?? i.role}
                </span>
                <span className="font-mono">/invite/{i.token}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Activity History (Latest 30)</CardTitle>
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
              {auditLogs.map((l) => (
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
        </CardContent>
      </Card>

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
