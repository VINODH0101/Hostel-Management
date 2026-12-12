import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const iconTones = {
  default: "bg-secondary text-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400",
  warning: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400",
  danger: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400",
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
        <Card className="h-full transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-primary/30 group-hover:shadow-md">
          {content}
        </Card>
      </Link>
    );
  }

  return <Card className="h-full">{content}</Card>;
}
