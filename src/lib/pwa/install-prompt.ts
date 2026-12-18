"use client";

import * as React from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "hostelops_pwa_install_dismissed";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
const dismissListeners = new Set<() => void>();

function notifyPromptListeners() {
  for (const listener of promptListeners) {
    listener();
  }
}

export function setDeferredInstallPrompt(
  event: BeforeInstallPromptEvent | null
) {
  deferredPrompt = event;
  notifyPromptListeners();
}

export function useDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return React.useSyncExternalStore(
    (listener) => {
      promptListeners.add(listener);
      return () => promptListeners.delete(listener);
    },
    () => deferredPrompt,
    () => null
  );
}

export function dismissInstallBanner() {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage?.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage quota errors
    }
  }
  for (const listener of dismissListeners) {
    listener();
  }
}

export function useInstallBannerDismissed(): boolean {
  return React.useSyncExternalStore(
    (listener) => {
      dismissListeners.add(listener);
      return () => dismissListeners.delete(listener);
    },
    () => {
      if (typeof window === "undefined") return false;
      try {
        return window.sessionStorage?.getItem(DISMISS_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => false
  );
}

export function useIsStandaloneMode(): boolean {
  return React.useSyncExternalStore(
    (listener) => {
      if (typeof window === "undefined" || !window.matchMedia) {
        return () => {};
      }
      const mq = window.matchMedia("(display-mode: standalone)");
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    },
    () => {
      if (typeof window === "undefined") return false;
      const matchesMedia =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches;
      const iosStandalone = Boolean(
        (window.navigator as { standalone?: boolean }).standalone
      );
      return matchesMedia || iosStandalone;
    },
    () => false
  );
}

export async function triggerInstallPrompt(
  promptEvent: BeforeInstallPromptEvent | null
): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!promptEvent) return "unavailable";
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  setDeferredInstallPrompt(null);
  return choice.outcome;
}
