"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, FileUp, ShieldCheck } from "lucide-react";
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
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
import { formatApiErrorMessage, readJsonSafe, toErrorMessage } from "@/lib/http";
import { formatStatusLabel } from "@/lib/utils";

type OnboardingData = {
  resident: {
    id: string;
    fullName: string;
    phone: string;
    email: string | null;
    emergencyContactName: string;
    emergencyContactPhone: string;
    onboardingStatus: string;
    verificationNotes: string | null;
    agreementAcceptedAt: string | null;
    hasPortalAccount?: boolean;
  };
  property: {
    name: string;
    city: string;
    rulesText: string;
  } | null;
  documents: Array<{
    id: string;
    docType: string;
    originalFilename: string;
    verificationStatus: string;
    rejectionReason: string | null;
  }>;
};

export default function ResumableOnboardingPage() {
  const params = useParams<{ token: string }>();
  const [data, setData] = React.useState<OnboardingData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [form, setForm] = React.useState({
    fullName: "",
    email: "",
    portalPassword: "",
    confirmPortalPassword: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    acceptAgreement: true,
  });
  const [docType, setDocType] = React.useState("COLLEGE_ID");
  const [docRefMasked, setDocRefMasked] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/onboarding/${params.token}`);
      const json = await readJsonSafe<OnboardingData>(res);
      if (!res.ok || !json) {
        setError(formatApiErrorMessage(json, "Onboarding link not found"));
        return;
      }
      setData(json);
      setForm({
        fullName: json.resident.fullName,
        email: json.resident.email ?? "",
        portalPassword: "",
        confirmPortalPassword: "",
        emergencyContactName: json.resident.emergencyContactName ?? "",
        emergencyContactPhone: json.resident.emergencyContactPhone ?? "",
        acceptAgreement: true,
      });
    } catch {
      setError("Unable to load onboarding details right now.");
    } finally {
      setLoading(false);
    }
  }, [params.token]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/onboarding/${params.token}`)
      .then(async (res) => {
        const json = await readJsonSafe<OnboardingData>(res);
        if (!active) return;
        if (!res.ok || !json) {
          setError(formatApiErrorMessage(json, "Onboarding link not found"));
          return;
        }
        setData(json);
        setForm({
          fullName: json.resident.fullName,
          email: json.resident.email ?? "",
          portalPassword: "",
          confirmPortalPassword: "",
          emergencyContactName: json.resident.emergencyContactName ?? "",
          emergencyContactPhone: json.resident.emergencyContactPhone ?? "",
          acceptAgreement: true,
        });
      })
      .catch(() => {
        if (active) setError("Unable to load onboarding page right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.token]);

  async function submitOnboarding(submitForVerification: boolean) {
    if (submitForVerification && !form.email.trim()) {
      setError("Please enter your email address so we can activate your Resident Portal and send rent receipts.");
      return;
    }
    const pwd = form.portalPassword.trim();
    if (submitForVerification && !data?.resident.hasPortalAccount && !pwd) {
      setError("Please create a Resident Portal password (at least 8 characters) before submitting.");
      return;
    }
    if (pwd && pwd.length < 8) {
      setError("Portal password must be at least 8 characters long.");
      return;
    }
    if (pwd && pwd !== form.confirmPortalPassword) {
      setError("Portal passwords do not match. Please enter the same password twice.");
      return;
    }
    if (submitForVerification && !form.acceptAgreement) {
      setError("Please confirm the house rules & privacy notice to complete onboarding.");
      return;
    }

    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      // Upload attached ID file automatically inside the same click so the resident never submits twice.
      if (file) {
        const fd = new FormData();
        fd.set("file", file);
        fd.set("docType", docType);
        if (docRefMasked) fd.set("docRefMasked", docRefMasked);

        const uploadRes = await fetch(`/api/onboarding/${params.token}`, {
          method: "POST",
          body: fd,
        });
        const uploadJson = await readJsonSafe(uploadRes);
        if (!uploadRes.ok) {
          setError(formatApiErrorMessage(uploadJson, "Document upload failed"));
          return;
        }
        setFile(null);
      }

      const res = await fetch(`/api/onboarding/${params.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email || undefined,
          portalPassword: form.portalPassword || undefined,
          emergencyContactName: form.emergencyContactName,
          emergencyContactPhone: form.emergencyContactPhone,
          acceptAgreement: form.acceptAgreement,
          submitForVerification,
        }),
      });
      const json = await readJsonSafe(res);
      if (!res.ok) {
        setError(formatApiErrorMessage(json, "Could not save onboarding step"));
        return;
      }
      setMessage(
        submitForVerification
          ? "Onboarding completed! Our hostel team will confirm your profile shortly."
          : "Draft saved! You can close and finish anytime using this link."
      );
      await load();
    } catch (err) {
      setError(toErrorMessage(err, "Could not save onboarding step"));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen p-6 max-w-2xl mx-auto">
        <CardGridSkeleton count={2} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Alert variant="destructive">{error ?? "Invalid onboarding link"}</Alert>
      </div>
    );
  }

  const isCompleted =
    data.resident.onboardingStatus === "SUBMITTED" ||
    data.resident.onboardingStatus === "VERIFIED";

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="max-w-xl mx-auto space-y-5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <Link href="/" className="font-semibold text-foreground hover:text-primary">
            HostelOps Express Check-In
          </Link>
          <span className="flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Takes under 60 seconds
          </span>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Welcome, {data.resident.fullName}</CardTitle>
                <CardDescription>
                  {data.property?.name} ({data.property?.city}) · Quick self-onboarding
                </CardDescription>
              </div>
              <Badge variant={isCompleted ? "vacant" : "occupied"}>
                {formatStatusLabel(data.resident.onboardingStatus)}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {error && <Alert variant="destructive">{error}</Alert>}
            {message && <Alert variant="success">{message}</Alert>}
            {data.resident.onboardingStatus === "REJECTED" && (
              <Alert variant="warning" title="Verification Retry Requested">
                {data.resident.verificationNotes ??
                  "Please upload a clearer photo of your ID and submit again."}
              </Alert>
            )}

            {isCompleted ? (
              <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/25">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <p className="font-semibold text-emerald-950 dark:text-emerald-100">
                      {data.resident.onboardingStatus === "VERIFIED"
                        ? "KYC Verified & Onboarding Complete!"
                        : "Onboarding Submitted — Waiting for Desk Verification"}
                    </p>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1 leading-relaxed">
                      {data.resident.onboardingStatus === "VERIFIED"
                        ? `Your KYC is verified and Resident Portal login (${data.resident.email ?? "registered email"}) is active. Sign in anytime at /login.`
                        : data.resident.hasPortalAccount
                          ? `Your Resident Portal login (${data.resident.email ?? "registered email"}) is active. Next, your hostel manager reviews your profile (and any uploaded ID) in Residents & Import and clicks "Verify KYC".`
                          : "Our hostel desk has received your submission and will mark your KYC verified shortly."}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link href="/login">Sign In to Resident Portal</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/reset-password${data.resident.email ? `?email=${encodeURIComponent(data.resident.email)}` : ""}`}>
                      Set / Reset Password
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitOnboarding(true);
                }}
                className="space-y-4"
              >
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-name">Full Name</Label>
                    <Input
                      id="onb-name"
                      required
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-email">Email Address (for Portal Login &amp; Receipts)</Label>
                    <Input
                      id="onb-email"
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 space-y-3 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        {data.resident.hasPortalAccount
                          ? "Resident Portal Password (Optional update)"
                          : "Create Your Resident Portal Password"}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {data.resident.hasPortalAccount
                          ? `Your portal login (${form.email || data.resident.email || "email above"}) is ready. Leave blank to keep your existing password, or enter a new password below.`
                          : `You will sign in at /login using ${form.email || "the email above"} and this password to pay rent and download receipts.`}
                      </p>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="onb-pass">
                          Portal Password (min 8 chars)
                        </Label>
                        <PasswordInput
                          id="onb-pass"
                          minLength={8}
                          autoComplete="new-password"
                          placeholder={
                            data.resident.hasPortalAccount
                              ? "Leave blank to keep existing"
                              : "Create password (min 8 chars)"
                          }
                          value={form.portalPassword}
                          onChange={(e) =>
                            setForm({ ...form, portalPassword: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="onb-pass-confirm">Confirm Password</Label>
                        <PasswordInput
                          id="onb-pass-confirm"
                          minLength={8}
                          autoComplete="new-password"
                          placeholder="Re-enter portal password"
                          value={form.confirmPortalPassword}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              confirmPortalPassword: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-ec-name">Emergency Contact (Optional)</Label>
                    <Input
                      id="onb-ec-name"
                      placeholder="Parent / guardian name"
                      value={form.emergencyContactName}
                      onChange={(e) =>
                        setForm({ ...form, emergencyContactName: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="onb-ec-phone">Emergency Phone (Optional)</Label>
                    <Input
                      id="onb-ec-phone"
                      placeholder="10-digit phone"
                      value={form.emergencyContactPhone}
                      onChange={(e) =>
                        setForm({ ...form, emergencyContactPhone: e.target.value })
                      }
                    />
                  </div>
                </div>

                {/* Integrated ID Document Upload */}
                <div className="rounded-xl border border-border/80 bg-muted/25 p-3.5 space-y-3">
                  <div>
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <FileUp className="h-3.5 w-3.5 text-primary" />
                      Identity Proof (Optional right now — PNG, JPEG, PDF max 5 MB)
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      College/Work ID, Driving License, Passport, or Voter ID. Selecting a file uploads it automatically on submit.
                    </p>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <Select
                      aria-label="ID Type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                    >
                      <option value="COLLEGE_ID">College / Work ID</option>
                      <option value="DRIVING_LICENSE">Driving License</option>
                      <option value="PASSPORT">Passport</option>
                      <option value="VOTER_ID">Voter ID</option>
                      <option value="MASKED_ID">Masked Gov ID</option>
                    </Select>
                    <Input
                      aria-label="Last 4 Digits"
                      maxLength={12}
                      value={docRefMasked}
                      onChange={(e) => setDocRefMasked(e.target.value)}
                      placeholder="Last 4 digits (opt.)"
                    />
                    <Input
                      aria-label="Select ID File"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                  </div>

                  {data.documents.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t text-xs">
                      {data.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between rounded-lg border bg-card px-2.5 py-2"
                        >
                          <span className="truncate">
                            {formatStatusLabel(doc.docType)} ·{" "}
                            <span className="text-muted-foreground">{doc.originalFilename}</span>
                          </span>
                          <Badge
                            variant={
                              doc.verificationStatus === "VERIFIED"
                                ? "vacant"
                                : doc.verificationStatus === "REJECTED"
                                  ? "maintenance"
                                  : "reserved"
                            }
                          >
                            {formatStatusLabel(doc.verificationStatus)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-border/75 bg-muted/35 p-3 text-xs space-y-2">
                  <details>
                    <summary className="cursor-pointer font-semibold text-foreground hover:text-primary">
                      Read House Rules &amp; Privacy Notice
                    </summary>
                    <p className="mt-2 text-muted-foreground leading-relaxed">
                      {data.property?.rulesText}
                    </p>
                  </details>
                  <label className="flex items-start gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={form.acceptAgreement}
                      onChange={(e) =>
                        setForm({ ...form, acceptAgreement: e.target.checked })
                      }
                    />
                    <span>I accept the hostel house rules and privacy notice.</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="submit" isLoading={saving} className="flex-1">
                    <CheckCircle2 className="h-4 w-4" /> Complete &amp; Submit Onboarding
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    isLoading={saving}
                    onClick={() => void submitOnboarding(false)}
                  >
                    Save Draft
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
