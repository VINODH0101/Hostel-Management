"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Search,
  ShieldCheck,
  Sparkles,
  X,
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
import {
  formatApiErrorMessage,
  readJsonSafe,
  toErrorMessage,
} from "@/lib/http";
import { getDefaultHomeRoute, type RoleType } from "@/lib/rbac/policies";
import {
  CATEGORY_TONE,
  DEMO_ACCOUNTS,
  DEMO_TABS,
  type DemoCategoryId,
} from "./demo-accounts";

export function QuickDemoLauncher() {
  const router = useRouter();
  const [activeTab, setActiveTab] = React.useState<DemoCategoryId>("SPOTLIGHT");
  const [demoQuery, setDemoQuery] = React.useState("");
  const [launchingEmail, setLaunchingEmail] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = React.useState(false);

  async function launchDemo(email: string, dest: string) {
    setLaunchingEmail(email);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "Demo@1234" }),
      });
      const data = await readJsonSafe<{ activeRole?: RoleType }>(res);
      if (!res.ok) {
        setError(
          formatApiErrorMessage(
            data,
            "Demo launch failed. Ensure demo seed data is loaded (npm run db:seed)."
          )
        );
        setLaunchingEmail(null);
        return;
      }

      router.replace(dest || getDefaultHomeRoute(data?.activeRole));
      router.refresh();
    } catch (err) {
      setError(toErrorMessage(err, "Unable to launch demo workspace right now."));
      setLaunchingEmail(null);
    }
  }

  async function copyDemoPassword() {
    try {
      await navigator.clipboard.writeText("Demo@1234");
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  }

  const demoAccount = launchingEmail
    ? DEMO_ACCOUNTS.find((acct) => acct.email === launchingEmail)
    : undefined;

  const query = demoQuery.trim().toLowerCase();
  const visibleDemoAccounts = query
    ? DEMO_ACCOUNTS.filter(
        (acct) =>
          acct.label.toLowerCase().includes(query) ||
          acct.email.toLowerCase().includes(query) ||
          acct.note.toLowerCase().includes(query) ||
          acct.destLabel.toLowerCase().includes(query)
      )
    : activeTab === "ALL"
      ? DEMO_ACCOUNTS
      : activeTab === "SPOTLIGHT"
        ? DEMO_ACCOUNTS.filter((acct) => acct.featured)
        : DEMO_ACCOUNTS.filter((acct) => acct.category === activeTab);

  return (
    <div className="relative min-h-screen flex flex-col justify-center p-4 sm:p-6 bg-background overflow-hidden">
      <AuthLoader
        open={Boolean(launchingEmail)}
        title="Launching live demo workspace"
        subtitle={`Opening ${demoAccount?.label ?? "demo"} workspace and loading permissions…`}
        badge={demoAccount?.email ?? launchingEmail}
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/3 h-96 w-96 rounded-full bg-indigo-500/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 h-80 w-80 rounded-full bg-teal-500/10 blur-3xl"
      />

      <div className="relative w-full max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to HostelOps Home
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200/80 bg-indigo-50/70 px-2.5 py-0.5 font-medium text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300">
              Demo Org: Sapphire Residency
            </span>
            <Button variant="outline" size="sm" asChild className="h-7 text-xs">
              <Link href="/login">
                <KeyRound className="h-3 w-3" /> Sign In / Sign Up
              </Link>
            </Button>
          </div>
        </div>

        <Card className="shadow-md border-border/85">
          <CardHeader className="pb-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-xl tracking-tight">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  Live Interactive Demo Hub
                </CardTitle>
                <CardDescription className="text-xs mt-1">
                  Launch straight into any of the 15 seeded role workspaces — management, campus operations, resident portal, or guardian approval.
                </CardDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant="reserved">Password: Demo@1234</Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => void copyDemoPassword()}
                  aria-label="Copy demo password"
                >
                  {copiedSecret ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            {error && <Alert variant="destructive">{error}</Alert>}

            {/* Role Category Tabs + Search Filter */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              <div
                role="tablist"
                aria-label="Demo role categories"
                className="flex flex-wrap items-center gap-1.5"
              >
                {DEMO_TABS.map((tab) => {
                  const isActive = !query && activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => {
                        setDemoQuery("");
                        setActiveTab(tab.id);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        isActive
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                          isActive
                            ? "bg-white/20 text-primary-foreground"
                            : "bg-background/80 text-muted-foreground"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-56 shrink-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={demoQuery}
                  onChange={(e) => setDemoQuery(e.target.value)}
                  placeholder="Filter roles..."
                  aria-label="Filter demo accounts"
                  className="h-9 pl-9 pr-8 text-xs"
                />
                {demoQuery && (
                  <button
                    type="button"
                    onClick={() => setDemoQuery("")}
                    aria-label="Clear filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {visibleDemoAccounts.length === 0 ? (
              <div className="rounded-xl border border-dashed py-8 text-center text-xs text-muted-foreground">
                No demo role matches &ldquo;{demoQuery}&rdquo;.{" "}
                <button
                  type="button"
                  onClick={() => setDemoQuery("")}
                  className="text-primary font-medium hover:underline cursor-pointer"
                >
                  Show Spotlight
                </button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {visibleDemoAccounts.map((acct) => {
                  const isThisLaunching = launchingEmail === acct.email;
                  const Icon = acct.icon;
                  const tone = CATEGORY_TONE[acct.category];
                  return (
                    <div
                      key={acct.email}
                      className="group relative flex flex-col justify-between rounded-xl border border-border/80 bg-card/70 p-3.5 transition-all hover:border-primary/45 hover:bg-secondary/35 hover:shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone.chip}`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-foreground leading-tight truncate">
                              {acct.label}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                              {acct.note}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone.badge}`}
                        >
                          {acct.destLabel}
                        </span>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {acct.email}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={Boolean(launchingEmail)}
                          onClick={() => void launchDemo(acct.email, acct.dest)}
                          className="h-7 px-2.5 text-xs shrink-0 group-hover:border-primary/50 group-hover:text-primary"
                        >
                          {isThisLaunching ? "Opening…" : "Launch"}
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                Also want to test self-onboarding KYC &amp; portal password setup as a resident?
              </span>
              <Link
                href="/onboarding/ONB-DEMO-RESUME-01"
                className="font-semibold text-primary hover:underline inline-flex items-center gap-1"
              >
                Open Sample Onboarding Flow <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
