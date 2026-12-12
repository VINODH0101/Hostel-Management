"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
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

const DEMO_GROUPS = [
  {
    group: "Management & Finance",
    icon: Building2,
    accounts: [
      { email: "owner@demo.hostelops.in", label: "Hostel Owner", dest: "/overview", note: "Multi-role + Portfolio" },
      { email: "admin@demo.hostelops.in", label: "Hostel Admin", dest: "/rooms", note: "Koramangala PG" },
      { email: "accountant@demo.hostelops.in", label: "Accountant", dest: "/finance", note: "Billing & Proof Queue" },
      { email: "superadmin@demo.hostelops.in", label: "Platform Admin", dest: "/platform", note: "Plans & Support Grants" },
    ],
  },
  {
    group: "Campus, Gate & Specialist Staff",
    icon: UserCheck,
    accounts: [
      { email: "warden@demo.hostelops.in", label: "Warden", dest: "/operations", note: "North Campus Hostel" },
      { email: "guard@demo.hostelops.in", label: "Security Desk", dest: "/operations", note: "QR Pass & Visitors" },
      { email: "maintenance@demo.hostelops.in", label: "Maintenance Staff", dest: "/maintenance", note: "Assigned Tickets Only" },
      { email: "housekeeping@demo.hostelops.in", label: "Housekeeping", dest: "/checkout", note: "Turnover Tasks" },
      { email: "mess@demo.hostelops.in", label: "Mess Staff", dest: "/operations", note: "Meal Counts & Allergies" },
      { email: "medical@demo.hostelops.in", label: "Medical Officer", dest: "/operations", note: "Restricted Safeguarding" },
    ],
  },
  {
    group: "Residents & Guardians",
    icon: Users,
    accounts: [
      { email: "resident@demo.hostelops.in", label: "Resident (Aarav)", dest: "/portal", note: "Self-Service & Pay" },
      { email: "rohan@demo.hostelops.in", label: "Resident (Rohan)", dest: "/portal", note: "Disputed Checkout" },
      { email: "diya@demo.hostelops.in", label: "Student (Diya)", dest: "/portal", note: "Minor Leave Request" },
      { email: "guardian@demo.hostelops.in", label: "Guardian (Sunita)", dest: "/guardian", note: "Ward Approvals" },
    ],
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("owner@demo.hostelops.in");
  const [password, setPassword] = React.useState("Demo@1234");
  const [loading, setLoading] = React.useState(false);
  const [launchingEmail, setLaunchingEmail] = React.useState<string | null>(null);
  const [signInKind, setSignInKind] = React.useState<"form" | "demo" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function signIn(
    loginEmail: string,
    loginPass: string,
    redirectDest?: string,
    kind: "form" | "demo" = "form"
  ) {
    setLoading(true);
    setLaunchingEmail(loginEmail);
    setSignInKind(kind);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? "Sign in failed");
        setLoading(false);
        setLaunchingEmail(null);
        setSignInKind(null);
        return;
      }

      // Keep the loader visible while the destination route resolves; it clears
      // automatically when this page unmounts after navigation.
      if (redirectDest) {
        router.push(redirectDest);
      } else {
        const meRes = await fetch("/api/auth/me");
        const meData = await meRes.json();
        const role = meData.user?.activeRole;
        if (role === "RESIDENT") router.push("/portal");
        else if (role === "PARENT_GUARDIAN") router.push("/guardian");
        else router.push("/overview");
      }
      router.refresh();
    } catch {
      setError("Could not sign in. Please check your connection and try again.");
      setLoading(false);
      setLaunchingEmail(null);
      setSignInKind(null);
    }
  }

  const demoAccount = launchingEmail
    ? DEMO_GROUPS.flatMap((grp) => grp.accounts).find((acct) => acct.email === launchingEmail)
    : undefined;
  const isDemoLaunch = signInKind === "demo" && Boolean(demoAccount);

  return (
    <div className="relative min-h-screen flex flex-col justify-center p-4 sm:p-6 bg-background overflow-hidden">
      <AuthLoader
        open={loading}
        title={isDemoLaunch ? "Launching demo workspace" : "Signing you in"}
        subtitle={
          isDemoLaunch
            ? `Opening the ${demoAccount?.label ?? "demo"} view and loading its permissions…`
            : "Verifying your credentials and loading your workspace…"
        }
        badge={isDemoLaunch ? demoAccount?.email ?? null : signInKind ? launchingEmail : null}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/3 h-96 w-96 rounded-full bg-blue-500/8 blur-3xl"
      />
      <div className="relative w-full max-w-6xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to HostelOps Home
          </Link>
          <span className="text-xs text-muted-foreground">
            Demo Organization: <strong>Sapphire Residency</strong>
          </span>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-4 shadow-sm">
            <CardHeader>
              <div className="flex items-center gap-2.5 mb-1">
                <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Sign in to HostelOps</CardTitle>
                  <CardDescription className="text-xs">
                    Access based on your role and property
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void signIn(email, password);
                }}
              >
                {error && <Alert variant="destructive">{error}</Alert>}

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <PasswordInput
                    id="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>

                <Button type="submit" className="w-full" isLoading={loading && !launchingEmail}>
                  Sign In
                </Button>
              </form>

              <div className="mt-5 pt-4 border-t text-xs text-muted-foreground space-y-2">
                <Link
                  href="/register"
                  className="block text-primary font-medium hover:underline"
                >
                  + Register new organization & property
                </Link>
                <Link
                  href="/onboarding/ONB-DEMO-RESUME-01"
                  className="block text-primary font-medium hover:underline"
                >
                  &rarr; Test resumable resident onboarding link
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-8 shadow-sm">
            <CardHeader>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    Quick Demo Sign-In
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    Open the app as any demo role to explore the screens and permissions that role can use.
                  </CardDescription>
                </div>
                <Badge variant="reserved">Password: Demo@1234</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {DEMO_GROUPS.map((grp) => {
                const GroupIcon = grp.icon;
                return (
                  <div key={grp.group} className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                      <GroupIcon className="h-3.5 w-3.5 text-primary" />
                      {grp.group}
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {grp.accounts.map((acct) => {
                        const isThisLaunching = launchingEmail === acct.email;
                        return (
                          <button
                            key={acct.email}
                            type="button"
                            disabled={loading}
                            onClick={() => void signIn(acct.email, "Demo@1234", acct.dest, "demo")}
                            className="group flex flex-col items-start text-left rounded-xl border bg-card p-3 hover:border-primary/50 hover:bg-secondary/50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 cursor-pointer"
                          >
                            <div className="flex items-center justify-between w-full gap-2">
                              <span className="font-semibold text-sm text-foreground">
                                {acct.label}
                              </span>
                              <span className="text-[11px] font-medium text-primary group-hover:translate-x-0.5 transition-transform">
                                {isThisLaunching ? "Signing in..." : "Launch →"}
                              </span>
                            </div>
                            <span className="text-xs text-muted-foreground">{acct.note}</span>
                            <span className="text-[11px] font-mono text-muted-foreground/75 mt-0.5 truncate w-full">
                              {acct.email}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
