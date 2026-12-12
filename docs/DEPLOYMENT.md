<!-- # Deploying HostelOps to Vercel — Start to End

This guide takes you from a local checkout to a working production deployment at a public Vercel URL.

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
luffwillbethekingofthepiratesandshankstoo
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
| `NEXT_PUBLIC_APP_URL` | Yes | Your final site URL, e.g. `https://hostelops.vercel.app` or your custom domain. |
| `UPLOAD_DIR` | No | Only relevant if you attach a persistent writable disk. See the storage note below. |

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

2. **Login page** — open `https://YOUR-DOMAIN/login`.
3. Click **Quick Demo Sign-In** (only if you seeded demo data) and open the Owner workspace.
4. Check these pages load without errors:
   - `/overview`
   - `/properties`
   - `/rooms`
   - `/residents`
   - `/finance`
   - `/checkout`
   - `/maintenance`
   - `/operations`
   - `/staff`
   - `/platform`
5. Test a resident account from the demo launcher and confirm `/portal` loads.
6. Test a guardian account and confirm `/guardian` loads.
7. Create a room, invite a resident, and confirm the action succeeds.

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

### Document uploads need persistent storage

The app currently writes resident documents to the local filesystem under `UPLOAD_DIR` (default `./.uploads`). On Vercel, function filesystems are read-only except `/tmp`, and `/tmp` is temporary. Uploaded documents will disappear after a cold start or redeploy.

For a demo deployment you can set:

```text
UPLOAD_DIR=/tmp/hostelops-uploads
```

This keeps uploads working within a single function instance but **does not persist them**. For production, connect an object-storage adapter (Vercel Blob, Amazon S3, Cloudflare R2, or Supabase Storage) before enabling resident document uploads. The rest of the application works without persistent uploads.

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
| Document upload returns an error | Local filesystem is read-only or missing | Set `UPLOAD_DIR=/tmp/...` for a demo, or connect persistent storage for production. |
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

- [ ] `AUTH_SECRET` is at least 32 random characters and unique per environment.
- [ ] `GATEWAY_WEBHOOK_SECRET` is unique and not the example value.
- [ ] `.env` is not in Git history.
- [ ] Database SSL is required.
- [ ] Demo accounts are removed or disabled before real customer use.
- [ ] Only trusted staff have access to the Vercel project and database dashboard.
- [ ] Database backups and point-in-time recovery are enabled. -->
