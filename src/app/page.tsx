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

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="border-b bg-card/85 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white flex items-center justify-center font-bold shadow-xs">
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
        {/* Hero with subtle ambient gradient */}
        <section className="relative overflow-hidden border-b bg-gradient-to-b from-card via-card to-background">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-0 h-96 w-96 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-500/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-0 h-80 w-80 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-500/15"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border bg-secondary/70 px-3 py-1 text-xs font-medium text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                India-First PG, Hostel & Campus Operations SaaS
              </div>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.12]">
                One trustworthy record for beds, billing, deposits, and resident safety.
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl leading-relaxed">
                Replace scattered spreadsheets and paper registers with real-time bed allocation, clearly separated security deposits, dispute-safe settlements, and flexible campus supervision.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button size="lg" asChild>
                  <Link href="/login">
                    Explore Live Role Demos <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="/register">Register Your Property</Link>
                </Button>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground pt-1">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-green-600" /> Zero double allocations
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-green-600" /> Rupee-accurate money records
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-green-600" /> 15 permission-based staff roles
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-green-600" /> Accessible on every screen size
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroPreview />
            </div>
          </div>
        </section>

        {/* Architecture Metrics Strip */}
        <section className="border-b bg-card/70">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 md:grid-cols-4 gap-4 text-center sm:text-left">
            {[
              { stat: "15 Roles", label: "Role-based staff permissions with instant access removal" },
              { stat: "47 Tables", label: "Reliable database with duplicate-booking protection" },
              { stat: "₹0.00 Drift", label: "Accurate rupee math with deposits kept separate" },
              { stat: "320px–4K", label: "Accessible web and mobile portals" },
            ].map((m) => (
              <div key={m.stat} className="space-y-0.5">
                <p className="text-lg sm:text-xl font-bold tracking-tight text-foreground tabular-nums">
                  {m.stat}
                </p>
                <p className="text-xs text-muted-foreground">{m.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Core Pillars */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-6 scroll-mt-20">
          <div className="max-w-2xl space-y-1">
            <h2 className="text-2xl font-bold tracking-tight">Built for Real Operational Edge Cases</h2>
            <p className="text-sm text-muted-foreground">
              Every financial, concurrency, privacy, and approval guardrail is enforced on the server.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: BedDouble,
                title: "Sellable vs Physical Capacity",
                desc: "Cleaning and maintenance beds are excluded from sellable inventory. Concurrent bed allocation races permit exactly one winner.",
              },
              {
                icon: CreditCard,
                title: "Permanent Records & Payment Updates",
                desc: "Mid-month transfers are charged fairly. Security deposits are tracked separately from operating revenue.",
              },
              {
                icon: ClipboardCheck,
                title: "Dispute-Safe Deposit Refunds",
                desc: "Disputed checkout deductions block silent closure. Confirmed exits move beds to turnover cleaning until verified clean.",
              },
              {
                icon: FileSpreadsheet,
                title: "Guided Spreadsheet Import",
                desc: "Preview validates every row before saving, flags problem rows, and safely imports without duplicates.",
              },
              {
                icon: ShieldCheck,
                title: "Campus Safety & Guardian Controls",
                desc: "Verified guardian links, single-use QR exit passes, roll calls excluding approved leave, and private medical and safeguarding records.",
              },
              {
                icon: Lock,
                title: "Least-Privilege & Instant Revoke",
                desc: "15 distinct roles scoped by organization and property. Revoking staff access immediately ends their active sessions.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.title} className="hover:shadow-md hover:-translate-y-0.5 transition-all duration-200">
                  <CardHeader>
                    <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-2">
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
        <section id="pricing" className="border-t bg-card/50 py-14 scroll-mt-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Transparent Plans</h2>
                <p className="text-sm text-muted-foreground">
                  Core security, activity history, and data exports are never paywalled—even during grace periods.
                </p>
              </div>
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Users className="h-3.5 w-3.5" /> Free access for residents & guardians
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
                  className={tier.highlight ? "border-primary/60 shadow-md ring-1 ring-primary/20" : "hover:shadow-sm transition-shadow"}
                >
                  <CardHeader>
                    <CardTitle className="flex items-baseline justify-between">
                      <span>{tier.name}</span>
                      <span className="text-xl font-bold text-primary tabular-nums">
                        {tier.price}
                      </span>
                    </CardTitle>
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
          <div className="relative overflow-hidden rounded-3xl border bg-gradient-to-br from-blue-600 to-indigo-700 px-6 py-10 text-center text-white shadow-lg sm:px-12">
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
              Set up your organization in minutes, or explore 15 live role demos
              to see exactly how permissions and workflows behave.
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
                <Link href="/login">Explore live demos</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card/60">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-7 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-indigo-700 text-xs font-bold text-white">
              H
            </div>
            <span>HostelOps · Trusted records for residential operations</span>
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/login" className="transition-colors hover:text-foreground">
              Live demos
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
