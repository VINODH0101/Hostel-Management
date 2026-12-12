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
          "border-green-300/60 bg-[var(--status-vacant-bg)] text-[var(--status-vacant-fg)]",
        occupied:
          "border-blue-300/60 bg-[var(--status-occupied-bg)] text-[var(--status-occupied-fg)]",
        reserved:
          "border-amber-300/60 bg-[var(--status-reserved-bg)] text-[var(--status-reserved-fg)]",
        cleaning:
          "border-purple-300/60 bg-[var(--status-cleaning-bg)] text-[var(--status-cleaning-fg)]",
        maintenance:
          "border-red-300/60 bg-[var(--status-maintenance-bg)] text-[var(--status-maintenance-fg)]",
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
