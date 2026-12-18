# Android App Packaging Guide (PWA, In-Website APK Download & Trusted Web Activity)

HostelOps uses Next.js Server Components, **67** `/api/*` Route Handlers, PostgreSQL, and `HttpOnly` cookie authentication (`hostelops_session`). Because the database and multi-tenant guards live on the server, the fastest and safest way to ship an installable Android app (`.apk` or Google Play Store `.aab`) is **PWA + Trusted Web Activity (TWA)** pointing at your HTTPS Vercel deployment — paired with a built-in **`/app`** download page on the website itself.

---

## What Is Already Built Into This Repo

1. **Dedicated Mobile App & APK Download Page ([`/app`](../src/app/app/page.tsx) & [`AndroidDownloadCard`](../src/components/pwa/android-download-card.tsx)):**
   - Linked from the landing header & footer (`/`) and the Sign In / Sign Up portal (`/login`, `/register`).
   - When an `.apk` binary is configured (`ANDROID_APK_URL` or `public/downloads/hostelops-android.apk`), shows a live **`Download Android APK`** button plus 3-step install instructions.
   - Always exposes **1-Tap Chrome Android App Install** (`beforeinstallprompt` + fallback Chrome menu guide) so residents and staff can install immediately even before publishing an external `.apk`.
2. **APK Download Endpoint ([`GET /api/downloads/android`](../src/app/api/downloads/android/route.ts) & [`src/lib/pwa/apk.ts`](../src/lib/pwa/apk.ts)):**
   - Resolves `ANDROID_APK_URL` (validates `https://` or root-relative `/` paths; `302` redirect) or streams `public/downloads/hostelops-android.apk` with `Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment; filename="HostelOps-Android.apk"`, and `X-Content-Type-Options: nosniff`.
   - Returns `404 APK_NOT_PUBLISHED` JSON (`Cache-Control: no-store`) when neither source is published yet.
3. **GitHub Actions One-Click APK Builder ([`.github/workflows/android-apk.yml`](../.github/workflows/android-apk.yml)):**
   - Compiles signed `HostelOps-Android.apk` and Play Store `HostelOps-Android.aab` via JDK 17, Android SDK, and `@bubblewrap/cli` in the cloud (no local Java or Android SDK needed on your workstation), prints your SHA-256 fingerprint, uploads build artifacts, and can automatically attach the APK to a GitHub Release.
4. **Web App Manifest & Launcher Icons ([`src/app/manifest.ts`](../src/app/manifest.ts), [`public/icons/`](../public/icons/)):**
   - Served at `/manifest.webmanifest` (`display: "standalone"`, `start_url: "/"`, shortcuts to `/portal`, `/overview`, `/login`, `192x192`, `512x512`, `maskable`, and `apple-touch-icon`).
5. **Security-First Service Worker ([`public/sw.js`](../public/sw.js), [`public/offline.html`](../public/offline.html), [`PwaBootstrap`](../src/components/pwa/pwa-bootstrap.tsx)):**
   - Caches only `/offline.html` and `/icons/icon-192.png`. **Never caches `/api/*` or authenticated HTML**.
   - Served with strict security headers (`Cache-Control: no-cache, no-store, must-revalidate`, `Content-Security-Policy: default-src 'self'; script-src 'self'`, and `worker-src 'self'` in [`next.config.ts`](../next.config.ts)).
6. **Play Store Digital Asset Links ([`/.well-known/assetlinks.json`](../src/app/.well-known/assetlinks.json/route.ts) & [`src/lib/pwa/assetlinks.ts`](../src/lib/pwa/assetlinks.ts)):**
   - Dynamically serves Android App Links verification JSON from Vercel environment variables (`ANDROID_PACKAGE_NAME`, `ANDROID_SHA256_FINGERPRINTS`) so Android launches full-screen without a Chrome URL bar.

---

## Option A — Instant Android Install on `/app` (Works Immediately)

Once your site is live on HTTPS (e.g. Vercel):
1. Open `https://YOUR-LIVE-DOMAIN/app` (or tap **Android App** from `/` or `/login`) in **Chrome on Android**.
2. Tap **Install Directly in Chrome** (or Chrome menu **⋮ → Install app / Add to Home screen**).
3. Chrome installs HostelOps as a standalone WebAPK launcher app; UPI deep links (`upi://pay?...`), WhatsApp links (`https://wa.me/...`), and signed PDF view/download links open cleanly.

---

## Option B — Publish a Direct `.apk` Download on Your Website (Zero Local JDK Needed)

1. Push the repository to GitHub and deploy your latest web app to Vercel over HTTPS.
2. In GitHub, open **Actions → Build Android APK (TWA) → Run workflow**:
   - **`app_url`:** Your live Vercel URL (e.g. `https://hostelops.vercel.app`)
   - **`package_id`:** `in.hostelops.app` (or your organization ID)
   - **`publish_release`:** Checked (`true`) to publish `HostelOps-Android.apk` as a GitHub Release download asset.
   - *(Optional for Play Store continuity across releases: save `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, and `ANDROID_KEY_ALIAS` in GitHub Repository Secrets before running.)*
3. Copy the three environment values printed in the workflow's **Job Summary** into **Vercel → Settings → Environment Variables (Production)** and redeploy:
   - `ANDROID_PACKAGE_NAME` = `in.hostelops.app`
   - `ANDROID_SHA256_FINGERPRINTS` = `AA:BB:CC:...`
   - `ANDROID_APK_URL` = `https://github.com/<owner>/<repo>/releases/download/<tag>/HostelOps-Android.apk` *(or commit the downloaded APK to `public/downloads/hostelops-android.apk`)*
4. Visit `https://YOUR-LIVE-DOMAIN/app` — users now see a direct **`Download Android APK`** button serving `HostelOps-Android.apk` from `/api/downloads/android`.

### Option B (Alternative) — Build Locally with Bubblewrap CLI
Requires **Node.js 20+** and **JDK 17+**:
```bash
npm install -g @bubblewrap/cli
mkdir hostelops-android && cd hostelops-android
bubblewrap init --manifest https://YOUR-LIVE-DOMAIN/manifest.webmanifest
bubblewrap build
```
Extract the SHA-256 fingerprint (`keytool -list -v -keystore android.keystore -alias android`), configure `ANDROID_PACKAGE_NAME` + `ANDROID_SHA256_FINGERPRINTS`, and host `app-release-signed.apk` via `ANDROID_APK_URL` or `public/downloads/hostelops-android.apk`.

---

## Security Notes
- Never run `output: "export"` to embed static HTML without a server: API authorization, RBAC, Postgres queries, and `HttpOnly` JWT sessions depend on live Next.js server routes.
- External `upi://pay` intents (`UpiCheckoutDialog`), `https://wa.me/...` chats, and signed `?token=` PDFs (`Content-Disposition: inline` / `attachment`) work cleanly under Chrome TWA without weakening `X-Frame-Options: DENY` or `frame-ancestors 'none'`.
- `isSafeApkTargetUrl` ensures `ANDROID_APK_URL` only permits `https://` targets or root-relative `/downloads/*` paths (`http:`, `//`, and `javascript:` URLs are rejected).
