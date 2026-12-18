import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { buildAndroidAssetLinks } from "@/lib/pwa/assetlinks";

export async function GET() {
  const env = getEnv();
  const payload = buildAndroidAssetLinks({
    packageName: env.ANDROID_PACKAGE_NAME,
    fingerprintsRaw: env.ANDROID_SHA256_FINGERPRINTS,
  });

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, max-age=3600",
    },
  });
}
