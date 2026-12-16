"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, PlayCircle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { AuthLoader } from "@/components/ui/auth-loader";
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
import {
  formatApiErrorMessage,
  readJsonSafe,
  toErrorMessage,
} from "@/lib/http";
import { getDefaultHomeRoute, type RoleType } from "@/lib/rbac/policies";

export function SignInForm({
  showDemo,
  onSwitchToSignUp,
}: {
  showDemo: boolean;
  onSwitchToSignUp?: () => void;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = React.useState(false);
  const [resendNotice, setResendNotice] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNeedsVerification(false);
    setResendNotice(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await readJsonSafe<{
        activeRole?: RoleType;
        error?: { code?: string; message?: string };
      }>(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(data, "Sign in failed"));
        if (data?.error?.code === "EMAIL_NOT_VERIFIED") {
          setNeedsVerification(true);
        }
        setLoading(false);
        return;
      }

      if (data?.activeRole) {
        router.replace(getDefaultHomeRoute(data.activeRole));
      } else {
        const meRes = await fetch("/api/auth/me");
        const meData = await readJsonSafe<{
          user?: { activeRole?: RoleType };
        }>(meRes);
        router.replace(getDefaultHomeRoute(meData?.user?.activeRole));
      }
      router.refresh();
    } catch (err) {
      setError(
        toErrorMessage(
          err,
          "Could not sign in. Please check your connection and try again."
        )
      );
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!email.trim()) return;
    setResending(true);
    setResendNotice(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await readJsonSafe<{ message?: string }>(res);
      if (!res.ok) {
        setResendNotice(
          formatApiErrorMessage(
            data,
            "Unable to resend verification email right now."
          )
        );
        return;
      }
      setResendNotice(data?.message ?? "Verification email dispatched.");
    } catch (err) {
      setResendNotice(
        toErrorMessage(err, "Unable to resend verification email right now.")
      );
    } finally {
      setResending(false);
    }
  }

  return (
    <>
      <AuthLoader
        open={loading}
        title="Signing you in"
        subtitle="Verifying your credentials and loading your workspace…"
        badge={loading ? email || null : null}
      />

      <Card className="shadow-md border-border/85">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg tracking-tight">
                Sign in to HostelOps
              </CardTitle>
              <CardDescription className="text-xs">
                Sign in to your organization, staff, resident, or guardian portal
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            {error && <Alert variant="destructive">{error}</Alert>}
            {needsVerification && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-800/70 dark:bg-amber-950/30">
                <p className="text-foreground">
                  Your email address must be verified before signing in.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  isLoading={resending}
                  onClick={() => void handleResendVerification()}
                >
                  Resend Verification Email
                </Button>
                {resendNotice && (
                  <p className="text-primary font-medium">{resendNotice}</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@hostel.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="password">Password</Label>
                <Link
                  href="/reset-password"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Forgot or set password?
                </Link>
              </div>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <Button type="submit" className="w-full" isLoading={loading}>
              Sign In
            </Button>
          </form>

          <div className="mt-5 pt-4 border-t border-border/75 text-xs text-muted-foreground space-y-2">
            {onSwitchToSignUp ? (
              <button
                type="button"
                onClick={onSwitchToSignUp}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 font-medium text-primary hover:bg-primary/6 transition-colors cursor-pointer"
              >
                <span>+ New here? Create organization &amp; property</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <Link
                href="/register"
                className="flex items-center justify-between rounded-lg px-2 py-1.5 font-medium text-primary hover:bg-primary/6 transition-colors"
              >
                <span>+ Register new organization &amp; property</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}

            <Link
              href="/verify-email"
              className="flex items-center justify-between rounded-lg px-2 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            >
              <span>Verify account email address</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            {showDemo && (
              <Link
                href="/demo"
                className="flex items-center justify-between rounded-lg px-2 py-1.5 font-medium text-teal-700 hover:bg-teal-50/70 dark:text-teal-300 dark:hover:bg-teal-950/30 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <PlayCircle className="h-3.5 w-3.5" /> Try 15-role Live Interactive Demo
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
