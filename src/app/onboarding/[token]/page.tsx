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
import { Select } from "@/components/ui/select";
import { CardGridSkeleton } from "@/components/ui/skeleton";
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
    emergencyContactName: "",
    emergencyContactPhone: "",
    acceptAgreement: false,
  });
  const [docType, setDocType] = React.useState("COLLEGE_ID");
  const [docRefMasked, setDocRefMasked] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/onboarding/${params.token}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Onboarding link not found");
        return;
      }
      setData(json);
      setForm({
        fullName: json.resident.fullName,
        email: json.resident.email ?? "",
        emergencyContactName: json.resident.emergencyContactName,
        emergencyContactPhone: json.resident.emergencyContactPhone,
        acceptAgreement: Boolean(json.resident.agreementAcceptedAt),
      });
    } finally {
      setLoading(false);
    }
  }, [params.token]);

  React.useEffect(() => {
    let active = true;
    fetch(`/api/onboarding/${params.token}`)
      .then(async (res) => {
        const json = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(json.error?.message ?? "Onboarding link not found");
          return;
        }
        setData(json);
        setForm({
          fullName: json.resident.fullName,
          email: json.resident.email ?? "",
          emergencyContactName: json.resident.emergencyContactName,
          emergencyContactPhone: json.resident.emergencyContactPhone,
          acceptAgreement: Boolean(json.resident.agreementAcceptedAt),
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.token]);

  async function saveProfile(submitForVerification: boolean) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/onboarding/${params.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          email: form.email || undefined,
          submitForVerification,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save onboarding step");
        return;
      }
      setMessage(
        submitForVerification
          ? "Onboarding submitted for staff verification."
          : "Progress saved! You can close and resume using this same link anytime."
      );
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function uploadDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setSaving(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("docType", docType);
      if (docRefMasked) fd.set("docRefMasked", docRefMasked);

      const res = await fetch(`/api/onboarding/${params.token}`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message ?? "Document upload failed");
        return;
      }
      setFile(null);
      setMessage("Identity document uploaded securely for review.");
      await load();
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

  const stepProfileDone = Boolean(
    form.fullName && form.emergencyContactName && form.emergencyContactPhone
  );
  const stepDocsDone = data.documents.length > 0;
  const stepSubmitted =
    data.resident.onboardingStatus === "SUBMITTED" ||
    data.resident.onboardingStatus === "VERIFIED";

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <Link href="/" className="font-semibold text-foreground hover:text-primary">
            HostelOps Onboarding
          </Link>
          <span className="flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" /> You can resume later
          </span>
        </div>

        {/* 3-Step Visual Stepper */}
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            { num: 1, title: "Profile & Rules", done: stepProfileDone && form.acceptAgreement },
            { num: 2, title: "ID Verification", done: stepDocsDone },
            { num: 3, title: "Staff Review", done: stepSubmitted },
          ].map((s) => (
            <div
              key={s.num}
              className={`rounded-xl border p-3 flex items-center gap-2 ${
                s.done
                  ? "border-green-300/70 bg-green-50/70 dark:bg-green-950/30 dark:border-green-900/60"
                  : "bg-card"
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                  s.done
                    ? "bg-green-600 text-white"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {s.done ? "✓" : s.num}
              </span>
              <span className="font-medium truncate">{s.title}</span>
            </div>
          ))}
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Resident Self-Onboarding</CardTitle>
                <CardDescription>
                  {data.property?.name} ({data.property?.city})
                </CardDescription>
              </div>
              <Badge variant="occupied">{formatStatusLabel(data.resident.onboardingStatus)}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            {message && <Alert variant="success">{message}</Alert>}
            {data.resident.onboardingStatus === "REJECTED" && (
              <Alert variant="warning" title="Verification Retry Requested">
                {data.resident.verificationNotes ?? "Please re-upload a clear identity document."}
              </Alert>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="onb-name">Full Name</Label>
                <Input
                  id="onb-name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-email">Email</Label>
                <Input
                  id="onb-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-ec-name">Emergency Contact Name</Label>
                <Input
                  id="onb-ec-name"
                  value={form.emergencyContactName}
                  onChange={(e) =>
                    setForm({ ...form, emergencyContactName: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onb-ec-phone">Emergency Contact Phone</Label>
                <Input
                  id="onb-ec-phone"
                  value={form.emergencyContactPhone}
                  onChange={(e) =>
                    setForm({ ...form, emergencyContactPhone: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="rounded-xl bg-muted/50 border p-3.5 text-xs space-y-2">
              <p className="font-semibold">House Rules & Agreement</p>
              <p className="text-muted-foreground leading-relaxed">{data.property?.rulesText}</p>
              <label className="flex items-center gap-2 font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.acceptAgreement}
                  onChange={(e) =>
                    setForm({ ...form, acceptAgreement: e.target.checked })
                  }
                />
                I acknowledge and accept the residence agreement & privacy notice.
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                isLoading={saving}
                onClick={() => void saveProfile(false)}
              >
                Save Progress
              </Button>
              <Button
                isLoading={saving}
                disabled={!form.acceptAgreement}
                onClick={() => void saveProfile(true)}
              >
                <CheckCircle2 className="h-4 w-4" /> Submit for Verification
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Identity Document (Only What Is Needed)</CardTitle>
            <CardDescription>
              Aadhaar is optional. Upload a college/work ID, driving licence, voter ID, or passport (PNG/JPEG/PDF, max 5 MB).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={uploadDocument} className="grid sm:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <Label htmlFor="docType">ID Type</Label>
                <Select
                  id="docType"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                >
                  <option value="COLLEGE_ID">College / Work ID</option>
                  <option value="DRIVING_LICENSE">Driving License</option>
                  <option value="PASSPORT">Passport</option>
                  <option value="VOTER_ID">Voter ID</option>
                  <option value="MASKED_ID">Masked Government ID (last 4 digits only)</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="docRef">Last 4 Digits (Optional)</Label>
                <Input
                  id="docRef"
                  maxLength={12}
                  value={docRefMasked}
                  onChange={(e) => setDocRefMasked(e.target.value)}
                  placeholder="XXXX1234"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="docFile">Select File</Label>
                <Input
                  id="docFile"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
              <Button type="submit" disabled={!file} isLoading={saving}>
                <FileUp className="h-4 w-4" /> Upload Document
              </Button>
            </form>

            {data.documents.length > 0 && (
              <div className="space-y-2 pt-2 border-t text-xs">
                {data.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between rounded-xl border p-3"
                  >
                    <div>
                      <span className="font-medium">{formatStatusLabel(doc.docType)}</span> ·{" "}
                      <span className="text-muted-foreground">{doc.originalFilename}</span>
                      {doc.rejectionReason && (
                        <p className="text-destructive mt-0.5">
                          Rejected: {doc.rejectionReason}
                        </p>
                      )}
                    </div>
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
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
