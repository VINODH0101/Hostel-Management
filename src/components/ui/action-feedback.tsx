"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Alert } from "@/components/ui/alert";

export type FeedbackState = {
  type: "error" | "success" | "info";
  text: string;
} | null;

export function ActionFeedback({
  feedback,
  onDismiss,
  className,
}: {
  feedback: FeedbackState;
  onDismiss?: () => void;
  className?: string;
}) {
  if (!feedback) return null;

  const variant =
    feedback.type === "error"
      ? "destructive"
      : feedback.type === "success"
        ? "success"
        : "info";

  return (
    <Alert variant={variant} className={className}>
      <div className="flex items-start justify-between gap-2">
        <span className="leading-relaxed">{feedback.text}</span>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss message"
            className="rounded p-0.5 opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </Alert>
  );
}
