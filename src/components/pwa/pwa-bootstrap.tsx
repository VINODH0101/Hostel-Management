"use client";

import * as React from "react";
import Link from "next/link";
import { Download, X } from "lucide-react";
import {
  BeforeInstallPromptEvent,
  dismissInstallBanner,
  setDeferredInstallPrompt,
  triggerInstallPrompt,
  useDeferredInstallPrompt,
  useInstallBannerDismissed,
  useIsStandaloneMode,
} from "@/lib/pwa/install-prompt";

export function PwaBootstrap() {
  const deferredPrompt = useDeferredInstallPrompt();
  const dismissed = useInstallBannerDismissed();
  const isStandalone = useIsStandaloneMode();

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Non-fatal in restricted or automated browser environments
        });
    }

    function handleBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    }

    function handleAppInstalled() {
      setDeferredInstallPrompt(null);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  async function handleInstall() {
    const outcome = await triggerInstallPrompt(deferredPrompt);
    if (outcome === "dismissed") {
      dismissInstallBanner();
    }
  }

  if (!deferredPrompt || dismissed || isStandalone) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Install HostelOps app"
      className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-indigo-200 bg-white/95 px-4 py-3 text-slate-900 shadow-lg backdrop-blur"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
        <Download className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">
          Install HostelOps App
        </p>
        <p className="text-xs text-slate-500">
          Fast home-screen launch for Android &amp; desktop.{" "}
          <Link href="/app" className="font-medium text-indigo-600 hover:underline">
            Get APK
          </Link>
        </p>
      </div>
      <button
        type="button"
        onClick={handleInstall}
        className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
      >
        Install
      </button>
      <button
        type="button"
        onClick={dismissInstallBanner}
        aria-label="Dismiss install prompt"
        className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
