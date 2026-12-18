# Deploying HostelOps to Vercel — Start to End

This guide takes you from a local checkout to a working production deployment at a public Vercel URL.

Related guides: [Product Guide](./PRODUCT-GUIDE.md) · [Architecture](./ARCHITECTURE.md) · [WhatsApp Messaging Setup](./WHATSAPP-MESSAGING.md) · [Android & PWA Packaging](./ANDROID-PWA-GUIDE.md) · [Security & Compliance](./SECURITY-AND-COMPLIANCE.md) · [API Reference](./API-REFERENCE.md) · [AI Process Log](./AI-DEVELOPMENT-PROCESS.md)

The app is a Next.js 16 application that needs a hosted PostgreSQL database. Local development can use the embedded PGlite database, but **production on Vercel must use a hosted PostgreSQL service** such as [Neon](https://neon.tech) or [Supabase](https://supabase.com). Vercel's serverless filesystem is temporary, so PGlite is not suitable there.

---

## 0. What you need

- [ ] Node.js 20 or newer and npm
- [ ] A GitHub account with this project pushed to a repository
- [ ] A Vercel account (Hobby plan works)
- [ ] A hosted PostgreSQL database — Neon is recommended for simplicity
- [ ] About 15–20 minutes

---

## 1. Create the production database (Neon)

1. Sign in at <https://neon.tech> and create a project.
2. Choose a region close to your Vercel users (for India, Singapore is usually a good choice).
3. Open **Connection Details** and copy **two** connection strings:

   | Use | Which string | Example |
   |---|---|---|
   | Application runtime (Vercel) | **Pooled** connection | `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require` |
   | Migrations from your terminal | **Direct** (non-pooled) connection | `postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require` |

   Keep `sslmode=require` in both. The pooled host usually contains `-pooler`.

> **Why two strings?** Vercel functions are short-lived and can open many connections. The pooled URL prevents connection exhaustion. Schema migrations are safer over the direct URL because they use longer-running sessions.

### Supabase alternative

1. Create a project at <https://supabase.com>.
2. Go to **Project Settings → Database → Connection string**.
3. Use the **Session pooler / direct** string for migrations and the **transaction pooler** string (port `6543`) for the app.
4. Add `?sslmode=require` if it is not already present.

---

## 2. Prepare the project locally

From the project folder:

```powershell
npm install
```

Make sure `.env` is **not** committed. The repo already ignores `.env`, `.env.local`, `.pglite`, and `.uploads`.

Generate two strong secrets.

**PowerShell:**

```powershell
# 48-character random hex secret
-join ((1..48) | ForEach-Object { "0123456789abcdef"[Get-Random -Maximum 16] })
```

**macOS / Linux:**

```bash
openssl rand -hex 32
```

You will use the generated values as `AUTH_SECRET` (32+ characters) and `GATEWAY_WEBHOOK_SECRET` (24+ characters).

---

## 3. Apply migrations to the production database

Vercel does not give you a shell inside a deployment, so migrations and seeding are run **from your own terminal against the Neon database**, not from a Vercel build or function. The commands only need the database connection string.

Stop any local `npm run dev` process first. PGlite cannot be migrated while the dev server holds its file lock.

Use the **direct** (non-pooled) Neon connection string, not the `-pooler` one. Migrations hold a session open for several statements, and poolers can drop it mid-migration.

**PowerShell:**

```powershell
$env:DATABASE_URL="postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require"
$env:AUTH_SECRET="paste-your-strong-secret"
$env:GATEWAY_WEBHOOK_SECRET="paste-your-webhook-secret"
$env:NEXT_PUBLIC_APP_URL="https://your-app.vercel.app"

npm run db:migrate
```

**macOS / Linux:**

```bash
export DATABASE_URL="postgresql://user:password@ep-xxx.region.aws.neon.tech/neondb?sslmode=require"
export AUTH_SECRET="paste-your-strong-secret"
export GATEWAY_WEBHOOK_SECRET="paste-your-webhook-secret"
export NEXT_PUBLIC_APP_URL="https://your-app.vercel.app"

npm run db:migrate
```

Variables you set in the terminal take priority over `.env`, so your local `pglite://` value is not used for this run.

A successful run prints:

```text
[db:migrate] Migrations applied successfully (PostgreSQL)
```

### Get the connection string from Vercel instead

If you already added `DATABASE_URL` in the Vercel project, you can pull it down instead of pasting it:

```powershell
npx vercel link
npx vercel env pull .env.production.local
```

Open `.env.production.local`, copy the **direct** URL (remove `-pooler` from the host if the pulled value is pooled), and use it in the `$env:DATABASE_URL` line above.

### Optional: load demo data

Only do this for a demo or evaluation deployment, never for a real customer database. Demo accounts use the password `Demo@1234`.

```powershell
npm run db:seed
```

`db:seed` runs any pending migrations first, so it also works on a brand-new database as a single command. The seed is idempotent: running it again detects the existing demo organization and stops.

To seed without the demo content, skip this step entirely and register a new organization from `/register` after deploy.

### Verify the data landed in Neon

In the Neon console, open **SQL Editor** and run:

```sql
SELECT count(*) FROM organizations;
SELECT count(*) FROM users;
SELECT count(*) FROM beds;
```

For a seeded demo database the counts are non-zero (the demo organization is `sapphire-demo`). Empty tables mean the command ran against a different database URL.

### Why migrations are not part of the Vercel build

`vercel.json` intentionally uses `"buildCommand": "npm run build"`. Running `db:migrate` during the build would:

- execute for every preview deployment, not just production;
- race when two deployments build at once;
- fail the whole deployment if the database is briefly unreachable.

Run migrations as an explicit step before or right after promoting a deployment.

---

## 4. Push the project to GitHub

```powershell
git add .
git commit -m "Deploy HostelOps on Vercel"
git branch -M main
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
git push -u origin main
```

Confirm that `.env`, `.pglite`, and `.uploads` were not pushed.

---

## 5. Deploy on Vercel

### Option A — Vercel dashboard (recommended)

1. Go to <https://vercel.com/new>.
2. Import your GitHub repository.
3. Configure the project:
   - **Framework Preset:** Next.js (auto-detected)
   - **Root Directory:** the repository root
   - **Build Command:** `npm run build`
   - **Output Directory:** leave empty (Next.js default)
   - **Install Command:** `npm install`
4. Open **Environment Variables** and add the values below.
5. Click **Deploy**.

### Option B — Vercel CLI

```powershell
npx vercel login
npx vercel link
npx vercel env add DATABASE_URL production
npx vercel env add AUTH_SECRET production
npx vercel env add GATEWAY_WEBHOOK_SECRET production
npx vercel env add NEXT_PUBLIC_APP_URL production
npx vercel --prod
```

### Environment variables

| Variable | Required | Value |
|---|---|---|
| `DATABASE_URL` | Yes | **Pooled** PostgreSQL connection string (`postgresql://...sslmode=require`) |
| `AUTH_SECRET` | Yes | Random 32+ character secret. Production refuses values starting with `dev-`. |
| `GATEWAY_WEBHOOK_SECRET` | Yes | Random 24+ character secret used to verify payment callbacks. |
| `NEXT_PUBLIC_APP_URL` | Yes | Your final HTTPS site URL, e.g. `https://hostelops.vercel.app` or your custom domain. |
| `UPLOAD_STORAGE` | Recommended | `auto` (prefers Vercel Blob or S3 when configured; falls back to PostgreSQL `stored_file_blobs` if disk is read-only) |
| `BLOB_READ_WRITE_TOKEN` | Recommended (or S3) | Token from Vercel **Storage → Blob** store for persistent KYC document storage |
| `S3_BUCKET` / `S3_REGION` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_ENDPOINT` | Alternative to Blob | AWS S3 or Cloudflare R2 credentials for SigV4 object storage |
| `RESEND_API_KEY` / `EMAIL_FROM` | Recommended | Enables transactional emails (verification links, staff invites, resident onboarding, password setup/reset & rent alerts) |
| `WHATSAPP_CLOUD_API_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` | Optional | Meta Cloud API credentials; unconfigured environments automatically fall back to `IN_APP` + `wa.me` links |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` / `WHATSAPP_RENT_TEMPLATE_NAME` / `WHATSAPP_NOTICE_TEMPLATE_NAME` | Optional | Meta webhook handshake & HMAC signature, plus optional Utility template names for cold outbound reminders |
| `WHATSAPP_TEMPLATE_LANGUAGE` / `WHATSAPP_API_VERSION` / `WHATSAPP_DEFAULT_COUNTRY_CODE` | Optional (`en` / `v21.0` / `91`) | Template language, Graph API version, and default country dial code |
| `CRON_SECRET` | Optional | Bearer / `x-cron-secret` token securing scheduled `/api/cron/rent-reminders` jobs |
| `PAYMENT_GATEWAY_PROVIDER` | Optional (`auto`) | `auto` selects `razorpay` -> `upi_direct` -> `sandbox` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Optional | Enables live Razorpay Orders & `X-Razorpay-Signature` webhooks |
| `MERCHANT_UPI_VPA` / `MERCHANT_UPI_NAME` | Optional | Enables direct NPCI UPI QR intents (`upi_direct`) without a PSP gateway |
| `ENABLE_DEMO_LOGIN` | Optional | Leave unset (`false`) in production so demo credentials and one-click launchers remain hidden |
| `ANDROID_PACKAGE_NAME` / `ANDROID_SHA256_FINGERPRINTS` | Optional | Configures `/.well-known/assetlinks.json` for Google Play Store TWA (`Bubblewrap`) full-screen verification |
| `ANDROID_APK_URL` | Optional | Configures `GET /api/downloads/android` redirect and `/app` direct APK download button (fallback: `public/downloads/hostelops-android.apk`) |

Set these for **Production**. Also set them for **Preview** only if you want preview deployments to use the same database. Prefer a separate preview database if you use previews heavily.

> **Do not** put the direct (non-pooled) URL in Vercel for normal runtime traffic unless your database plan and traffic are small. Use the pooled URL.

---

## 6. Verify the deployment

Replace `YOUR-DOMAIN` with your Vercel URL.

1. **Health check** — open `https://YOUR-DOMAIN/api/health`.
   Expected response:

   ```json
   { "status": "ok", "service": "hostel-management", "timestamp": "..." }
   ```

2. **Login & Demo pages** — open `https://YOUR-DOMAIN/login` and `https://YOUR-DOMAIN/demo` and verify that **Quick Demo Sign-In cards and demo credentials are hidden** (`/demo` shows "Live Demo Sandbox Disabled") in production.
3. Register a new organization (confirm verification link delivery and `403 EMAIL_NOT_VERIFIED` before verification) or sign in with an existing verified account (`owner@demo.hostelops.in` and `director@demo.hostelops.in` co-approver if demo seed was intentionally loaded).
4. Verify HTTP security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy`, `Strict-Transport-Security`).
5. Upload a resident PNG/PDF document on `/residents` or `/onboarding/[token]` and verify it downloads cleanly with `X-Content-Type-Options: nosniff` (and rejects non-image/PDF spoofed files with `415`).
6. Check public & workspace routes load cleanly (`/login`, `/register`, `/verify-email`, `/reset-password`, plus `/overview`, `/properties`, `/rooms`, `/residents`, `/finance`, `/checkout`, `/maintenance`, `/communications`, `/operations`, `/staff`, `/platform`, `/portal`, `/guardian`).

If `/api/health` returns `503`, the database connection is wrong. Check the `DATABASE_URL`, SSL mode, and that migrations were applied.

---

## 7. Post-deploy checklist

- [ ] `/api/health` returns `status: "ok"`
- [ ] Login works with a real (non-demo) account
- [ ] The Vercel deployment logs show no repeated database errors
- [ ] `AUTH_SECRET` and `GATEWAY_WEBHOOK_SECRET` are unique and not the example values
- [ ] `NEXT_PUBLIC_APP_URL` matches the live URL
- [ ] Demo data is either intentionally loaded or absent
- [ ] Database backups are enabled in Neon/Supabase
- [ ] A custom domain is added and HTTPS is active (optional)
- [ ] `vercel.json` no longer runs migrations during the build

### Add a custom domain

1. Open the Vercel project → **Settings → Domains**.
2. Add `app.yourdomain.com`.
3. Create the DNS record Vercel shows.
4. Update `NEXT_PUBLIC_APP_URL` to the custom domain and redeploy.

### Future schema changes

Run migrations from your machine against the **direct** URL before or right after deploying the new code:

```powershell
$env:DATABASE_URL="postgresql://user:password@direct-host/dbname?sslmode=require"
npm run db:migrate
```

Migrations are intentionally **not** part of the Vercel build. Running them during a build would also run them for every preview deployment and can fail while the build environment is still starting.

---

## 8. Important limitations and how to handle them

### Document storage on Vercel (Vercel Blob, S3/R2 & PostgreSQL fallback)

The app uses a multi-backend private upload adapter (`src/lib/storage`):
1. **Vercel Blob (recommended on Vercel):** set `BLOB_READ_WRITE_TOKEN` (from **Storage → Blob**). Files are validated by magic bytes (PNG, JPEG, WebP, PDF, max 5 MB) and stored privately via Vercel Blob REST API (`blob:` keys).
2. **S3 / Cloudflare R2:** set `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (and `S3_ENDPOINT` for R2/MinIO). Uses native AWS Signature V4 requests (`s3:` keys).
3. **PostgreSQL `stored_file_blobs` fallback:** if running on Vercel without external object storage, local disk writes catch `EROFS`/`EACCES` or `UPLOAD_STORAGE=database` routes files into PostgreSQL `stored_file_blobs` (`db:` keys) so uploads never return a `500` error, while keeping database size modest.
4. **Local disk (`UPLOAD_DIR`):** used in local development (`./.uploads`).

### WhatsApp Cloud API & In-App Fallback

Set `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` in Vercel env (plus optional `WHATSAPP_APP_SECRET`, `WHATSAPP_RENT_TEMPLATE_NAME`, `WHATSAPP_NOTICE_TEMPLATE_NAME`, and `CRON_SECRET`) and link the business number inside `/communications` to automatically dispatch onboarding invites, monthly rent alerts, payment receipts, ticket/gate-pass updates, direct resident messages, bulk announcements, and bulk rent reminders over Meta WhatsApp Graph API. In the Meta Developer Dashboard, point the WhatsApp Webhook Callback URL to `https://YOUR-DOMAIN/api/webhooks/whatsapp` using the exact `WHATSAPP_WEBHOOK_VERIFY_TOKEN` so delivery statuses and `STOP` opt-outs sync automatically. When unconfigured, disabled, opted-out, or experiencing Meta API outages, messages automatically fall back to `IN_APP` (`FALLBACK_IN_APP` with `WhatsAppBulkDesk` 1-click queue preserved). See [WHATSAPP-MESSAGING.md](./WHATSAPP-MESSAGING.md) for the complete capability and Utility template setup guide.

### UPI & Payment Gateway Modes

Configure `PAYMENT_GATEWAY_PROVIDER` (`auto` by default):
- **Razorpay live/test:** Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`, and configure your Razorpay Webhook URL to `https://YOUR-DOMAIN/api/webhooks/gateway` for `payment.captured`, `payment.failed`, and `refund.processed`.
- **Direct UPI Intent (`upi_direct`):** Set `MERCHANT_UPI_VPA` (and optional `MERCHANT_UPI_NAME`) to generate scan-and-pay NPCI `upi://pay` QR codes with UTR proof reconciliation without paying gateway fees.
- **Sandbox (`sandbox`):** Active automatically when neither Razorpay nor `MERCHANT_UPI_VPA` is configured; renders an interactive NPCI UPI QR preview plus signed webhook confirmation for demos (`simulationAllowed` is automatically disabled whenever live Razorpay or Direct UPI mode is active).

### Never use PGlite in production

If `DATABASE_URL` is missing, the app falls back to embedded PGlite. On Vercel this creates a temporary database that loses all data. Always set a real `postgresql://` URL in the Vercel environment.

### Serverless connection limits

A serverless function can scale to many instances. Use the pooled database URL and keep the connection pool small. The app already reuses one pool per process, but a free database tier may still limit concurrent connections. If you see `too many clients already`, use a pooled URL or upgrade the database plan.

### Large exports and PDFs

Invoice PDFs, receipts, CSV/XLSX exports, and finance reports are generated inside the request. They work on Vercel, but very large portfolios may approach the function execution limit. Keep report date ranges modest on the Hobby plan.

---

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Build fails with `Invalid environment configuration` | Missing or weak env vars at build time | Add `AUTH_SECRET` etc. to Vercel Production env and redeploy. |
| `/api/health` returns `503` | Wrong `DATABASE_URL` or migrations not run | Verify the pooled URL, `sslmode=require`, and run `npm run db:migrate` with the direct URL. |
| `Production deployment must set a strong AUTH_SECRET` | Still using the development default | Generate a new random secret and redeploy. |
| `too many clients already` | Direct URL or connection pool exhaustion | Use the pooled Neon/Supabase URL. |
| Login works but pages are empty | Demo seed not loaded or wrong database | Run `npm run db:seed` against the same production database, or register a new organization. |
| Document upload returns `415` or storage error | Spoofed file magic bytes or missing storage credentials | Upload a valid PNG, JPEG, WebP, or PDF (`<= 5 MB`), and configure `BLOB_READ_WRITE_TOKEN`, `S3_*`, or `UPLOAD_STORAGE=database`. |
| Migration command fails with a PGlite abort | A local dev server is holding `.pglite` | Stop `npm run dev`, close other Node processes, and rerun. |
| Changes do not appear after deploy | Old production deployment cached | Trigger a redeploy in Vercel and hard-refresh the browser. |

---

## 10. Rollback

1. Open the Vercel project → **Deployments**.
2. Select the last known-good deployment.
3. Click **Promote to Production**.

Database migrations are forward-only. If a release changed the schema, restore the database from a backup or apply a carefully reviewed down-migration before promoting an older build.

---

## 11. Security checklist

- [x] Security headers (`X-Frame-Options`, CSP, HSTS, `nosniff`), rate limiting, account lockout, and email verification configured
- [x] Demo quick-login UI automatically hidden when `NODE_ENV=production` (`ENABLE_DEMO_LOGIN` unset)
- [ ] `AUTH_SECRET` and `GATEWAY_WEBHOOK_SECRET` are unique strong random strings in Vercel env
- [ ] `.env`, `.pglite`, and `.uploads` are excluded from Git history
- [ ] Production database migrations (`0000_*`, `0001_*`) applied over direct SSL URL with automated backups enabled
- [ ] Persistent object storage (`BLOB_READ_WRITE_TOKEN` or `S3_*`) configured and verified on live Vercel deployment
