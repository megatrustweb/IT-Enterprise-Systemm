import { NextResponse } from "next/server";

export const dynamic = "force-static";

/**
 * Digital Asset Links — proves the MegaTrust Support Android app (the TWA) is
 * allowed to open this site fullscreen, without a browser address bar.
 *
 * The fingerprint is the SHA-256 of the APK's signing certificate. It is read
 * from ANDROID_CERT_FINGERPRINT so the key can rotate without a code change; the
 * value is set in .env after the signed APK is built.
 */
export function GET() {
  const fingerprint = (process.env.ANDROID_CERT_FINGERPRINT || "").trim();
  const body = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: process.env.ANDROID_PACKAGE_NAME || "com.megatrust.support",
        sha256_cert_fingerprints: fingerprint ? [fingerprint] : [],
      },
    },
  ];
  return NextResponse.json(body, {
    headers: { "Content-Type": "application/json" },
  });
}
