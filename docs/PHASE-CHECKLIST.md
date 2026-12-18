# Phased Build & Edge-Case Verification Checklist

See [BUGFIX-AND-FEATURES-CHECKLIST.md](./BUGFIX-AND-FEATURES-CHECKLIST.md) for the complete item-by-item tracking of the 16 client production-readiness fixes, WhatsApp Cloud API with `IN_APP` fallback, and latency/loader optimizations.

## Phase 0 — Scaffolding & Core Tooling
- [x] Next.js 16 App Router + TypeScript strict + Tailwind v4 + Radix UI primitives
- [x] Dual PostgreSQL / PGlite database driver + Drizzle setup (`49 tables` across `drizzle/0000_*` and `drizzle/0001_*`)
- [x] Money (integer paise), INR formatter, timezone-safe (`Asia/Kolkata`) zoned calendar math utilities
- [x] Vitest (`pool: "threads"`) + Playwright configured + GitHub Actions CI ([ci.yml](../.github/workflows/ci.yml))
- [x] `/api/health` readiness endpoint

## Phase 1 — Multi-Tenant Auth, RBAC, Sessions & Security Hardening (FR-01, FR-14, FR-17)
- [x] Organization -> Property -> Building -> Floor hierarchy
- [x] Property mode (`PG`, `PRIVATE_HOSTEL`, `CO_LIVING`, `COLLEGE_HOSTEL`, `SCHOOL_BOARDING`) + enabled modules
- [x] 15-role RBAC policy engine with active role/property context switcher and `getDefaultHomeRoute()` role routing
- [x] Instant session revocation via `tokenVersion`
- [x] Staff invite & property scoping (invite tokens excluded from list views, returned once on creation)
- [x] Subscription plans, quotas, grace period, nonpayment export preservation
- [x] Audited time-limited Platform Support Access Grants
- [x] DB-backed auth rate limiting (`auth_rate_limits`), 5-attempt lockout, email verification (`/verify-email`), Next.js security headers/CSP, and production demo-UI gating

## Phase 2 — Rooms, Beds & Atomic Allocation (FR-02, FR-03, FR-06, FR-26 hook)
- [x] Room types, capacities, bed states (`VACANT`, `RESERVED`, `OCCUPIED`, `CLEANING`, `MAINTENANCE`, `ARCHIVED`)
- [x] Physical capacity vs Sellable capacity reconciliation (Overview ring, stacked bar, and legend consistently use `sellableCapacity`)
- [x] Concurrent bed reservation & stay overlap prevention (DB atomic lock)
- [x] Check-in flow (arrival confirmation, keys, agreement, billing start date)
- [x] Atomic bed transfer (old stay closed + new stay opened + old bed -> CLEANING + double-bill-free proration)

## Phase 3 — Resident Onboarding, Cloud Object Storage & Bulk CSV Migration (FR-04, FR-05)
- [x] Resumable resident onboarding invitation token (blocked once KYC `VERIFIED`; rotated on demand via `/api/residents/[id]/onboarding-link`; excluded from list GET)
- [x] Magic-byte KYC validation (`validateUploadContent`), multi-backend private object storage (`vercel-blob` REST, `s3` SigV4, PostgreSQL `stored_file_blobs` fallback, local disk), and protected file downloads (`nosniff`)
- [x] CSV migration template, column mapping, dry-run validation (0 DB writes)
- [x] Idempotent batch commit & sequential opening-balance invoices

## Phase 4 — Financial Engine & Safety Controls (FR-07, FR-08, FR-09, FR-11)
- [x] Recurring billing cycles (monthly/quarterly/annual/semester) with timezone-aware proration & property late-fee application
- [x] Unique non-overlapping invoice per `(stay, cycleKey)`, atomic sequential invoice/receipt numbers (`INV-YYYYMM-NNNN`, `RCPT-YYYYMM-NNNN`), immutable adjustment notes
- [x] Single-use, target-bound, exact-amount maker-checker approvals (`DISCOUNT`, `EXPENSE`, `REFUND`, `THRESHOLD_CHANGE`) & dual-control property threshold increases
- [x] Multi-provider UPI & Payment Gateway adapter (`auto` / `razorpay` / `upi_direct` / `sandbox`), live Razorpay Orders + `X-Razorpay-Signature` webhooks, NPCI `upi://pay` QR checkout modal, duplicate callback idempotency, & transaction sanity limits
- [x] Offline cash / UTR proof queue + `reversePayment()` reversal workflow (`/api/payments/[id]/reverse`)
- [x] Append-only ledger & Deposit Liability separation
- [x] Expenses + Cash/Accrual Finance Reports & CSV/Excel formula-injection-safe / PDF exports

## Phase 5 — Notice, Inspection, Checkout & Deposit Settlement (FR-10, FR-26, FR-27, FR-32)
- [x] Timestamped checkout notice & policy departure calculation
- [x] Move-in/Move-out room inspection checklist & baseline comparison
- [x] Itemized deductions within deposit limits; `PROPOSED` deductions excluded from refund until resident `ACKNOWLEDGE` or dispute resolution; no silent auto-approval
- [x] Maker-checker refund approval (`approver != requester`, single-use) & second demo co-approver (`director@demo.hostelops.in`)
- [x] Physical exit -> `CLEANING` task -> idempotent refund execution

## Phase 6 — Maintenance, Communications, WhatsApp & Command Center (FR-12, FR-13, FR-16)
- [x] Complaint intake (scoped strictly to resident's active property; residents can close/reopen only after `RESOLVED`), emergency routing, SLA & tenant-isolated ticket events
- [x] Scoped announcements + deduplicated reminder outbox + Meta WhatsApp Cloud API delivery (broadcasts, billing alerts, payment receipts, direct 1:1 messages, onboarding invites, ticket/leave updates) with automatic `IN_APP` fallback (`FALLBACK_IN_APP` + `wa.me` link) and `/api/webhooks/whatsapp` listener
- [x] RBAC-guarded Command Center KPIs (`overview:read`), search permissions, paginated list APIs & client `PaginationControls`, action-scoped `<Dialog>`/`<ActionFeedback>` error/info messaging, parallelized queries, and route/action loaders

## Phase 7 — Resident Portal & Institutional / Phase 2 Modules (FR-15, FR-18..24, FR-29)
- [x] Resident mobile-first portal (including deduction `Acknowledge` action) + post-checkout retention view
- [x] Metered utilities & timezone-aligned split billing
- [x] Warden roll-call attendance (excluding approved leave; session-scoped marks)
- [x] Leave & single-use QR gate passes + overdue alerts
- [x] Security visitor gate desk + minimum identity rules
- [x] Verified revocable Parent/Guardian portal (no default adult access; blocked from `/overview`)
- [x] Mess opt-in/out & dietary allergy instructions
- [x] Isolated Medical/Safeguarding records + `SensitiveAccessAuditLog`

## Phase 8 — Local & CI Verification
- [x] Realistic multi-property demo seed (`npm run db:seed`) with verified emails and second approver
- [x] TypeScript (`tsc --noEmit`), ESLint (`eslint`), and `next build` passing with 0 errors/warnings
- [x] Vitest unit & integration suites passing (`8/8` test files, `45/45` tests)
- [x] Playwright Chromium E2E test suite (`9` browser journeys in `tests/e2e/smoke.spec.ts` against `next start -p 3005`, verifying production login form, hidden demo UI, security headers, overview capacity, Finance, Resident UPI checkout, Maintenance, Security tab routing, WhatsApp dual-phone invite, signed PDF view/download links, Notice emails, `/app` & `/api/downloads/android` APK endpoint, PWA manifest/SW/assetlinks, and Guardian views; automated in `.github/workflows/ci.yml`)

## Phase 9 — Live Deployment
- [x] Deployment configuration prepared (`vercel.json`, `docker-compose.yml`, `.github/workflows/ci.yml`, `docs/DEPLOYMENT.md`)
- [x] Applied latest migration (`0001_*`) and cleanly seeded Neon PostgreSQL
- [ ] Push latest email PDF/link fixes, configure production env (`RESEND_API_KEY`, `EMAIL_FROM`, `NEXT_PUBLIC_APP_URL`, optional `BLOB_READ_WRITE_TOKEN` or `S3_*` / `WHATSAPP_*`), redeploy to Vercel, and run post-deploy smoke checks
