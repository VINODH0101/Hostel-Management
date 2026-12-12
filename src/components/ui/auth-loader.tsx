"use client";

import * as React from "react";
import { Building2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AuthLoaderProps {
  /** Whether the loader overlay is visible. */
  open: boolean;
  /** Main heading shown under the spinner. */
  title?: string;
  /** Supporting line describing what is happening. */
  subtitle?: string;
  /** Optional small pill (e.g. role or property being opened). */
  badge?: string | null;
  className?: string;
}

/**
 * Full-screen, brand-styled overlay shown during sign-in, sign-up and demo launches.
 * Covers the viewport while authentication and navigation complete, so the user
 * always sees deliberate feedback instead of a frozen form.
 */
export function AuthLoader({
  open,
  title = "Signing you in",
  subtitle = "Verifying your credentials and loading your workspace…",
  badge,
  className,
}: AuthLoaderProps) {
  // Lock page scroll while the overlay is visible.
  React.useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={title}
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center overflow-hidden",
        "bg-background/80 backdrop-blur-xl animate-overlay-in",
        className
      )}
    >
      {/* Ambient brand glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-blue-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-48 left-1/4 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 right-0 h-80 w-80 rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative flex w-full max-w-sm flex-col items-center gap-6 px-6 text-center">
        {/* Animated logo / orbit cluster */}
        <div className="relative h-28 w-28" aria-hidden="true">
          <span className="absolute inset-0 rounded-full bg-primary/10 animate-ping [animation-duration:2.2s]" />
          <span className="absolute inset-0 rounded-full border-2 border-primary/15 border-t-primary animate-spin [animation-duration:1.1s]" />
          <span className="absolute inset-2 rounded-full border-2 border-indigo-500/15 border-b-indigo-500 animate-spin [animation-duration:1.7s] [animation-direction:reverse]" />
          <span className="absolute inset-0 animate-spin [animation-duration:2.6s]">
            <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-[0_0_12px_2px_#2563eb]" />
          </span>
          <span className="absolute inset-[22%] flex items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-blue-600 to-indigo-600 shadow-lg shadow-primary/40">
            <Building2 className="h-8 w-8 text-white" strokeWidth={2.2} />
          </span>
        </div>

        {/* Bouncing dots */}
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-1.5 w-1.5 rounded-full bg-primary/70 animate-bounce"
              style={{ animationDelay: `${i * 0.15}s`, animationDuration: "0.9s" }}
            />
          ))}
        </div>

        <div className="space-y-1.5">
          <p className="text-base font-semibold tracking-tight text-foreground">
            {title}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
        </div>

        {badge && (
          <span className="rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary">
            {badge}
          </span>
        )}

        {/* Indeterminate progress bar */}
        <div
          className="h-1.5 w-64 max-w-[70vw] overflow-hidden rounded-full bg-secondary"
          aria-hidden="true"
        >
          <div className="auth-loader-bar h-full rounded-full bg-gradient-to-r from-primary via-blue-500 to-indigo-500" />
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground/80">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          Secure session · please don&apos;t close this window
        </p>
      </div>
    </div>
  );
}
