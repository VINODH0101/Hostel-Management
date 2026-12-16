import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border text-foreground",
        destructive:
          "border-transparent bg-destructive/15 text-destructive dark:bg-destructive/25",
        vacant:
          "border-emerald-300/70 bg-[var(--status-vacant-bg)] text-[var(--status-vacant-fg)] dark:border-emerald-800/70",
        occupied:
          "border-indigo-300/70 bg-[var(--status-occupied-bg)] text-[var(--status-occupied-fg)] dark:border-indigo-800/70",
        reserved:
          "border-amber-300/70 bg-[var(--status-reserved-bg)] text-[var(--status-reserved-fg)] dark:border-amber-800/70",
        cleaning:
          "border-violet-300/70 bg-[var(--status-cleaning-bg)] text-[var(--status-cleaning-fg)] dark:border-violet-800/70",
        maintenance:
          "border-rose-300/70 bg-[var(--status-maintenance-bg)] text-[var(--status-maintenance-fg)] dark:border-rose-800/70",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
