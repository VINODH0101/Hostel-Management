"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Lock, PlayCircle } from "lucide-react";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

export function AuthPortal({
  initialTab = "signin",
  showDemo = false,
}: {
  initialTab?: "signin" | "signup";
  showDemo?: boolean;
}) {
  const [activeTab, setActiveTab] = React.useState<"signin" | "signup">(
    initialTab
  );

  return (
    <div className="relative min-h-screen flex flex-col justify-center p-4 sm:p-6 bg-background overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/3 h-96 w-96 rounded-full bg-indigo-500/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/4 h-80 w-80 rounded-full bg-teal-500/10 blur-3xl"
      />

      <div
        className={`relative w-full mx-auto space-y-5 ${
          activeTab === "signup" ? "max-w-5xl" : "max-w-md"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to HostelOps Home
          </Link>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-card/80 px-2.5 py-0.5 font-medium">
              <Lock className="h-3 w-3 text-emerald-600" /> Protected Workspace
            </span>
            {showDemo && (
              <Link
                href="/demo"
                className="inline-flex items-center gap-1 rounded-full border border-teal-300/70 bg-teal-50/80 px-2.5 py-0.5 font-medium text-teal-800 hover:bg-teal-100/80 dark:border-teal-800/70 dark:bg-teal-950/40 dark:text-teal-300 transition-colors"
              >
                <PlayCircle className="h-3 w-3" /> Live Demo
              </Link>
            )}
          </div>
        </div>

        {/* Clean unified Sign In / Sign Up switcher */}
        <div
          role="tablist"
          aria-label="Account access mode"
          className={`grid grid-cols-2 rounded-xl border border-border/80 bg-muted/50 p-1 ${
            activeTab === "signup" ? "max-w-sm" : "w-full"
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "signin"}
            onClick={() => setActiveTab("signin")}
            className={`rounded-lg py-2 px-3 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "signin"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "signup"}
            onClick={() => setActiveTab("signup")}
            className={`rounded-lg py-2 px-3 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "signup"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Sign Up
          </button>
        </div>

        {activeTab === "signin" ? (
          <SignInForm
            showDemo={showDemo}
            onSwitchToSignUp={() => setActiveTab("signup")}
          />
        ) : (
          <SignUpForm onSwitchToSignIn={() => setActiveTab("signin")} />
        )}

        <div className="border-t border-border pt-4 text-center text-xs text-muted-foreground">
          <span>On an Android phone? </span>
          <Link
            href="/app"
            className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Get the HostelOps Android App (APK / Install)
          </Link>
        </div>
      </div>
    </div>
  );
}
