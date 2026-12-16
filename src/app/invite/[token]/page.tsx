"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Building2, KeyRound, ShieldCheck } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";

type InvitePreview = {
  fullName: string;
  email: string;
  role: string;
  roleLabel: string;
  organizationName: string;
  propertyName: string;
  expiresAt: string;
};

export default function AcceptStaffInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [preview, setPreview] = React.useState<InvitePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = React.useState(true);
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/staff/accept?token=${encodeURIComponent(params.token)}`)
      .then(async (res) => {
        const json = await readJsonSafe<{ invite?: InvitePreview }>(res);
        if (!active) return;
        if (!res.ok || !json?.invite) {
          setError(formatApiErrorMessage(json, "Invitation is invalid or expired"));
          return;
        }
        setPreview(json.invite);
      })
      .catch(() => {
        if (active) setError("Unable to load invitation details");
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [params.token]);

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please enter the same password twice.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/staff/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: params.token, password }),
      });
      const data = await readJsonSafe<{ redirectTo?: string }>(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(data, "Could not accept invitation"));
        return;
      }
      router.push(data?.redirectTo || "/overview");
    } catch (err) {
      setError(toErrorMessage(err, "Could not accept invitation"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      {loadingPreview ? (
        <div className="w-full max-w-md">
          <CardGridSkeleton count={1} />
        </div>
      ) : (
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white flex items-center justify-center mb-2 shadow-sm">
              <KeyRound className="h-5 w-5" />
            </div>
            <CardTitle>
              {preview ? `Welcome, ${preview.fullName}` : "Accept Staff Invitation"}
            </CardTitle>
            <CardDescription>
              {preview
                ? `Set one password to activate your account and enter ${preview.organizationName} right away.`
                : "Set a personal password to activate your staff account."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {preview && (
              <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/45 p-3 text-xs space-y-1.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5 text-foreground">
                    <Building2 className="h-3.5 w-3.5 text-primary" />
                    {preview.organizationName}
                  </span>
                  <Badge variant="occupied">{preview.roleLabel}</Badge>
                </div>
                <p className="text-muted-foreground">
                  Scope: <strong className="text-foreground">{preview.propertyName}</strong> ·{" "}
                  <span className="font-mono">{preview.email}</span>
                </p>
              </div>
            )}

            <form onSubmit={handleAccept} className="space-y-4">
              {error && <Alert variant="destructive">{error}</Alert>}
              {preview && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-pass">Create Personal Password (min 8 chars)</Label>
                    <PasswordInput
                      id="invite-pass"
                      minLength={8}
                      required
                      autoFocus
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-pass-confirm">Confirm Password</Label>
                    <PasswordInput
                      id="invite-pass-confirm"
                      minLength={8}
                      required
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    After activation, sign in anytime at <strong>/login</strong> with email{" "}
                    <span className="font-mono text-foreground">{preview.email}</span> and this password.
                  </p>
                  <Button type="submit" className="w-full" isLoading={loading}>
                    Set Password &amp; Open Workspace &rarr;
                  </Button>
                </>
              )}
            </form>
            <div className="pt-3 border-t flex items-center justify-between text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Instant single-step setup
              </span>
              <Link href="/login" className="text-primary font-medium hover:underline">
                Back to Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
