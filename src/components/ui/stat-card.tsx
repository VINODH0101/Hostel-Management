import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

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
  const iconTone = {
    default: "bg-secondary text-foreground",
    primary: "bg-primary/10 text-primary",
    success: "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400",
    warning: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400",
    danger: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400",
  }[tone];

  return (
    <Card className="transition-shadow hover:shadow-sm">
      <CardContent className="p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-muted-foreground truncate">
              {label}
            </p>
            <div className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {value}
            </div>
          </div>
          <div className={cn("rounded-xl p-2.5 shrink-0", iconTone)}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>
        {(subtext || href) && (
          <div className="pt-1 border-t flex flex-wrap items-center justify-between gap-2 text-xs">
            {subtext && <span className="text-muted-foreground">{subtext}</span>}
            {href && (
              <Link
                href={href}
                className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline ml-auto"
              >
                {hrefLabel ?? "View"} <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
