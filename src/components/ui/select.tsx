"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const WRAPPER_TOKEN_RE =
  /^(?:(?:sm|md|lg|xl|2xl):)?(?:-?(?:m|mx|my|mt|mr|mb|ml|ms|me)-|w-|min-w-|max-w-|flex-1$|flex-auto$|flex-initial$|flex-none$|shrink(?:-|$)|grow(?:-|$)|col-span-|row-span-|self-|justify-self-|order-)/;

function splitSelectClassName(className?: string) {
  if (!className) {
    return { wrapperClasses: "w-full", selectClasses: "" };
  }
  const wrapperTokens: string[] = [];
  const selectTokens: string[] = [];
  for (const token of className.trim().split(/\s+/)) {
    if (!token) continue;
    if (WRAPPER_TOKEN_RE.test(token)) {
      wrapperTokens.push(token);
    } else {
      selectTokens.push(token);
    }
  }
  const hasBaseWidth = wrapperTokens.some((token) => /^w-/.test(token));
  return {
    wrapperClasses: cn(hasBaseWidth ? undefined : "w-full", wrapperTokens),
    selectClasses: selectTokens.join(" "),
  };
}

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => {
  const { wrapperClasses, selectClasses } = splitSelectClassName(className);
  return (
    <div className={cn("group relative flex items-center", wrapperClasses)}>
      <select
        ref={ref}
        className={cn(
          "peer flex h-10 w-full appearance-none truncate rounded-xl border border-input/90 bg-card pl-3.5 pr-9 py-2 text-sm leading-snug text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:border-indigo-300/80 dark:hover:border-indigo-700/70 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer [&>option]:bg-card [&>option]:text-foreground",
          selectClasses
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground transition-colors group-hover:text-foreground peer-focus-visible:text-primary peer-disabled:opacity-40"
      />
    </div>
  );
});
Select.displayName = "Select";
