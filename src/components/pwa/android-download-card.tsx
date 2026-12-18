"use client";

import * as React from "react";
import {
  CheckCircle2,
  Chrome,
  Download,
  ExternalLink,
  Smartphone,
} from "lucide-react";
import {
  triggerInstallPrompt,
  useDeferredInstallPrompt,
  useIsStandaloneMode,
} from "@/lib/pwa/install-prompt";

interface AndroidDownloadCardProps {
  apkAvailable: boolean;
  apkSource: "external_url" | "local_file" | "none";
  downloadPath: string;
  sizeBytes: number | null;
}

function formatApkSize(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AndroidDownloadCard({
  apkAvailable,
  apkSource,
  downloadPath,
  sizeBytes,
}: AndroidDownloadCardProps) {
  const deferredPrompt = useDeferredInstallPrompt();
  const isStandalone = useIsStandaloneMode();
  const [installFeedback, setInstallFeedback] = React.useState<string | null>(
    null
  );

  const formattedSize = formatApkSize(sizeBytes);

  async function handleBrowserInstall() {
    setInstallFeedback(null);
    const outcome = await triggerInstallPrompt(deferredPrompt);
    if (outcome === "accepted") {
      setInstallFeedback(
        "Installation started. Check your Android home screen or app drawer."
      );
    } else if (outcome === "dismissed") {
      setInstallFeedback(
        "Install prompt dismissed. You can install anytime from Chrome's menu (⋮ → Install app)."
      );
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              HostelOps for Android
            </h2>
            <p className="text-xs text-slate-500">
              Full-screen Trusted Web Activity &amp; Installable App
            </p>
          </div>
        </div>

        {apkAvailable ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {formattedSize ? `Signed APK Ready (${formattedSize})` : "APK Package Ready"}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            <Chrome className="h-3.5 w-3.5" />
            Instant Chrome App Install Ready
          </span>
        )}
      </div>

      {isStandalone && (
        <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            You are currently viewing HostelOps in installed standalone app mode.
          </span>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        {apkAvailable ? (
          <a
            href={downloadPath}
            download="HostelOps-Android.apk"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Download className="h-4 w-4" />
            Download Android APK
            {apkSource === "external_url" && (
              <ExternalLink className="h-3.5 w-3.5 opacity-80" />
            )}
          </a>
        ) : null}

        {deferredPrompt && !isStandalone ? (
          <button
            type="button"
            onClick={handleBrowserInstall}
            className={
              apkAvailable
                ? "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                : "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
            }
          >
            <Chrome className="h-4 w-4" />
            Install Directly in Chrome
          </button>
        ) : null}
      </div>

      {installFeedback && (
        <p className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
          {installFeedback}
        </p>
      )}

      {apkAvailable ? (
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <h3 className="text-sm font-semibold text-slate-900">
            How to install the APK on your Android phone
          </h3>
          <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
            <li>
              Tap <strong className="text-slate-800">Download Android APK</strong>{" "}
              above to download <code className="font-mono">HostelOps-Android.apk</code>.
            </li>
            <li>
              Open the downloaded file from your browser notification or Files app.
            </li>
            <li>
              If Android prompts{" "}
              <span className="font-medium text-slate-800">
                &ldquo;Install unknown apps&rdquo;
              </span>
              , enable permission for your browser once and tap{" "}
              <strong className="text-slate-800">Install</strong>.
            </li>
          </ol>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
            <h3 className="text-sm font-semibold text-slate-900">
              1-Tap Install on Android Chrome (Live Now)
            </h3>
            <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
              <li>Open this website in Chrome on your Android phone.</li>
              <li>
                Tap the top-right browser menu (<strong className="text-slate-800">⋮</strong>)
                and select <strong className="text-slate-800">Install app</strong> or{" "}
                <strong className="text-slate-800">Add to Home screen</strong>.
              </li>
              <li>
                Chrome packages HostelOps as a native-style WebAPK app icon on your
                home screen — no Play Store warning and auto-updates with the web app.
              </li>
            </ol>
          </div>

          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Direct .apk Binary Not Attached Yet
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              To enable the one-click <code className="font-mono">.apk</code> file download
              button on this page, run the GitHub Actions{" "}
              <code className="font-mono">Build Android APK</code> workflow and configure{" "}
              <code className="font-mono">ANDROID_APK_URL</code> in Vercel (or commit{" "}
              <code className="font-mono">public/downloads/hostelops-android.apk</code>).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
