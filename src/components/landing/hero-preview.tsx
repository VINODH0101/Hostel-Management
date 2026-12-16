"use client";

import * as React from "react";
import Link from "next/link";
import { BedDouble, CheckCircle2, Lock, QrCode, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

const MODES = [
  {
    id: "pg",
    label: "Commercial PG",
    title: "Koramangala PG · Live Board",
    badge: "Sellable: 6 / 7",
    cards: [
      { code: "101-A · Occupied", status: "occupied", main: "Aarav Sharma", sub: "₹9,500/mo" },
      { code: "102-B · Vacant", status: "vacant", main: "Ready to sell", sub: "₹9,500/mo" },
      { code: "104-A · Blocked", status: "maintenance", main: "Plumbing", sub: "Excluded" },
    ],
    footerLeft: "Security Deposits (Separate)",
    footerRight: "₹20,000",
    subLeft: "Sample Settlement Calculation",
    subRight: "₹10,000 − ₹2,000 = ₹8,000",
  },
  {
    id: "hostel",
    label: "Private Hostel",
    title: "Emerald Block · Turnover & Utilities",
    badge: "Turnover Safe",
    cards: [
      { code: "201-A · Cleaning", status: "cleaning", main: "Turnover Task", sub: "Blocked till clean" },
      { code: "201-B · Reserved", status: "reserved", main: "Hold 48h", sub: "Kabir Malhotra" },
      { code: "202-A · Vacant", status: "vacant", main: "Single AC", sub: "₹14,500/mo" },
    ],
    footerLeft: "Utility Split (No Mismatch)",
    footerRight: "150 units · ₹1,500",
    subLeft: "Weighted across active stay days",
    subRight: "100% Reconciled",
  },
  {
    id: "campus",
    label: "College Campus",
    title: "North Campus · Supervision",
    badge: "Guardian Sync",
    cards: [
      { code: "N101-A · Occupied", status: "occupied", main: "Diya Sharma", sub: "Minor Safeguard" },
      { code: "PASS-DEMO01", status: "reserved", main: "Guardian First", sub: "Single-Use QR" },
      { code: "Roll Call", status: "vacant", main: "0 Missing", sub: "Approved leaves excluded" },
    ],
    footerLeft: "Medical & Safeguarding Records",
    footerRight: "Access Logged",
    subLeft: "Restricted to authorized care staff",
    subRight: "Privacy Law Compliant",
  },
] as const;

export function HeroPreview({
  demoHref = "/login",
}: {
  demoHref?: string;
}) {
  const [activeId, setActiveId] = React.useState<(typeof MODES)[number]["id"]>("pg");
  const mode = MODES.find((m) => m.id === activeId) ?? MODES[0];

  return (
    <Card className="overflow-hidden border border-border/80 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.16)] dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6)] bg-card/95 backdrop-blur-xs">
      <div className="border-b bg-muted/45 px-3.5 pt-2.5 pb-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
              <span className="h-2 w-2 rounded-full bg-rose-400/80" />
              <span className="h-2 w-2 rounded-full bg-amber-400/80" />
              <span className="h-2 w-2 rounded-full bg-emerald-400/80" />
            </span>
            <span className="font-semibold flex items-center gap-1.5 text-foreground truncate">
              {activeId === "campus" ? (
                <QrCode className="h-3.5 w-3.5 text-primary shrink-0" />
              ) : (
                <BedDouble className="h-3.5 w-3.5 text-primary shrink-0" />
              )}
              <span className="truncate">{mode.title}</span>
            </span>
          </div>
          <Badge variant="vacant">{mode.badge}</Badge>
        </div>
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveId(m.id)}
              className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition-all cursor-pointer ${
                activeId === m.id
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <CardContent className="p-4 space-y-4">
        <div className="grid grid-cols-3 gap-2 text-xs">
          {mode.cards.map((c) => {
            const bgClass =
              c.status === "occupied"
                ? "bg-[var(--status-occupied-bg)]/60 border-indigo-200/70 dark:border-indigo-800/60"
                : c.status === "vacant"
                  ? "bg-[var(--status-vacant-bg)]/60 border-emerald-200/70 dark:border-emerald-800/60"
                  : c.status === "reserved"
                    ? "bg-[var(--status-reserved-bg)]/60 border-amber-200/70 dark:border-amber-800/60"
                    : c.status === "cleaning"
                      ? "bg-[var(--status-cleaning-bg)]/60 border-violet-200/70 dark:border-violet-800/60"
                      : "bg-[var(--status-maintenance-bg)]/60 border-rose-200/70 dark:border-rose-800/60";
            const fgClass =
              c.status === "occupied"
                ? "text-[var(--status-occupied-fg)]"
                : c.status === "vacant"
                  ? "text-[var(--status-vacant-fg)]"
                  : c.status === "reserved"
                    ? "text-[var(--status-reserved-fg)]"
                    : c.status === "cleaning"
                      ? "text-[var(--status-cleaning-fg)]"
                      : "text-[var(--status-maintenance-fg)]";

            return (
              <div
                key={c.code}
                className={`rounded-xl border p-2.5 transition-all duration-200 ${bgClass}`}
              >
                <span className={`text-[10px] font-semibold block truncate ${fgClass}`}>
                  {c.code}
                </span>
                <p className="font-semibold mt-0.5 truncate text-foreground">{c.main}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums truncate">
                  {c.sub}
                </p>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border bg-muted/35 p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {mode.footerLeft}
            </span>
            <span className="font-bold text-primary tabular-nums">{mode.footerRight}</span>
          </div>
          <div className="flex items-center justify-between text-muted-foreground text-[11px]">
            <span>{mode.subLeft}</span>
            <span className="tabular-nums font-medium text-foreground">{mode.subRight}</span>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t">
          <span className="flex items-center gap-1">
            {activeId === "campus" ? (
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-primary" />
            )}
            Rules enforced automatically with activity history
          </span>
          <Link href={demoHref} className="text-primary font-semibold hover:underline">
            Open Live Demo &rarr;
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
