import { NextRequest } from "next/server";
import { handleApiError } from "@/lib/errors";
import { buildAndroidApkDownloadResponse } from "@/lib/pwa/apk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    return await buildAndroidApkDownloadResponse(req.url);
  } catch (error) {
    return handleApiError(error);
  }
}
