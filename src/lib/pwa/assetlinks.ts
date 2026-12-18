const SHA256_FINGERPRINT_PATTERN = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Builds the Android Digital Asset Links statement list for Trusted Web Activity (TWA) verification. */
export function buildAndroidAssetLinks(input: {
  packageName?: string | null;
  fingerprintsRaw?: string | null;
}) {
  const packageName = input.packageName?.trim();
  if (!packageName) return [];

  const fingerprints = (input.fingerprintsRaw ?? "")
    .split(",")
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => SHA256_FINGERPRINT_PATTERN.test(fp));

  if (fingerprints.length === 0) return [];

  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
