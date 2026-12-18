import Link from "next/link";
import {
  ArrowRight,
  BedDouble,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { HeroPreview } from "@/components/landing/hero-preview";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.ENABLE_DEMO_LOGIN === "true";

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="border-b border-border/75 bg-card/85 backdrop-blur-xl sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-teal-500 text-white flex items-center justify-center font-bold shadow-sm ring-1 ring-inset ring-white/25">
              H
            </div>
            <div>
              <span className="font-bold text-base tracking-tight">HostelOps</span>
              <span className="hidden sm:inline text-xs text-muted-foreground ml-2">
                Residential & Campus Accommodation Platform
              </span>
            </div>
          </Link>
          <nav
            aria-label="Landing sections"
            className="hidden items-center gap-6 text-sm text-muted-foreground md:flex"
          >
            <a href="#capabilities" className="transition-colors hover:text-foreground">
              Capabilities
            </a>
            <a href="#pricing" className="transition-colors hover:text-foreground">
              Plans
            </a>
            <Link href="/app" className="transition-colors hover:text-foreground">
              Android App
            </Link>
            {showDemo && (
              <Link href="/demo" className="transition-colors hover:text-foreground">
                Live Demo
              </Link>
            )}
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
            <Button asChild>
              <Link href="/register">
                Start Free <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero with ambient indigo-teal gradient and crisp SaaS grid */}
        <section className="relative overflow-hidden border-b bg-gradient-to-b from-card via-card to-background">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 saas-grid-bg opacity-45 [mask-image:radial-gradient(ellipse_80%_75%_at_50%_20%,#000,transparent)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-0 h-[26rem] w-[26rem] rounded-full bg-indigo-500/14 blur-3xl dark:bg-indigo-500/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-0 h-80 w-80 rounded-full bg-teal-500/12 blur-3xl dark:bg-teal-500/18"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-indigo-50/80 px-3.5 py-1 text-xs font-semibold text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                India-First PG, Hostel &amp; Campus Operations SaaS
              </div>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.1]">
                One trustworthy record for{" "}
                <span className="bg-gradient-to-r from-indigo-600 via-blue-600 to-teal-600 bg-clip-text text-transparent dark:from-indigo-400 dark:via-sky-400 dark:to-teal-300">
                  beds, billing, deposits, and resident safety.
                </span>
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl leading-relaxed">
                Replace scattered spreadsheets and paper registers with real-time bed allocation, clearly separated security deposits, dispute-safe settlements, and flexible campus supervision.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button size="lg" asChild>
                  <Link href={showDemo ? "/demo" : "/login"}>
                    {showDemo ? "Explore Live Role Demos" : "Sign In to Workspace"}{" "}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="/register">Register Your Property</Link>
                </Button>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-muted-foreground pt-1">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Zero double allocations
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Rupee-accurate money records
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> 15 permission-based staff roles
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> UPI &amp; Razorpay ready
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroPreview demoHref={showDemo ? "/demo" : "/login"} />
            </div>
          </div>
        </section>

        {/* Architecture Metrics Strip */}
        <section className="border-b bg-card/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 grid grid-cols-2 md:grid-cols-4 gap-4 text-center sm:text-left">
            {[
              { stat: "15 Roles", label: "Role-based staff permissions with instant access removal", accent: "text-indigo-600 dark:text-indigo-400" },
              { stat: "49 Tables", label: "PostgreSQL schema with duplicate-booking & leak guards", accent: "text-teal-600 dark:text-teal-400" },
              { stat: "₹0.00 Drift", label: "Integer-paise math keeping deposits separate from rent", accent: "text-emerald-600 dark:text-emerald-400" },
              { stat: "320px–4K", label: "Fast, accessible portals across mobile, tablet & desktop", accent: "text-violet-600 dark:text-violet-400" },
            ].map((m) => (
              <div key={m.stat} className="rounded-xl border border-border/60 bg-background/60 p-3.5">
                <p className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${m.accent}`}>
                  {m.stat}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{m.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Core Pillars */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-6 scroll-mt-20">
          <div className="max-w-2xl space-y-1.5">
            <p className="inline-flex items-center rounded-full border border-primary/15 bg-primary/8 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
              Production Guardrails
            </p>
            <h2 className="text-2xl font-bold tracking-tight">Built for Real Operational Edge Cases</h2>
            <p className="text-sm text-muted-foreground">
              Every financial, concurrency, privacy, and approval guardrail is enforced on the server.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: BedDouble,
                tone: "bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-300",
                title: "Sellable vs Physical Capacity",
                desc: "Cleaning and maintenance beds are excluded from sellable inventory. Concurrent bed allocation races permit exactly one winner.",
              },
              {
                icon: CreditCard,
                tone: "bg-emerald-500/12 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300",
                title: "UPI Checkout & Immutable Ledgers",
                desc: "Mid-month transfers are billed accurately without double charges. Security deposits remain cleanly separated from operating revenue.",
              },
              {
                icon: ClipboardCheck,
                tone: "bg-amber-500/12 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300",
                title: "Dispute-Safe Deposit Refunds",
                desc: "Residents confirm move-out deductions first and a second manager signs off before refunds are released.",
              },
              {
                icon: FileSpreadsheet,
                tone: "bg-violet-500/12 text-violet-700 ring-1 ring-violet-500/20 dark:text-violet-300",
                title: "Guided Spreadsheet Import",
                desc: "Smart import preview checks every row before saving, highlights mistakes clearly, and prevents duplicate entries.",
              },
              {
                icon: ShieldCheck,
                tone: "bg-teal-500/12 text-teal-700 ring-1 ring-teal-500/20 dark:text-teal-300",
                title: "Campus Safety & WhatsApp Alerts",
                desc: "Verified family portals, single-use QR gate passes, private health records, and automated WhatsApp alerts.",
              },
              {
                icon: Lock,
                tone: "bg-sky-500/12 text-sky-700 ring-1 ring-sky-500/20 dark:text-sky-300",
                title: "Role Controls & Instant Revoke",
                desc: "15 tailored staff roles with login rate protection, verified email sign-up, cloud document storage, and instant sign-out on revoke.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.title} className="hover:border-primary/30 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <CardHeader>
                    <div className={`h-10 w-10 rounded-xl flex items-center justify-center mb-2 ${item.tone}`}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <CardTitle>{item.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground leading-relaxed">
                    {item.desc}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-t bg-card/55 py-14 scroll-mt-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Transparent Plans</h2>
                <p className="text-sm text-muted-foreground">
                  Core security, activity history, and data exports are never paywalled—even during grace periods.
                </p>
              </div>
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-primary" /> Free access for residents &amp; guardians
              </span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { name: "Free", price: "₹0", scope: "Up to 10 beds · 1 property", note: "Core records & rent tracking", highlight: false },
                { name: "Starter", price: "₹399/mo", scope: "Up to 50 beds · 1 property", note: "Billing, portal, payments, tickets", highlight: false },
                { name: "Professional", price: "₹999/mo", scope: "Up to 200 beds · 3 properties", note: "Staff permissions, utility billing, reports", highlight: true },
                { name: "Business", price: "₹2,499/mo", scope: "Up to 750 beds · 10 properties", note: "Portfolio profit & loss, approval checks, response targets", highlight: false },
              ].map((tier) => (
                <Card
                  key={tier.name}
                  className={
                    tier.highlight
                      ? "relative overflow-hidden border-primary/60 shadow-md ring-2 ring-primary/15"
                      : "hover:border-primary/25 hover:shadow-sm transition-all"
                  }
                >
                  {tier.highlight && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-600 to-teal-500"
                    />
                  )}
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-base">{tier.name}</span>
                      {tier.highlight && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                          Popular
                        </span>
                      )}
                    </div>
                    <p className="text-2xl font-bold text-primary tabular-nums pt-1">
                      {tier.price}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-1 text-xs">
                    <p className="font-medium text-foreground">{tier.scope}</p>
                    <p className="text-muted-foreground">{tier.note}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-14">
          <div className="relative overflow-hidden rounded-3xl border border-indigo-400/30 bg-gradient-to-br from-indigo-700 via-indigo-600 to-teal-600 px-6 py-12 text-center text-white shadow-xl sm:px-12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-indigo-400/20 blur-3xl"
            />
            <h2 className="relative text-2xl font-bold tracking-tight sm:text-3xl">
              Ready to replace the spreadsheet?
            </h2>
            <p className="relative mx-auto mt-2 max-w-xl text-sm text-blue-100">
              {showDemo
                ? "Set up your organization in minutes, or explore 15 live role demos to see exactly how permissions and workflows behave."
                : "Set up your organization in minutes with role-based permissions, rupee-accurate billing, and full audit trails."}
            </p>
            <div className="relative mt-6 flex flex-wrap justify-center gap-3">
              <Button
                size="lg"
                asChild
                className="bg-white text-blue-700 shadow-sm hover:bg-blue-50"
              >
                <Link href="/register">
                  Create your organization <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                asChild
                className="border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white"
              >
                <Link href={showDemo ? "/demo" : "/login"}>
                  {showDemo ? "Explore live demos" : "Sign in to workspace"}
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card/60">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-7 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 via-indigo-700 to-teal-500 text-xs font-bold text-white">
              H
            </div>
            <span>HostelOps · Trusted records for residential operations</span>
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4">
            {showDemo && (
              <Link href="/demo" className="transition-colors hover:text-foreground">
                Live demos
              </Link>
            )}
            <Link href="/app" className="transition-colors hover:text-foreground">
              Android App
            </Link>
            <Link href="/login" className="transition-colors hover:text-foreground">
              Sign in
            </Link>
            <Link href="/register" className="transition-colors hover:text-foreground">
              Start free
            </Link>
            <span>&copy; {new Date().getFullYear()} HostelOps</span>
          </nav>
        </div>
      </footer>
    </div>
  );
}
