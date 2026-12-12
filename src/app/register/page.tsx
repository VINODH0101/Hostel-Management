"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Building2, CheckCircle2, ShieldCheck } from "lucide-react";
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

export default function RegisterPage() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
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
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "Registration failed");
        setLoading(false);
        return;
      }
      // Keep the loader visible while the dashboard route resolves; it unmounts
      // with this page once navigation completes.
      router.push("/overview");
      router.refresh();
    } catch {
      setError("Failed to connect to server. Your inputs are preserved.");
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-screen flex flex-col justify-center p-4 sm:p-6 bg-background overflow-hidden">
      <AuthLoader
        open={loading}
        title="Creating your organization"
        subtitle="Setting up your property, default blocks, and role templates…"
        badge={form.orgName || null}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 right-1/4 h-96 w-96 rounded-full bg-blue-500/8 blur-3xl"
      />
      <div className="relative w-full max-w-5xl mx-auto space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to HostelOps Home
        </Link>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-4">
            <Card className="bg-gradient-to-br from-blue-600/10 via-indigo-500/5 to-card">
              <CardHeader>
                <Badge variant="occupied" className="w-fit mb-1">
                  14-Day Guided Trial
                </Badge>
                <CardTitle className="text-lg">Launch in under 5 minutes</CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Your organization starts with private, separate data, default blocks/floors, and ready-to-use operations features.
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

          <Card className="lg:col-span-8 shadow-sm">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-xl">
                    Register Organization & First Property
                  </CardTitle>
                  <CardDescription>
                    Choose an accommodation mode to tailor enabled modules without clutter.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-5">
                {error && <Alert variant="destructive">{error}</Alert>}

                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    1. Organization & Owner Account
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="orgName">Organization / Group Name</Label>
                      <Input
                        id="orgName"
                        required
                        autoComplete="organization"
                        value={form.orgName}
                        onChange={(e) => setForm({ ...form, orgName: e.target.value })}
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
                        onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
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
                        onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="contactPhone">Phone Number</Label>
                      <Input
                        id="contactPhone"
                        required
                        autoComplete="tel"
                        value={form.contactPhone}
                        onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                        placeholder="9876543210"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="password">Password (8+ chars)</Label>
                      <PasswordInput
                        id="password"
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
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
                        <option value="PROFESSIONAL">Professional ₹999/mo (14-day trial)</option>
                        <option value="BUSINESS">Business ₹2,499/mo (750 beds)</option>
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
                        onChange={(e) => setForm({ ...form, propertyName: e.target.value })}
                        placeholder="e.g. Emerald PG HSR"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="propertyCode">Short Code</Label>
                      <Input
                        id="propertyCode"
                        required
                        value={form.propertyCode}
                        onChange={(e) => setForm({ ...form, propertyCode: e.target.value })}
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
                        <option value="COLLEGE_HOSTEL">College / University Hostel</option>
                        <option value="SCHOOL_BOARDING">School Boarding (Guardian & Safety)</option>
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
                        onChange={(e) => setForm({ ...form, addressLine: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                  <Link href="/login" className="text-sm text-primary font-medium hover:underline">
                    Already have an account? Sign in
                  </Link>
                  <Button type="submit" size="lg" isLoading={loading}>
                    Create Organization &rarr;
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
