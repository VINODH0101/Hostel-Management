# Architecture & Phase Contract — HostelOps SaaS Platform

## 1. Overview
**HostelOps** is built end-to-end on **Next.js 16 (App Router)** for both frontend UI (**22** pages) and backend Route Handlers (**67** `/api/*` endpoints plus `/.well-known/assetlinks.json`), backed by **PostgreSQL** via **Drizzle ORM** (supporting hosted PostgreSQL via `node-postgres` in production and zero-setup local WASM PostgreSQL via `@electric-sql/pglite` for local development and isolated tests).

Related documentation:
- [Product & Operations Guide](./PRODUCT-GUIDE.md)
- [WhatsApp Messaging Guide](./WHATSAPP-MESSAGING.md)
- [REST API Reference](./API-REFERENCE.md)
- [Security, Privacy & Financial Controls](./SECURITY-AND-COMPLIANCE.md)
- [Android & PWA Packaging Guide](./ANDROID-PWA-GUIDE.md)
- [BUGFIX-AND-FEATURES-CHECKLIST.md](./BUGFIX-AND-FEATURES-CHECKLIST.md)
- [AI-Assisted Development Process](./AI-DEVELOPMENT-PROCESS.md)
- [hostel-management-prd.md](../hostel-management-prd.md)

### Runtime stack
- **Framework:** Next.js 16.5.1 App Router (React 19, TypeScript strict), **67** Route Handlers under `src/app/api`.
- **UI:** Tailwind CSS v4 + Radix UI primitives (shadcn-style local components), Lucide icons.
- **Data:** PostgreSQL + Drizzle ORM (**49** tables across `src/db/schema`); `@electric-sql/pglite` embedded fallback for local/test.
- **Storage:** Native storage adapter (`src/lib/storage`) supporting Vercel Blob REST, AWS S3 / Cloudflare R2 SigV4, PostgreSQL `stored_file_blobs` serverless fallback, and local filesystem.
- **Payments & UPI:** Configurable adapter (`src/lib/payments/gateway.ts`) supporting `razorpay` (live/test Orders API + `X-Razorpay-Signature` webhooks), `upi_direct` (NPCI `upi://pay` QR intents with `MERCHANT_UPI_VPA`), and `sandbox` (HMAC webhook simulator).
- **Notifications:** Meta WhatsApp Cloud API dispatcher (`src/lib/notifications/whatsapp.ts` & `whatsapp-links.ts`) with automatic `IN_APP` (`FALLBACK_IN_APP` + `wa.me`) fallback, plus Resend transactional emails (`src/lib/notifications/email.ts` — verification, staff invites, resident onboarding, password setup/reset, notice broadcasts, signed PDF invoice/receipt view & download links, and ticket/emergency/leave-pass updates).
- **Validation:** Zod schemas (inline in route handlers; environment validated in `src/lib/env.ts`; upload magic bytes validated in `src/lib/storage/validation.ts`).
- **Documents & exports:** `pdf-lib` (invoices, receipts, reports), `exceljs` (`.xlsx`), `papaparse` (RFC-4180 CSV with formula-injection escaping), `qrcode` (QR gate passes & reception onboarding QR).
- **Testing & CI:** Vitest (`pool: "threads"`, **8** suites / **44** tests), Playwright (**9** Chromium E2E journeys against `next start`), and GitHub Actions (`.github/workflows/ci.yml`).

## 2. Directory Structure
```text
src/
  app/
    layout.tsx               # Root layout: fonts, Viewport, toast provider, PwaBootstrap, theme bootstrap
    manifest.ts              # PWA Web App Manifest (/manifest.webmanifest) with standalone mode & shortcuts
    globals.css              # Tailwind v4 import, light/dark tokens, shared keyframes
    page.tsx                 # Public landing page (production-aware CTA labels)
    .well-known/             # Android Play Store Digital Asset Links (assetlinks.json) route handler
    app/                     # Dedicated /app Android APK download & PWA install guide page
    login/                   # Unified Sign In / Sign Up portal (AuthPortal, default Sign In tab)
    register/                # Unified Sign In / Sign Up portal (AuthPortal, default Sign Up tab)
    demo/                    # Dedicated Live Interactive Demo Hub (15 role accounts; gated in prod)
    verify-email/            # Email activation confirmation & verification resend flow
    reset-password/          # Single-use portal password setup & reset link flow (staff, owners, residents, guardians)
    invite/[token]/          # Staff invitation acceptance & password setup (public link)
    onboarding/[token]/      # Resumable resident KYC onboarding + portal password setup (public link)
    (dashboard)/             # Authenticated workspace shell (force-dynamic)
      layout.tsx             # requireShellContext() -> AppShell (redirects unauthenticated to /login)
      loading.tsx            # Route-level loading skeleton for snappy transitions
      overview/              # Command center (FR-16, sellable-capacity consistent ring/bar/legend)
      properties/            # Multi-property, policies (late fee/notice/dual-control threshold), modules
      rooms/                 # Interactive bed occupancy board & transfers (FR-02, FR-03)
      residents/             # Directory, on-demand invite/direct WhatsApp dialog, docs, bulk CSV migration
      finance/               # Billing cycles, invoices, payments, reversals, ledger, approvals, exports
      checkout/              # Notice, inspection, resident-ack deductions, disputes, maker-checker refunds
      maintenance/           # Complaints, emergency triage, SLA tracking (FR-12)
      communications/        # Announcements, WhatsApp linking/status & overdue dues reminders
      operations/            # Mode-gated attendance, leave/QR passes, gate visitors, mess, utilities, clinical
      staff/                 # Staff invites (status view), scoped roles, revocation, audit logs
      portal/                # Resident portal (dues, UPI QR checkout, deduction ack/dispute, complaints, leave/QR, docs)
      guardian/              # Verified parent/guardian portal (FR-22)
      platform/              # Platform Super Admin plans, quotas & audited support grants (FR-17)
    api/                     # 67 scoped & paginated REST endpoints (see docs/API-REFERENCE.md)
  components/
    auth/                    # AuthPortal, SignInForm, SignUpForm, QuickDemoLauncher, demo-accounts catalog
    layout/                  # AppShell (grouped nav, top progress bar, role switcher AuthLoader, search)
    pwa/                     # PwaBootstrap & AndroidDownloadCard (SW registration, install prompt & APK download)
    ui/                      # Accessible primitives + ActionFeedback, AuthLoader, PaginationControls, PasswordInput, ReasonDialog, Skeleton, OccupancyRing
    landing/                 # hero-preview interactive demo widget
    resident-invite-share-dialog.tsx # Private WhatsApp multi-target invite, direct message & Desk QR dialog
    whatsapp-bulk-desk.tsx   # Guided bulk WhatsApp broadcast & rent reminder queue ("Send Next 1 of N")
    status-badge.tsx         # Icon + label bed/status badges
    gate-pass-qr.tsx         # QR rendering for single-use gate passes
    upi-checkout-dialog.tsx  # Resident UPI QR & gateway checkout modal
  db/
    schema/                  # enums.ts, tenancy.ts, accommodation.ts, finance.ts, operations.ts, index.ts
    index.ts                 # Dual-driver connection, singleton Proxy, in-memory PGlite helper
    migrate.ts               # Programmatic migration runner
    seed.ts                  # Deterministic multi-property demo seed (verified users + 2nd approver)
  lib/
    auth/                    # session.ts, password-reset.ts, document-token.ts, server-helpers.ts (parallel queries), rate-limit.ts
    rbac/                    # 15-role permission matrix, getDefaultHomeRoute, scope & clinical guards
    storage/                 # index.ts (Vercel Blob/S3/DB/local) & validation.ts (magic bytes + 5MB limit)
    payments/                # gateway.ts (auto/razorpay/upi_direct/sandbox NPCI UPI & HMAC verification)
    pwa/                     # apk.ts (ANDROID_APK_URL / local .apk resolver), assetlinks.ts, install-prompt.ts
    notifications/           # whatsapp.ts (Cloud API + IN_APP fallback), whatsapp-links.ts, email.ts
    money/                   # Integer paise math, INR formatting, proration & rounding
    date/                    # Timezone-aware (`Asia/Kolkata`) date/cycle boundary & inclusive day math
    audit/                   # Immutable audit log & sensitive medical/safeguarding writers
    services/                # beds, finance, checkout, operations, institutional, residents, organization, migration, exports, sequences
    http.ts                  # Safe client JSON & validation error extractors (readJsonSafe, formatApiErrorMessage)
    pagination.ts            # Unified `parsePagination` & `buildPaginationMeta` helpers
    env.ts                   # Zod-validated environment configuration
    errors.ts                # Typed AppError hierarchy + Retry-After on 429
    utils.ts                 # cn(), status-label formatting, key redaction
tests/
  *.test.ts                  # 8 suites (45 tests): money/date, RBAC/tenancy, beds, finance, workflows, billing-storage, security-whatsapp, upi-gateway
  e2e/smoke.spec.ts          # Playwright browser journeys (9 tests) against next start
  helpers/test-db.ts         # In-memory PGlite + migrations + AuthContext factory
public/                      # PWA service worker (sw.js), offline fallback (offline.html) & PNG launcher icons
drizzle/                     # Generated SQL migrations (0000_... + 0001_vengeful_lady_vermin.sql)
.github/workflows/ci.yml     # CI pipeline: typecheck, lint, vitest, next build, migrate, seed, playwright
```

Root configuration: `next.config.ts` (security headers/CSP, PGlite/bcrypt externalized, Tailwind Turbopack loader), `drizzle.config.ts`, `vitest.config.ts` (`pool: "threads"`), `playwright.config.ts`, `eslint.config.mjs`, `docker-compose.yml`, `vercel.json`.

## 3. Rendering, Performance & Security Headers
- **Parallelized server shell (`requireShellContext()`):** fetches organization, subscription, and active properties concurrently via `Promise.all`; `resolveAuthFromToken()` fetches active session, user, and role assignments concurrently.
- **Fast role-aware routing:** `POST /api/auth/login` returns `activeRole` directly (saving an extra `/api/auth/me` round-trip), and `getDefaultHomeRoute(role)` routes every user directly to an authorized workspace screen.
- **Non-blocking feedback & loaders:** `(dashboard)/loading.tsx` provides route-level skeletons; `AppShell` displays a top navigation progress bar, clicked link spinners, and `AuthLoader` overlays on role switches/sign-out; dashboard pages parallelize initial multi-endpoint fetches and expose per-action button loading states.
- **HTTP security headers (`next.config.ts`):** `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Strict-Transport-Security`, and `Content-Security-Policy` (enforcing `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, plus conditional `upgrade-insecure-requests` on HTTPS production deployments).

## 4. Authentication, Rate Limiting & Authorization
- **Credentials & lockout:** `bcryptjs` (cost 10) password hashes. Five consecutive failed login attempts lock the account for 15 minutes (`users.failedLoginAttempts`, `users.lockedUntil`).
- **DB-backed rate limiting (`auth_rate_limits`):** sliding-window per-IP and per-email buckets guard `/api/auth/login`, `/api/auth/register`, `/api/auth/verify-email`, and `/api/auth/resend-verification`, returning `429` with `Retry-After` headers.
- **Email verification:** self-serve owner registration stores SHA-256 verification token hashes (`users.emailVerificationTokenHash`, 24h expiry) and blocks sign-in with `403 EMAIL_NOT_VERIFIED` until confirmed via `/verify-email`.
- **Production demo isolation:** `/demo` renders `<QuickDemoLauncher />` only when `NODE_ENV !== "production"` or `ENABLE_DEMO_LOGIN="true"`; `/login`, `/register`, `/demo`, and `/` never expose shared demo credentials or launchers in strict production.
- **Session cookie & revocation:** `hostelops_session` (`jose` HS256 JWT validated against `userSessions` and `users.tokenVersion`). `revokeAllUserSessions()` increments `tokenVersion` and revokes active rows immediately.
- **RBAC:** 15-role permission map (`overview:read`, `payment:reverse`, clinical isolation denying `HOSTEL_OWNER` Safeguarding/Medical access with `sensitiveAccessAuditLogs`, and dual-control maker-checker workflows across `DISCOUNT`, `EXPENSE`, `REFUND`, and `THRESHOLD_CHANGE` with single-use `consumedAt` locks).

## 5. Data Model
Drizzle schema spans **49 tables** across four modules:
- **tenancy (13):** `organizations` (includes `invoiceSeq`, `receiptSeq`, `whatsappEnabled`, `whatsappPhoneNumberId`, `whatsappBusinessNumber`), `organizationSubscriptions`, `properties`, `buildings`, `floors`, `users` (includes `emailVerifiedAt`, token hashes, lockout counters), `userSessions`, `roleAssignments`, `staffInvitations`, `supportAccessGrants`, `auditLogs`, `sensitiveAccessAuditLogs`, `authRateLimits`.
- **accommodation (9):** `roomTypes`, `rooms`, `beds`, `residents` (includes `whatsappOptIn`), `residentDocuments`, `storedFileBlobs`, `reservationHolds`, `stays`, `migrationBatches`.
- **finance (13):** `invoices`, `invoiceLineItems`, `ledgerEntries`, `payments` (includes `reversedByUserId`, `reversedAt`, `reversalReason`), `paymentAllocations`, `gatewaySettlements`, `expenses`, `approvalRequests` (includes `consumedAt`, `consumedByUserId`), `checkoutNotices`, `roomInspections`, `depositDeductions` (includes `residentAcknowledgedAt`, `residentAcknowledgedByUserId`), `refundTransactions`, `housekeepingTasks`.
- **operations (14):** `maintenanceTickets`, `ticketEvents`, `announcements`, `notificationOutbox` (includes `externalMessageId`, `deliveryMetadata`), `utilityMeterReadings`, `guardianLinks`, `leavePasses`, `attendanceSessions`, `attendanceMarks`, `visitorLogs`, `messSubscriptions`, `messOptLogs`, `healthSafeguardingCases`, `supportCases`.

## 6. Storage, Notifications & Domain Services
- **Storage (`src/lib/storage`):** magic-byte sniffing (`validateUploadContent`: PNG, JPEG, WebP, PDF, max 5 MB) + backend routing (`vercel-blob` -> `s3` -> `local` / `database` fallback in read-only runtimes).
- **Notifications (`src/lib/notifications`):** Meta WhatsApp Cloud API delivery (`sendWhatsAppWithFallback`, `dispatchResidentOnboardingWhatsApp`, `dispatchDirectResidentWhatsApp`, `notifyGeneratedInvoicesWhatsApp`, `notifyPaymentReceiptWhatsApp`, `notifyTicketUpdateWhatsApp`, `notifyLeavePassDecisionWhatsApp`) with automatic `IN_APP` fallback (`FALLBACK_IN_APP` + `wa.me` links), forwarded-host aware `resolveAppBaseUrl()`, and Resend transactional emails (`sendVerificationEmail`, `sendResidentOnboardingEmail`, `sendStaffInviteEmail`, `sendPasswordSetupEmail`, `sendRentDueEmail`, `sendPaymentReceiptEmail`, `sendNoticeNotificationEmail`, `sendActivityNotificationEmail`) carrying signed 30-day PDF view/download links (`src/lib/auth/document-token.ts`) and portal action links. See [WHATSAPP-MESSAGING.md](./WHATSAPP-MESSAGING.md).
- **UPI & Payment Gateway (`src/lib/payments/gateway.ts`):** Supports live Razorpay Orders API (`X-Razorpay-Signature` verification on `payment.captured`, `payment.failed`, `refund.processed`), direct NPCI `upi://pay?...` merchant QR checkout (`upi_direct`), and sandbox webhook simulation (`sandbox` only) feeding shared ledger settlement in `src/lib/services/finance.ts`.
- **Sequences (`src/lib/services/sequences.ts`):** transaction-locked organization-level `INV-YYYYMM-NNNN` & `RCPT-YYYYMM-NNNN` generators.
- **Exports (`src/lib/services/exports.ts`):** RFC-4180 CSV & Excel generation with `escapeCsvCell` formula-injection protection + PDF generation via `pdf-lib`.

## 7. API Surface
All **67** endpoints are documented in [API-REFERENCE.md](./API-REFERENCE.md). All operational list endpoints support `?page=&limit=` (`pagination` metadata) via `src/lib/pagination.ts`:
- **Auth, health & downloads:** `auth/login`, `auth/logout`, `auth/me`, `auth/register`, `auth/verify-email`, `auth/resend-verification`, `auth/forgot-password`, `auth/reset-password`, `downloads/android`, `health`.
- **Inventory & residents:** `properties`, `properties/[id]`, `rooms`, `beds/reserve`, `beds/[id]/status`, `holds/[id]/cancel`, `stays/checkin`, `stays/[id]/transfer`, `residents`, `residents/[id]/onboarding-link`, `residents/[id]/verify`, `residents/[id]/ledger`, `residents/[id]/documents`, `documents/[id]/review`, `files/[id]`.
- **Onboarding & migration:** `onboarding/[token]`, `migration/dry-run`, `migration/commit`, `migration/template`.
- **Finance:** `invoices`, `invoices/[id]/adjust`, `invoices/[id]/pdf`, `payments`, `payments/[id]/verify`, `payments/[id]/reverse`, `payments/[id]/receipt`, `payments/sandbox-confirm`, `expenses`, `approvals`, `reports/finance`.
- **Checkout & housekeeping:** `checkouts`, `checkouts/[id]/deductions`, `checkouts/[id]/settle`, `deductions/[id]`, `inspections`, `housekeeping`.
- **Operations & portals:** `tickets`, `tickets/[id]/transition`, `communications`, `utilities`, `attendance`, `leave-passes`, `leave-passes/[id]/decide`, `gate/verify`, `visitors`, `mess`, `health-safeguarding`, `portal`, `guardians`, `overview`.
- **Staff, platform, cron & webhooks:** `staff`, `staff/accept`, `staff/[assignmentId]/revoke`, `platform`, `cron/rent-reminders`, `webhooks/gateway`, `webhooks/whatsapp`.

## 8. Environment Variables
| Variable | Default / Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `pglite://./.pglite` | Pooled `postgresql://` required in production |
| `AUTH_SECRET` | dev fallback | Required non-`dev-` 32+ char secret in production |
| `GATEWAY_WEBHOOK_SECRET` | dev fallback | Internal/sandbox HMAC webhook verification secret |
| `PAYMENT_GATEWAY_PROVIDER` | `auto` | `auto` (`razorpay` -> `upi_direct` -> `sandbox`), `sandbox`, `razorpay`, or `upi_direct` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | optional | Enables live Razorpay Orders API & `X-Razorpay-Signature` webhooks |
| `MERCHANT_UPI_VPA`, `MERCHANT_UPI_NAME` | optional | Enables direct NPCI `upi://pay` QR intents (`upi_direct`) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public HTTPS URL in production |
| `UPLOAD_STORAGE` | `auto` | `auto`, `vercel-blob`, `s3`, `local`, or `database` |
| `UPLOAD_DIR` | `./.uploads` | Local upload directory for development |
| `BLOB_READ_WRITE_TOKEN` | optional | Enables Vercel Blob private object storage |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | optional | Enables S3 / Cloudflare R2 SigV4 object storage |
| `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | optional | Enables Meta WhatsApp Cloud API (automatic `IN_APP` + `wa.me` fallback when unset) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_RENT_TEMPLATE_NAME`, `WHATSAPP_NOTICE_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_API_VERSION`, `WHATSAPP_DEFAULT_COUNTRY_CODE` | optional / `en` / `v21.0` / `91` | Meta webhook handshake/HMAC, Utility templates, Graph API version & default dial code |
| `CRON_SECRET` | optional | Bearer / `x-cron-secret` auth for scheduled `/api/cron/rent-reminders` |
| `RESEND_API_KEY`, `EMAIL_FROM` | optional | Transactional emails (verification, staff invites, resident onboarding, password setup/reset, rent due alerts) |
| `ENABLE_DEMO_LOGIN` | unset (`false` in prod) | Explicitly enable demo quick-login UI in sandbox environments |
