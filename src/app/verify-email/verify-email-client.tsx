"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, MailCheck, ShieldAlert } from "lucide-react";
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
import { formatApiErrorMessage, readJsonSafe } from "@/lib/http";

export function VerifyEmailClient({ initialToken }: { initialToken?: string }) {
  const [status, setStatus] = React.useState<
    "idle" | "verifying" | "verified" | "error"
  >(initialToken ? "verifying" : "idle");
  const [message, setMessage] = React.useState<string | null>(null);
  const [verifiedEmail, setVerifiedEmail] = React.useState<string | null>(null);

  const [resendEmail, setResendEmail] = React.useState("");
  const [resending, setResending] = React.useState(false);
  const [resendMessage, setResendMessage] = React.useState<string | null>(null);
  const [devUrl, setDevUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!initialToken) return;
    let active = true;

    async function verify() {
      setStatus("verifying");
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: initialToken }),
        });
        const data = await readJsonSafe<{ verified?: { email?: string } }>(res);
        if (!active) return;

        if (!res.ok) {
          setStatus("error");
          setMessage(formatApiErrorMessage(data, "Verification link is invalid or expired."));
          return;
        }
        setStatus("verified");
        setVerifiedEmail(data?.verified?.email ?? null);
        setMessage("Your email address has been verified. You can now sign in.");
      } catch {
        if (!active) return;
        setStatus("error");
        setMessage("Failed to verify email. Please try again.");
      }
    }

    void verify();
    return () => {
      active = false;
    };
  }, [initialToken]);

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setResending(true);
    setResendMessage(null);
    setDevUrl(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail }),
      });
      const data = await readJsonSafe<{ message?: string; devVerificationUrl?: string }>(res);
      if (!res.ok) {
        setResendMessage(formatApiErrorMessage(data, "Could not resend verification email."));
      } else {
        setResendMessage(data?.message ?? "Verification email dispatched.");
        if (data?.devVerificationUrl) {
          setDevUrl(data.devVerificationUrl);
        }
      }
    } catch {
      setResendMessage("Network error while requesting verification email.");
    } finally {
      setResending(false);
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

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <MailCheck className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-lg">Email Verification</CardTitle>
                <CardDescription className="text-xs">
                  Confirm your HostelOps workspace email
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {status === "verifying" && (
              <Alert>Verifying your email address, please wait…</Alert>
            )}

            {status === "verified" && (
              <div className="space-y-3">
                <Alert className="border-emerald-200 bg-emerald-50/70 text-emerald-950">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-medium">Email verified successfully</p>
                      <p className="text-xs mt-0.5">
                        {verifiedEmail ? `Account ${verifiedEmail} is now active.` : message}
                      </p>
                    </div>
                  </div>
                </Alert>
                <Button asChild className="w-full">
                  <Link href="/login">Proceed to Sign In &rarr;</Link>
                </Button>
              </div>
            )}

            {status === "error" && (
              <Alert variant="destructive">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{message}</span>
                </div>
              </Alert>
            )}

            {status !== "verified" && (
              <form className="space-y-3 pt-2 border-t" onSubmit={handleResend}>
                <p className="text-xs text-muted-foreground">
                  Need a fresh verification link? Enter your registered email below.
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="resend-email">Email Address</Label>
                  <Input
                    id="resend-email"
                    type="email"
                    required
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="owner@yourhostel.in"
                  />
                </div>
                <Button type="submit" className="w-full" variant="outline" isLoading={resending}>
                  Resend Verification Link
                </Button>
                {resendMessage && <Alert>{resendMessage}</Alert>}
                {devUrl && (
                  <p className="text-xs break-all">
                    Dev verification link:{" "}
                    <a href={devUrl} className="text-primary underline">
                      {devUrl}
                    </a>
                  </p>
                )}
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
