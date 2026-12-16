"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toErrorMessage } from "@/lib/http";

function ReasonDialogBody({
  onOpenChange,
  label,
  placeholder,
  confirmLabel,
  confirmVariant,
  required,
  initialValue,
  onConfirm,
}: {
  onOpenChange: (open: boolean) => void;
  label: string;
  placeholder: string;
  confirmLabel: string;
  confirmVariant: "default" | "destructive";
  required: boolean;
  initialValue: string;
  onConfirm: (value: string) => Promise<void> | void;
}) {
  const [value, setValue] = React.useState(initialValue);
  const [busy, setBusy] = React.useState(false);
  const [dialogError, setDialogError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (required && !value.trim()) return;
    setBusy(true);
    setDialogError(null);
    try {
      await onConfirm(value.trim());
      onOpenChange(false);
    } catch (err) {
      setDialogError(toErrorMessage(err, "Unable to complete action"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {dialogError && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {dialogError}
        </p>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="reason-dialog-input">{label}</Label>
        {required ? (
          <Textarea
            id="reason-dialog-input"
            rows={3}
            required
            autoFocus
            placeholder={placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : (
          <Input
            id="reason-dialog-input"
            autoFocus
            placeholder={placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={busy}
        >
          Cancel
        </Button>
        <Button type="submit" variant={confirmVariant} isLoading={busy}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  label = "Reason / Notes",
  placeholder = "Enter clear audit reason...",
  confirmLabel = "Confirm",
  confirmVariant = "default",
  required = true,
  initialValue = "",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label?: string;
  placeholder?: string;
  confirmLabel?: string;
  confirmVariant?: "default" | "destructive";
  required?: boolean;
  initialValue?: string;
  onConfirm: (value: string) => Promise<void> | void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {open && (
          <ReasonDialogBody
            key={`${title}-${initialValue}`}
            onOpenChange={onOpenChange}
            label={label}
            placeholder={placeholder}
            confirmLabel={confirmLabel}
            confirmVariant={confirmVariant}
            required={required}
            initialValue={initialValue}
            onConfirm={onConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
