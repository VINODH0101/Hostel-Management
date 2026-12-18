import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { AppError, handleApiError } from "@/lib/errors";

export const DEFAULT_LOCAL_APK_RELATIVE_PATH = path.join(
  "downloads",
  "hostelops-android.apk"
);
export const ANDROID_APK_FILENAME = "HostelOps-Android.apk";
export const ANDROID_APK_CONTENT_TYPE =
  "application/vnd.android.package-archive";

export interface AndroidApkInfo {
  available: boolean;
  source: "external_url" | "local_file" | "none";
  downloadPath: string;
  externalUrl: string | null;
  localFilePath: string | null;
  sizeBytes: number | null;
}

/** Validates that a configured APK target is either an https:// URL or a root-relative path. */
export function isSafeApkTargetUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Resolves whether a downloadable Android APK is published via ANDROID_APK_URL or public/downloads. */
export function getAndroidApkInfo(options?: {
  envUrl?: string | null;
  publicDir?: string;
}): AndroidApkInfo {
  const configuredUrl =
    options && "envUrl" in options
      ? (options.envUrl ?? "").trim()
      : (getEnv().ANDROID_APK_URL ?? "").trim();

  if (configuredUrl && isSafeApkTargetUrl(configuredUrl)) {
    return {
      available: true,
      source: "external_url",
      downloadPath: "/api/downloads/android",
      externalUrl: configuredUrl,
      localFilePath: null,
      sizeBytes: null,
    };
  }

  const basePublicDir =
    options?.publicDir ?? path.join(process.cwd(), "public");
  const localFilePath = path.join(
    basePublicDir,
    DEFAULT_LOCAL_APK_RELATIVE_PATH
  );

  try {
    if (fs.existsSync(localFilePath)) {
      const stat = fs.statSync(localFilePath);
      if (stat.isFile() && stat.size > 0) {
        return {
          available: true,
          source: "local_file",
          downloadPath: "/api/downloads/android",
          externalUrl: null,
          localFilePath,
          sizeBytes: stat.size,
        };
      }
    }
  } catch {
    // Ignore filesystem read errors and treat local APK as unavailable
  }

  return {
    available: false,
    source: "none",
    downloadPath: "/api/downloads/android",
    externalUrl: null,
    localFilePath: null,
    sizeBytes: null,
  };
}

/** Builds the HTTP response for GET /api/downloads/android. */
export async function buildAndroidApkDownloadResponse(
  reqUrl: string,
  apk: AndroidApkInfo = getAndroidApkInfo()
): Promise<NextResponse> {
  if (apk.source === "external_url" && apk.externalUrl) {
    const targetUrl = new URL(apk.externalUrl, reqUrl);
    return NextResponse.redirect(targetUrl, {
      status: 302,
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (apk.source === "local_file" && apk.localFilePath) {
    const fileBuffer = await fs.promises.readFile(
      /*turbopackIgnore: true*/ apk.localFilePath
    );
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": ANDROID_APK_CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="${ANDROID_APK_FILENAME}"`,
        "Content-Length": String(fileBuffer.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const response = handleApiError(
    new AppError(
      "The Android APK package is not published yet. Install HostelOps directly from Android Chrome on /app, or publish ANDROID_APK_URL / public/downloads/hostelops-android.apk.",
      404,
      "APK_NOT_PUBLISHED"
    )
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
