"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, CheckCircle2, MailCheck, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { AuthLoader } from "@/components/ui/auth-loader";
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
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { formatApiErrorMessage, readJsonSafe } from "@/lib/http";

export function SignUpForm({
  onSwitchToSignIn,
}: {
  onSwitchToSignIn?: () => void;
}) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [registeredInfo, setRegisteredInfo] = React.useState<{
    email: string;
    devVerificationUrl?: string;
  } | null>(null);
  const [resending, setResending] = React.useState(false);
  const [resendMessage, setResendMessage] = React.useState<string | null>(null);
  const [form, setForm] = React.useState({
    orgName: "",
    ownerName: "",
    contactEmail: "",
    contactPhone: "",
    password: "",
    propertyName: "",
    propertyCode: "",
    mode: "PG",
    city: "",
    state: "",
    addressLine: "",
    tier: "PROFESSIONAL",
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await readJsonSafe<{
        email?: string;
        devVerificationUrl?: string;
      }>(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(data, "Registration failed"));
        setLoading(false);
        return;
      }
      setRegisteredInfo({
        email: data?.email ?? form.contactEmail,
        devVerificationUrl: data?.devVerificationUrl,
      });
      setLoading(false);
    } catch {
      setError("Failed to connect to server. Your inputs are preserved.");
      setLoading(false);
    }
  }

  async function handleResend() {
    if (!registeredInfo) return;
    setResending(true);
    setResendMessage(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: registeredInfo.email }),
      });
      const data = await readJsonSafe<{
        message?: string;
        devVerificationUrl?: string;
      }>(res);
      if (!res.ok) {
        setResendMessage(
          formatApiErrorMessage(
            data,
            "Unable to resend verification link right now."
          )
        );
        return;
      }
      setResendMessage(data?.message ?? "Verification email resent.");
      if (data?.devVerificationUrl) {
        setRegisteredInfo((prev) =>
          prev ? { ...prev, devVerificationUrl: data.devVerificationUrl } : prev
        );
      }
    } catch {
      setResendMessage("Unable to resend verification link right now.");
    } finally {
      setResending(false);
    }
  }

  return (
    <>
      <AuthLoader
        open={loading}
        title="Creating your organization"
        subtitle="Setting up your property, default blocks, and role templates…"
        badge={form.orgName || null}
      />

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-4">
          <Card className="bg-gradient-to-br from-blue-600/10 via-indigo-500/5 to-card">
            <CardHeader>
              <Badge variant="occupied" className="w-fit mb-1">
                14-Day Guided Trial
              </Badge>
              <CardTitle className="text-lg">Launch in under 5 minutes</CardTitle>
              <CardDescription className="text-xs leading-relaxed">
                Your organization starts with private, separate data, default
                blocks/floors, and ready-to-use operations features.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs text-muted-foreground">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0 mt-0.5" />
                <span>Real-time bed reservations with double-booking protection</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0 mt-0.5" />
                <span>Security deposits tracked separately from operating revenue</span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <span>Data exports remain unlocked under all plans</span>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-8 shadow-md border-border/85">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-xl">
                  Register Organization &amp; First Property
                </CardTitle>
                <CardDescription>
                  Choose an accommodation mode to tailor enabled modules without clutter.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {registeredInfo ? (
              <div className="space-y-4 py-2">
                <Alert className="border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-100">
                  <div className="flex items-start gap-2.5">
                    <MailCheck className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-semibold text-sm">
                        Check your inbox to verify your email
                      </p>
                      <p className="text-xs mt-1">
                        We sent an activation link to{" "}
                        <strong>{registeredInfo.email}</strong>. Click the link
                        within 24 hours before signing in.
                      </p>
                    </div>
                  </div>
                </Alert>

                {registeredInfo.devVerificationUrl && (
                  <div className="rounded-lg border p-3 text-xs space-y-1 bg-muted/40">
                    <p className="font-medium">Development verification shortcut:</p>
                    <a
                      href={registeredInfo.devVerificationUrl}
                      className="text-primary underline break-all"
                    >
                      {registeredInfo.devVerificationUrl}
                    </a>
                  </div>
                )}

                {resendMessage && <Alert>{resendMessage}</Alert>}

                <div className="flex flex-wrap gap-2">
                  {onSwitchToSignIn ? (
                    <Button type="button" onClick={onSwitchToSignIn}>
                      Go to Sign In &rarr;
                    </Button>
                  ) : (
                    <Button asChild>
                      <Link href="/login">Go to Sign In &rarr;</Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    isLoading={resending}
                    onClick={() => void handleResend()}
                  >
                    Resend Verification Email
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {error && <Alert variant="destructive">{error}</Alert>}

                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    1. Organization &amp; Owner Account
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="orgName">Organization / Group Name</Label>
                      <Input
                        id="orgName"
                        required
                        autoComplete="organization"
                        value={form.orgName}
                        onChange={(e) =>
                          setForm({ ...form, orgName: e.target.value })
                        }
                        placeholder="e.g. Emerald Stays Pvt Ltd"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ownerName">Owner Full Name</Label>
                      <Input
                        id="ownerName"
                        required
                        autoComplete="name"
                        value={form.ownerName}
                        onChange={(e) =>
                          setForm({ ...form, ownerName: e.target.value })
                        }
                        placeholder="e.g. Rajesh Nair"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="contactEmail">Owner Email</Label>
                      <Input
                        id="contactEmail"
                        type="email"
                        required
                        autoComplete="email"
                        value={form.contactEmail}
                        onChange={(e) =>
                          setForm({ ...form, contactEmail: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="contactPhone">Phone Number</Label>
                      <Input
                        id="contactPhone"
                        required
                        autoComplete="tel"
                        value={form.contactPhone}
                        onChange={(e) =>
                          setForm({ ...form, contactPhone: e.target.value })
                        }
                        placeholder="9876543210"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="signup-password">Password (8+ chars)</Label>
                      <PasswordInput
                        id="signup-password"
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) =>
                          setForm({ ...form, password: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tier">Subscription Tier</Label>
                      <Select
                        id="tier"
                        value={form.tier}
                        onChange={(e) => setForm({ ...form, tier: e.target.value })}
                      >
                        <option value="FREE">Free (10 beds, 1 property)</option>
                        <option value="STARTER">Starter ₹399/mo (50 beds)</option>
                        <option value="PROFESSIONAL">
                          Professional ₹999/mo (14-day trial)
                        </option>
                        <option value="BUSINESS">
                          Business ₹2,499/mo (750 beds)
                        </option>
                      </Select>
                    </div>
                  </div>
                </div>

                <div className="border-t pt-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    2. First Property Setup
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="propertyName">Property Name</Label>
                      <Input
                        id="propertyName"
                        required
                        value={form.propertyName}
                        onChange={(e) =>
                          setForm({ ...form, propertyName: e.target.value })
                        }
                        placeholder="e.g. Emerald PG HSR"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="propertyCode">Short Code</Label>
                      <Input
                        id="propertyCode"
                        required
                        value={form.propertyCode}
                        onChange={(e) =>
                          setForm({ ...form, propertyCode: e.target.value })
                        }
                        placeholder="EMR-HSR"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="mode">Accommodation Mode</Label>
                      <Select
                        id="mode"
                        value={form.mode}
                        onChange={(e) => setForm({ ...form, mode: e.target.value })}
                      >
                        <option value="PG">Paying Guest (PG)</option>
                        <option value="PRIVATE_HOSTEL">Private Hostel</option>
                        <option value="CO_LIVING">Co-Living Portfolio</option>
                        <option value="COLLEGE_HOSTEL">
                          College / University Hostel
                        </option>
                        <option value="SCHOOL_BOARDING">
                          School Boarding (Guardian &amp; Safety)
                        </option>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="city">City</Label>
                      <Input
                        id="city"
                        required
                        autoComplete="address-level2"
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="state">State</Label>
                      <Input
                        id="state"
                        required
                        autoComplete="address-level1"
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="addressLine">Street Address</Label>
                      <Input
                        id="addressLine"
                        required
                        autoComplete="street-address"
                        value={form.addressLine}
                        onChange={(e) =>
                          setForm({ ...form, addressLine: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                  {onSwitchToSignIn ? (
                    <button
                      type="button"
                      onClick={onSwitchToSignIn}
                      className="text-sm text-primary font-medium hover:underline cursor-pointer"
                    >
                      Already have an account? Sign in
                    </button>
                  ) : (
                    <Link
                      href="/login"
                      className="text-sm text-primary font-medium hover:underline"
                    >
                      Already have an account? Sign in
                    </Link>
                  )}
                  <Button type="submit" size="lg" isLoading={loading}>
                    Create Organization &rarr;
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
