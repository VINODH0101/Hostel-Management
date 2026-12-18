import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { AndroidDownloadCard } from "@/components/pwa/android-download-card";
import { getAndroidApkInfo } from "@/lib/pwa/apk";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Android App & APK Download — HostelOps",
  description:
    "Install HostelOps on Android directly from Chrome or download the signed Android APK package.",
};

export default function AndroidAppPage() {
  const apkInfo = getAndroidApkInfo();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to HostelOps
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-700"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            <Smartphone className="h-3.5 w-3.5" />
            Mobile Experience · PWA &amp; Trusted Web Activity
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Get HostelOps on Android
          </h1>
          <p className="mt-3 text-base leading-relaxed text-slate-600">
            Access hostel billing, UPI rent payments, resident onboarding, notices,
            leave requests, and maintenance tickets in full-screen app mode directly
            from your Android home screen.
          </p>
        </div>

        <div className="mt-8">
          <AndroidDownloadCard
            apkAvailable={apkInfo.available}
            apkSource={apkInfo.source}
            downloadPath={apkInfo.downloadPath}
            sizeBytes={apkInfo.sizeBytes}
          />
        </div>

        <section className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <ShieldCheck className="h-5 w-5 text-indigo-600" />
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              Verified Asset Links
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Configured for Android Digital Asset Links at{" "}
              <code className="font-mono">/.well-known/assetlinks.json</code> so signed
              TWA builds launch cleanly without browser chrome.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <Lock className="h-5 w-5 text-indigo-600" />
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              Zero-Cache Financial APIs
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              The service worker caches only the offline page and brand icon — session
              cookies, ledger entries, and invoices always stay network-only.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <Smartphone className="h-5 w-5 text-indigo-600" />
            <h2 className="mt-3 text-sm font-semibold text-slate-900">
              All Portals Included
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              One Android app supports Owners, Staff, Residents, and Guardians using the
              same role-based access controls as the web portal.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
