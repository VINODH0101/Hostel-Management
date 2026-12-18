# HostelOps — Multi-Property PG, Hostel & Campus Operations SaaS

**HostelOps** is a full-stack **Next.js 16 (App Router)** multi-tenant SaaS platform for Paying Guest (PG) residences, private hostels, co-living spaces, college hostels, and boarding schools. Built end-to-end from [hostel-management-prd.md](./hostel-management-prd.md), it unifies atomic bed allocation, rupee-accurate billing, deposit-segregated accounting, dispute-safe move-out settlement, campus safety, and WhatsApp Business messaging.

---

## Documentation Suite

| Document | Audience | Summary |
| --- | --- | --- |
| [Product & Operations Guide](./docs/PRODUCT-GUIDE.md) | Operators, Admins, Onboarding | SaaS plans, 5 property modes, 15 RBAC roles, and end-to-end operational workflows |
| [WhatsApp Messaging Guide](./docs/WHATSAPP-MESSAGING.md) | Operators, Integrations | Meta Cloud API auto-send vs. 1-click `wa.me` desk for broadcasts & individual residents |
| [REST API Reference](./docs/API-REFERENCE.md) | Developers, Integrators | Complete index of all **67** Route Handlers, permissions, pagination & error contracts |
| [Security & Compliance](./docs/SECURITY-AND-COMPLIANCE.md) | Security, Auditors | Multi-tenancy, auth hardening, CSP/HSTS headers, dual-control approvals & clinical isolation |
| [Architecture & Phase Contract](./docs/ARCHITECTURE.md) | Engineers | Runtime stack, directory layout, 49-table Drizzle schema & adapter design |
| [Production Deployment Guide](./docs/DEPLOYMENT.md) | DevOps, Founders | Step-by-step Vercel + Neon/Supabase, Blob/S3 storage, Razorpay & Meta WhatsApp setup |
| [Android & PWA Packaging Guide](./docs/ANDROID-PWA-GUIDE.md) | Mobile, Founders | Installable Android PWA + signed APK / Play Store TWA (`Bubblewrap`) & Digital Asset Links |
| [Phase Checklist](./docs/PHASE-CHECKLIST.md) | Engineering, QA | Phase-by-phase build & verification status (`0`–`9`) |
| [Bugfix & Feature Audit](./docs/BUGFIX-AND-FEATURES-CHECKLIST.md) | QA, Reviewers | Detailed audit of production-readiness fixes, UPI adapter & SaaS UI upgrades |
| [AI Process & Review Log](./docs/AI-DEVELOPMENT-PROCESS.md) | Clients, Auditors | How AI was used, governing rules/PRD files, phase breakdown & self-caught fixes |

---

## Platform Capabilities & Scale

- **Multi-Tenant & Role-Aware (`15 Roles`, `5 Property Modes`):** Organization -> Property -> Building -> Floor hierarchy with instant session revocation (`tokenVersion`), property-scoped roles, clinical safeguarding isolation (`sensitive_access_audit_logs`), and 5 modes (`PG`, `PRIVATE_HOSTEL`, `CO_LIVING`, `COLLEGE_HOSTEL`, `SCHOOL_BOARDING`).
- **Rupee-Accurate Billing & Financial Controls (`49 PostgreSQL Tables`):** Integer-paise arithmetic, `Asia/Kolkata` timezone-safe proration, transfer double-billing guards, property late fees, atomic `INV-YYYYMM-NNNN` / `RCPT-YYYYMM-NNNN` sequences, deposit liability separation, payment reversals, and single-use target- & exact-amount-bound maker-checker approvals.
- **Multi-Provider UPI & Payment Gateway (`src/lib/payments/gateway.ts`):** `auto`, `razorpay` (live/test Orders API + `X-Razorpay-Signature` webhooks), `upi_direct` (NPCI `upi://pay` QR codes with UTR proof reconciliation), and `sandbox` simulator.
- **WhatsApp Cloud API + Bulk Queue + Email (`src/lib/notifications`):** Supports **bulk monthly/overdue rent reminders** (with Meta Utility template support, invoice multi-select, auto-skip for `PAID` invoices, and scheduled `/api/cron/rent-reminders`), **organization-wide notice broadcasts** (including email portal links & phone-only residents), **signed 30-day PDF view (`?view=1`) & download links** on invoices/receipts, **event-driven receipt/ticket/emergency/leave-pass emails**, **targeted 1-to-1 resident messaging / onboarding invites** (Mobile + Email), real-time webhook status & `STOP` opt-out handling, and a 1-click `WhatsAppBulkDesk` queue (`https://wa.me/...` + `IN_APP` fallback).
- **Private Cloud Object Storage (`src/lib/storage`):** Magic-byte + 5 MB validated uploads (`PNG`, `JPEG`, `WebP`, `PDF`) routed to Vercel Blob REST, AWS S3 / Cloudflare R2 SigV4, PostgreSQL `stored_file_blobs`, or local disk.
- **Hardened Exports & Verification:** Formula-injection-safe CSV/XLSX (`papaparse`, `exceljs`), PDF invoices/receipts/reports (`pdf-lib`), QR gate passes (`qrcode`), **8** Vitest suites (**44** tests), **9** Playwright E2E journeys, and GitHub Actions CI ([ci.yml](./.github/workflows/ci.yml)).
- **Separated Auth, Password Setup & Perimeter Security:** Unified Sign In / Sign Up portal (`/login`, `/register`), standalone Live Demo hub (`/demo`, hidden/disabled in production unless `ENABLE_DEMO_LOGIN="true"`), email verification (`/verify-email`), single-use 2h password setup/reset (`/reset-password`), staff invite activation (`/invite/[token]`), resumable resident KYC onboarding + password setup (`/onboarding/[token]`), DB-backed rate limits (`429`), 5-attempt lockout, and `next.config.ts` CSP/HSTS headers.
- **Full-App SQL Pagination & Action-Scoped Feedback:** Uniform `?page=&limit=` server pagination (`<PaginationControls />`) across directory, billing, ledger, ticket, checkout, approval, housekeeping, operations, and platform views, paired with inline/modal `<ActionFeedback />`, `<ReasonDialog />`, and bottom-right `toast` notifications (`readJsonSafe`).
- **Installable Android PWA, Direct Website APK Download (`/app`) & Play Store TWA Ready:** Next.js `manifest.ts` (`/manifest.webmanifest`), PNG launcher icons (`public/icons/*`), security-first offline-only Service Worker (`/sw.js`, never caching `/api/*` or authenticated HTML), dedicated `/app` mobile install & APK download page backed by `GET /api/downloads/android` (`ANDROID_APK_URL` or `public/downloads/hostelops-android.apk`), automated GitHub Actions Bubblewrap APK builder (`.github/workflows/android-apk.yml`), and configurable `/.well-known/assetlinks.json` ([ANDROID-PWA-GUIDE.md](./docs/ANDROID-PWA-GUIDE.md)).

---

## SaaS Subscription Tiers

Configured in `src/lib/services/organization.ts` (`PLAN_CATALOG`) with server-side bed/property quota checks and nonpayment export preservation (`export:read`):

| Tier | Monthly Price | Bed Limit | Property Limit |
| --- | --- | --- | --- |
| **Free** | `₹0` | 10 beds | 1 property |
| **Starter** | `₹399/mo` | 50 beds | 1 property |
| **Professional** *(Popular)* | `₹999/mo` | 200 beds | 3 properties |
| **Business** | `₹2,499/mo` | 750 beds | 10 properties |
| **Institutional / Enterprise** | Custom | 100,000 beds | 500 properties |

---

## Tech Stack

- **Framework:** Next.js 16.5.1 (App Router, React 19, TypeScript strict, **67** API Route Handlers, **22** pages)
- **Styling & UI:** Tailwind CSS v4 + Radix UI primitives (`WCAG 2.2 AA` contrast/focus, `320px–4K` responsive, light/dark theme)
- **Database & ORM:** PostgreSQL via Drizzle ORM (`node-postgres` in production; `@electric-sql/pglite` embedded PostgreSQL for zero-setup dev/tests)
- **Messaging & Auth Email:** Meta WhatsApp Cloud API + `IN_APP`/`wa.me` fallback; Resend transactional emails (`src/lib/notifications/email.ts` — verification, staff invites, resident onboarding, password setup/reset, notice broadcasts, rent/invoice & receipt PDF links, ticket/emergency alerts & leave-pass updates, with dev console fallback)

---

## Application Routes & Workspace Modules (`21` Pages)

| Area | Routes |
| --- | --- |
| **Public & Onboarding** | `/` (Landing), `/login` & `/register` (`AuthPortal`), `/demo` (Quick Demo Hub, gated in prod), `/verify-email`, `/reset-password`, `/invite/[token]`, `/onboarding/[token]` |
| **Management & Finance** | `/overview` (KPI Command Center), `/properties` (Policies & Modules), `/rooms` (Beds & Transfers), `/residents` (Directory, KYC & CSV Migration), `/finance` (Billing, Payments, Reversals & Approvals), `/checkout` (Notice, Deductions & Refunds) |
| **Operations, Governance & Portals** | `/maintenance` (Tickets & SLA), `/communications` (Announcements & WhatsApp Desk), `/operations` (Attendance, Leave/QR, Visitors, Mess, Utilities, Clinical), `/staff` (Invites, Scoped Roles & Audit), `/portal` (Resident Self-Service & UPI QR), `/guardian` (Parent Portal), `/platform` (Plans, Quotas & Support Grants) |

---

## Quick Local Setup

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

In development (`NODE_ENV !== "production"`), open `http://localhost:3000/login` to sign in or register, or open `http://localhost:3000/demo` to use **Quick Demo Sign-In** across 15 pre-seeded demo accounts (demo password: `Demo@1234`, including second maker-checker approver `director@demo.hostelops.in`). In production builds (`next start` / Vercel), `/demo` and demo quick-login links stay disabled unless `ENABLE_DEMO_LOGIN="true"`.

### Optional Local PostgreSQL via Docker
```bash
docker compose up -d
# Set DATABASE_URL="postgresql://hostel:hostel_dev_password@localhost:5432/hostel_ops" in .env
npm run db:migrate
npm run db:seed
```

---

## Environment Variables

Copy [`.env.example`](./.env.example) to `.env`. Validated at startup by `src/lib/env.ts`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `pglite://./.pglite` | Embedded PGlite (local) or pooled `postgresql://` connection (prod) |
| `AUTH_SECRET` | dev fallback | JWT & rate-limit HMAC secret (production rejects `dev-` prefixes) |
| `GATEWAY_WEBHOOK_SECRET` | dev fallback | HMAC verification secret for sandbox/internal gateway callbacks |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL (`https://...` in production) |
| `PAYMENT_GATEWAY_PROVIDER` | `auto` | `auto` (`razorpay` -> `upi_direct` -> `sandbox`), `sandbox`, `razorpay`, or `upi_direct` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | unset | Enables live Razorpay Orders API & `X-Razorpay-Signature` webhooks |
| `MERCHANT_UPI_VPA` / `MERCHANT_UPI_NAME` | unset | Enables direct NPCI `upi://pay` QR codes (`upi_direct`) |
| `UPLOAD_STORAGE` | `auto` | `auto` / `vercel-blob` / `s3` / `database` / `local` |
| `UPLOAD_DIR` | `./.uploads` | Local development upload folder |
| `BLOB_READ_WRITE_TOKEN` | unset | Enables Vercel Blob private object storage |
| `S3_BUCKET` / `S3_REGION` / `S3_ENDPOINT` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | unset | Enables AWS S3 or Cloudflare R2 SigV4 object storage |
| `WHATSAPP_CLOUD_API_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` | unset | Enables Meta WhatsApp Cloud API (`IN_APP` + `wa.me` fallback when unset) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` / `WHATSAPP_API_VERSION` / `WHATSAPP_DEFAULT_COUNTRY_CODE` | unset / `v21.0` / `91` | Meta webhook handshake token, `X-Hub-Signature-256` secret, Graph API version & default dial code |
| `WHATSAPP_RENT_TEMPLATE_NAME` / `WHATSAPP_NOTICE_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANGUAGE` | unset / `en` | Optional Meta-approved `UTILITY` template names for cold outbound rent reminders & notices |
| `CRON_SECRET` | unset | Optional Bearer / `x-cron-secret` auth for scheduled `/api/cron/rent-reminders` |
| `RESEND_API_KEY` / `EMAIL_FROM` | unset | Sends verification, invite, onboarding, password reset, notice, signed invoice/receipt PDF & activity emails |
| `ENABLE_DEMO_LOGIN` | unset (`false` in prod) | Keep unset in production; set `"true"` only for evaluation demos |
| `ANDROID_PACKAGE_NAME` / `ANDROID_SHA256_FINGERPRINTS` | unset | Configures `/.well-known/assetlinks.json` for Play Store TWA / Bubblewrap Android apps |
| `ANDROID_APK_URL` | unset | Hosted `https://` or `/downloads/*` URL for `GET /api/downloads/android` and `/app` direct APK download |

---

## Verification Commands

Matches [ci.yml](./.github/workflows/ci.yml) (`8` Vitest suites / `44` unit & integration tests against migrated in-memory PGlite DBs + `9` Playwright Chromium E2E journeys against `npm run build` / `next start`):

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```
