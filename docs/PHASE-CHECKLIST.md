# Phased Build & Edge-Case Verification Checklist

## Phase 0 — Scaffolding & Core Tooling
- [x] Next.js App Router + TypeScript strict + Tailwind + Radix UI primitives
- [x] Dual PostgreSQL / PGlite database driver + Drizzle setup (`47 tables`)
- [x] Money (integer paise), INR formatter, timezone-safe date utilities (`6/6` unit tests passing)
- [x] Vitest + Playwright configured
- [x] `/api/health` readiness endpoint

## Phase 1 — Multi-Tenant Auth, RBAC, Sessions & Subscriptions (FR-01, FR-14, FR-17)
- [x] Organization -> Property -> Building -> Floor hierarchy
- [x] Property mode (`PG`, `PRIVATE_HOSTEL`, `CO_LIVING`, `COLLEGE_HOSTEL`, `SCHOOL_BOARDING`) + enabled modules
- [x] 15-role RBAC policy engine with active role/property context switcher
- [x] Instant session revocation via `tokenVersion`
- [x] Staff invite & property scoping (no shared logins)
- [x] Subscription plans, quotas, grace period, nonpayment export preservation
- [x] Audited time-limited Platform Support Access Grants

## Phase 2 — Rooms, Beds & Atomic Allocation (FR-02, FR-03, FR-06, FR-26 hook)
- [x] Room types, capacities, bed states (`VACANT`, `RESERVED`, `OCCUPIED`, `CLEANING`, `MAINTENANCE`, `ARCHIVED`)
- [x] Physical capacity vs Sellable capacity reconciliation
- [x] Concurrent bed reservation & stay overlap prevention (DB atomic lock)
- [x] Check-in flow (arrival confirmation, keys, agreement, billing start date)
- [x] Atomic bed transfer (old stay closed + new stay opened + old bed -> CLEANING)

## Phase 3 — Resident Onboarding & Bulk CSV Migration (FR-04, FR-05)
- [x] Resumable resident onboarding invitation token (no duplicate profiles on retry)
- [x] Minimized KYC upload + protected private file endpoint
- [x] CSV migration template, column mapping, dry-run validation (0 DB writes)
- [x] Idempotent batch commit & opening balance provenance

## Phase 4 — Financial Engine (FR-07, FR-08, FR-09, FR-11)
- [x] Recurring billing cycles (monthly/quarterly/annual/semester) with exact proration
- [x] Unique invoice per `(stay, cycleKey)` + immutable adjustment notes
- [x] Online payment sandbox gateway (HMAC signed webhook simulator, duplicate callback idempotency)
- [x] Offline cash / UTR proof queue (accountant verification required)
- [x] Append-only ledger & Deposit Liability separation
- [x] Expenses + Cash/Accrual Finance Reports & CSV/Excel/PDF exports

## Phase 5 — Notice, Inspection, Checkout & Deposit Settlement (FR-10, FR-26, FR-27, FR-32)
- [x] Timestamped checkout notice & policy departure calculation
- [x] Move-in/Move-out room inspection checklist & baseline comparison
- [x] Itemized deductions + dispute workflow blocking silent closure
- [x] Maker-checker refund approval (`approver != requester`)
- [x] Physical exit -> `CLEANING` task -> idempotent refund execution

## Phase 6 — Maintenance, Communications & Command Center (FR-12, FR-13, FR-16)
- [x] Complaint intake, emergency immediate routing, SLA & reopenable history
- [x] Scoped announcements + deduplicated reminder outbox + consent checks
- [x] Command Center KPIs reconciling 1:1 with drill-down lists and exports + global search

## Phase 7 — Resident Portal & Institutional / Phase 2 Modules (FR-15, FR-18..24, FR-29)
- [x] Resident mobile-first portal + post-checkout retention view
- [x] Metered utilities & vacancy/partial-stay split billing
- [x] Warden roll-call attendance (excluding approved leave)
- [x] Leave & single-use QR gate passes + overdue alerts
- [x] Security visitor gate desk + minimum identity rules
- [x] Verified revocable Parent/Guardian portal (no default adult access)
- [x] Mess opt-in/out & dietary allergy instructions
- [x] Isolated Medical/Safeguarding records + `SensitiveAccessAuditLog`

## Phase 8 — Verification & Seed Data
- [x] Realistic multi-property demo seed (`npm run db:seed`)
- [x] TypeScript (`tsc --noEmit`), ESLint (`eslint`), `next build`, and Vitest (`20/20` tests) passing
- [x] Live HTTP/Browser E2E verification (`4/4` Playwright Chrome tests passing against `next start`)

## Phase 9 — Live Deployment
- [x] Deployment configuration prepared (`vercel.json`, `docker-compose.yml`, `docs/DEPLOYMENT.md`)
- [ ] Cloud PostgreSQL (Neon/Supabase) + Vercel deployment + live smoke verification (requires Vercel & cloud Postgres account connection)
