import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const iconTones = {
  default:
    "bg-secondary/90 text-foreground ring-1 ring-inset ring-border/70",
  primary:
    "bg-gradient-to-br from-indigo-500/15 to-blue-500/10 text-indigo-700 ring-1 ring-inset ring-indigo-500/20 dark:from-indigo-500/25 dark:to-blue-500/15 dark:text-indigo-300",
  success:
    "bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:from-emerald-500/25 dark:to-teal-500/15 dark:text-emerald-300",
  warning:
    "bg-gradient-to-br from-amber-500/15 to-orange-500/10 text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:from-amber-500/25 dark:to-orange-500/15 dark:text-amber-300",
  danger:
    "bg-gradient-to-br from-rose-500/15 to-red-500/10 text-rose-700 ring-1 ring-inset ring-rose-500/20 dark:from-rose-500/25 dark:to-red-500/15 dark:text-rose-300",
} as const;

const topAccentTones = {
  default: "from-slate-300/60 to-slate-200/40 dark:from-slate-700/60 dark:to-slate-800/40",
  primary: "from-indigo-500 via-blue-500 to-teal-400",
  success: "from-emerald-500 via-teal-500 to-cyan-400",
  warning: "from-amber-500 via-orange-400 to-amber-300",
  danger: "from-rose-500 via-red-500 to-orange-400",
} as const;

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = "default",
  href,
  hrefLabel,
}: {
  label: string;
  value: string | React.ReactNode;
  subtext?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
  href?: string;
  hrefLabel?: string;
}) {
  const content = (
    <CardContent className="flex h-full flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-xs font-medium text-muted-foreground">
            {label}
          </p>
          <div className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {value}
          </div>
        </div>
        <div className={cn("shrink-0 rounded-xl p-2.5", iconTones[tone])}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>
      {(subtext || href) && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
          {subtext && <span className="text-muted-foreground">{subtext}</span>}
          {href && (
            <span className="ml-auto inline-flex items-center gap-0.5 font-medium text-primary">
              {hrefLabel ?? "View"}
              <ArrowUpRight className="h-3 w-3 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
          )}
        </div>
      )}
    </CardContent>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="group block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`${label} — ${hrefLabel ?? "open"}`}
      >
        <Card className="relative h-full overflow-hidden transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-primary/35 group-hover:shadow-[0_12px_28px_-8px_rgba(79,70,229,0.16)]">
          <span
            aria-hidden="true"
            className={cn(
              "absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r opacity-85",
              topAccentTones[tone]
            )}
          />
          {content}
        </Card>
      </Link>
    );
  }

  return (
    <Card className="relative h-full overflow-hidden">
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r opacity-85",
          topAccentTones[tone]
        )}
      />
      {content}
    </Card>
  );
}
