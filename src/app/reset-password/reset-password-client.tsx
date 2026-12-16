"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound, Mail, ShieldAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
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
import { PasswordInput } from "@/components/ui/password-input";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";

export function ResetPasswordClient({
  initialToken,
  initialEmail,
}: {
  initialToken?: string;
  initialEmail?: string;
}) {
  const [tokenState, setTokenState] = React.useState<
    "none" | "checking" | "ready" | "saved" | "invalid"
  >(initialToken ? "checking" : "none");
  const [accountInfo, setAccountInfo] = React.useState<{
    email: string;
    fullName: string;
  } | null>(null);
  const [tokenError, setTokenError] = React.useState<string | null>(null);

  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [savingPassword, setSavingPassword] = React.useState(false);

  const [requestEmail, setRequestEmail] = React.useState(initialEmail ?? "");
  const [requestingLink, setRequestingLink] = React.useState(false);
  const [requestMessage, setRequestMessage] = React.useState<string | null>(null);
  const [requestError, setRequestError] = React.useState<string | null>(null);
  const [devResetUrl, setDevResetUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!initialToken) return;
    let active = true;
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(initialToken)}`)
      .then(async (res) => {
        const json = await readJsonSafe<{
          account?: { email: string; fullName: string };
        }>(res);
        if (!active) return;
        if (!res.ok || !json?.account) {
          setTokenState("invalid");
          setTokenError(
            formatApiErrorMessage(json, "Password setup link is invalid or expired.")
          );
          return;
        }
        setAccountInfo(json.account);
        setRequestEmail(json.account.email);
        setTokenState("ready");
      })
      .catch(() => {
        if (!active) return;
        setTokenState("invalid");
        setTokenError("Unable to verify your password setup link.");
      });
    return () => {
      active = false;
    };
  }, [initialToken]);

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!initialToken) return;
    if (password.length < 8) {
      setTokenError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setTokenError("Passwords do not match. Please enter the same password twice.");
      return;
    }

    setSavingPassword(true);
    setTokenError(null);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: initialToken, password }),
      });
      const json = await readJsonSafe<{ email?: string; fullName?: string }>(res);
      if (!res.ok) {
        setTokenError(formatApiErrorMessage(json, "Could not update password."));
        return;
      }
      if (json?.email) {
        setAccountInfo({
          email: json.email,
          fullName: json.fullName ?? accountInfo?.fullName ?? "",
        });
      }
      setTokenState("saved");
    } catch (err) {
      setTokenError(toErrorMessage(err, "Could not update password."));
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleRequestResetLink(e: React.FormEvent) {
    e.preventDefault();
    setRequestingLink(true);
    setRequestError(null);
    setRequestMessage(null);
    setDevResetUrl(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: requestEmail }),
      });
      const json = await readJsonSafe<{
        message?: string;
        devResetUrl?: string;
      }>(res);
      if (!res.ok) {
        setRequestError(
          formatApiErrorMessage(json, "Could not send password setup link.")
        );
        return;
      }
      setRequestMessage(
        json?.message ??
          "If an active account exists for that email, a password setup link has been sent."
      );
      if (json?.devResetUrl) {
        setDevResetUrl(json.devResetUrl);
      }
    } catch (err) {
      setRequestError(toErrorMessage(err, "Network error while requesting link."));
    } finally {
      setRequestingLink(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center p-4 sm:p-6 bg-background">
      <div className="w-full max-w-md mx-auto space-y-4">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
        </Link>

        {tokenState === "checking" ? (
          <CardGridSkeleton count={1} />
        ) : (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">
                    {tokenState === "ready" || tokenState === "saved"
                      ? "Set Your Portal Password"
                      : "Set or Reset Password"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Works for Staff, Hostel Owners, Residents &amp; Guardians
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {tokenState === "saved" && (
                <div className="space-y-3">
                  <Alert className="border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-100">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-semibold">Portal password updated</p>
                        <p className="text-xs mt-0.5">
                          Sign in at <strong>/login</strong> using{" "}
                          <span className="font-mono">{accountInfo?.email}</span> and your new password.
                        </p>
                      </div>
                    </div>
                  </Alert>
                  <Button asChild className="w-full">
                    <Link href="/login">Proceed to Sign In &rarr;</Link>
                  </Button>
                </div>
              )}

              {tokenState === "ready" && accountInfo && (
                <form onSubmit={handleSavePassword} className="space-y-4">
                  <div className="rounded-xl border border-border/80 bg-muted/35 p-3 text-xs space-y-1">
                    <p className="font-semibold text-foreground">{accountInfo.fullName}</p>
                    <p className="text-muted-foreground">
                      Portal email: <span className="font-mono text-foreground">{accountInfo.email}</span>
                    </p>
                  </div>

                  {tokenError && <Alert variant="destructive">{tokenError}</Alert>}

                  <div className="space-y-1.5">
                    <Label htmlFor="new-pwd">Create New Password (min 8 chars)</Label>
                    <PasswordInput
                      id="new-pwd"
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
                    <Label htmlFor="confirm-pwd">Confirm Password</Label>
                    <PasswordInput
                      id="confirm-pwd"
                      minLength={8}
                      required
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" isLoading={savingPassword}>
                    Save Password &amp; Continue
                  </Button>
                </form>
              )}

              {tokenState === "invalid" && tokenError && (
                <Alert variant="destructive">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{tokenError}</span>
                  </div>
                </Alert>
              )}

              {(tokenState === "none" || tokenState === "invalid") && (
                <form
                  onSubmit={handleRequestResetLink}
                  className={tokenState === "invalid" ? "space-y-4 pt-3 border-t" : "space-y-4"}
                >
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Enter your registered email address and we&apos;ll send a private one-time link so you can set or reset your login password.
                  </p>

                  {requestError && <Alert variant="destructive">{requestError}</Alert>}
                  {requestMessage && <Alert variant="success">{requestMessage}</Alert>}

                  <div className="space-y-1.5">
                    <Label htmlFor="reset-email">Registered Email Address</Label>
                    <Input
                      id="reset-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={requestEmail}
                      onChange={(e) => setRequestEmail(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" isLoading={requestingLink}>
                    <Mail className="h-4 w-4" /> Send Password Setup Link
                  </Button>

                  {devResetUrl && (
                    <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3 text-xs space-y-1 dark:border-indigo-900/60 dark:bg-indigo-950/30">
                      <p className="font-medium text-foreground">
                        Development / Local Preview Link:
                      </p>
                      <a
                        href={devResetUrl}
                        className="text-primary font-medium underline break-all"
                      >
                        Open Password Setup Page
                      </a>
                    </div>
                  )}
                </form>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
