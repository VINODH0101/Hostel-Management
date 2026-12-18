# AI-Assisted Development Process, Rules & Engineering Review Log

**Audience:** Client & Technical Reviewers  
**Project:** HostelOps — Multi-Property PG, Hostel & Campus Operations SaaS  
**Stack:** Next.js 16.5.1 (App Router) · TypeScript (strict) · PostgreSQL / Drizzle ORM · Tailwind CSS v4 · Vitest · Playwright  

This document explains how AI coding assistance was structured, constrained, and audited throughout the build of HostelOps — including the rule and specification files used, how delivery was split into phases, and what was reviewed, caught, and corrected through manual verification and automated tests.

> **Transparency note:** Conversational chat transcripts are not stored inside the git repository; every rule file, specification, phase artifact, fix, and test result cited below comes directly from files and verified checks in the repository.

---

## 1. How AI Was Used & Governing Rule / Prompt Files

AI was used as an **accelerated implementation and refactoring partner**, constrained by explicit repository rule files, a formal Product Requirements Document, strict TypeScript/Zod contracts, and automated test gates after every batch of changes.

### 1.1 Rule & Specification Files in the Repository

| File | Role During AI-Assisted Development | Key Constraints Enforced |
| --- | --- | --- |
| [`AGENTS.md`](../AGENTS.md) | Framework agent rules file (Next.js 16) | Required reading `node_modules/next/dist/docs/` instead of relying on outdated pre-Next-16 patterns (for example, awaiting asynchronous `params` and `searchParams` Promises in dynamic pages and Route Handlers, and following Next 16 App Router conventions). |
| [`hostel-management-prd.md`](../hostel-management-prd.md) | Master domain & requirements specification (`1,125` lines) | Defined business workflows (`FR-01`–`FR-41`), 15-role RBAC matrix, 5 property modes, competitor benchmarks (`RentOk`, `SpaceBasic`, `HostelBuddy`, `My PG Manager`, `TrackMyPG`, `Stayqa`, `StarRez`, `eRezLife`), non-functional targets (`320px` responsive, WCAG 2.2 AA, DPDP privacy boundaries), and commercial vs. institutional safeguards. |
| [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) | Live technical contract | Maintained the authoritative inventory of routes (**67** API endpoints plus `/.well-known/assetlinks.json`, **22** pages), **49** PostgreSQL tables (`src/db/schema/*`), adapters (`storage`, `payments`, `notifications`, `pwa`), and directory boundaries. |
| [`tsconfig.json`](../tsconfig.json) & [`eslint.config.mjs`](../eslint.config.mjs) | Compile-time & lint guardrails | Enforced strict TypeScript typing and Next.js + React Hooks ESLint rules (`react-hooks/rules-of-hooks`, `react-hooks/exhaustive-deps`) on every change. |

### 1.2 Prompting Strategy & Iterative Prompt Patterns

Rather than generating large parts of the application from single-shot vague requests, prompts were scoped to concrete deliverables and backed by acceptance checks:

1. **PRD-to-Schema & Service Prompts (Bottom-Up Domain Modeling)**
   - Prompts anchored table design and service logic to exact PRD clauses: separate ledger accounts (`RECEIVABLE` vs. `DEPOSIT_LIABILITY` vs. `OPERATING_REVENUE` so security deposits never inflate revenue), atomic PostgreSQL compare-and-set locks (`VACANT` -> `RESERVED` -> `OCCUPIED`), and append-only audit writers (`writeAuditLog`, `sensitiveAccessAuditLogs`).
   - All money math was constrained to integer **paise** (`src/lib/money/index.ts`), with Zod request schemas (`zod`) at every API boundary and typed errors (`AppError`, `ConflictError`, `ForbiddenError`, `NotFoundError` in `src/lib/errors.ts`).

2. **Competitor Benchmarking & Workflow Extension Prompts**
   - Feature expansion prompts referenced real market expectations (captured in Section 3 of `hostel-management-prd.md`): bulk monthly/overdue rent reminders via WhatsApp + email, bulk broadcast announcements reaching unregistered (`userId === null`) phone residents, dual-contact onboarding (Mobile + Email together), self-service portal password setup (`/onboarding/[token]`, `/invite/[token]`, `/reset-password`), and multi-provider UPI checkout (`razorpay`, `upi_direct` NPCI QR, and `sandbox`).

3. **Adversarial Audit & Remediation Prompts**
   - Explicit negative-case prompts asked the AI to verify and close a **16-point production-readiness audit** spanning billing math edge cases, authorization bypasses, token leakage, rate limiting, serverless object storage, export escaping, and CI automation (tracked item-by-item in [`docs/BUGFIX-AND-FEATURES-CHECKLIST.md`](./BUGFIX-AND-FEATURES-CHECKLIST.md)).

4. **UI Polish, Pagination & Localized Feedback Prompts**
   - Targeted UI prompts addressed usability findings across screens: separating public `/login` and `/register` (`AuthPortal`) from `/demo` (`QuickDemoLauncher`), optimizing `<Select>` height/spacing and responsive `320px–4K` grids, adding client + server pagination (`PaginationControls` + `parsePagination`) across all dashboard modules and GET routes, and moving error/info feedback from top-of-page alerts into the active `<Dialog>`, `<ReasonDialog>`, or card `<ActionFeedback>` container.

---

## 2. How the Build Was Split Into Phases

Following Section 14 of `hostel-management-prd.md` and tracked in [`docs/PHASE-CHECKLIST.md`](./PHASE-CHECKLIST.md), work was decomposed into **9 sequential phases** with verification gates between them:

| Phase | Scope & Core Modules | Why Split Here / Exit Gate |
| --- | --- | --- |
| **Phase 0 — Scaffolding & Core Tooling** | Next.js 16 App Router setup, Tailwind v4 + Radix primitives, dual PostgreSQL (`node-postgres`) + embedded `@electric-sql/pglite` driver, Drizzle migrations (`drizzle/0000_*`, `0001_*`), integer-paise math, `Asia/Kolkata` date utilities, Vitest, Playwright, `/api/health`. | Established database isolation (`createMigratedTestDb`), timezone math, and test runners before writing business features. |
| **Phase 1 — Multi-Tenancy, Auth & RBAC** | Org -> Property -> Building -> Floor hierarchy, 5 property modes, 15-role RBAC policy engine (`src/lib/rbac/policies.ts`), HS256 JWT sessions (`user_sessions`), `tokenVersion` revocation, scoped staff invites, subscription quotas, `auth_rate_limits`, 5-attempt lockout, `/verify-email`, security headers/CSP, and prod `/demo` gating. | Enforced tenant isolation and fail-closed permissions before exposing any operational API routes. |
| **Phase 2 — Rooms, Beds & Atomic Transfers** | Physical vs. sellable capacity summary (`VACANT`, `RESERVED`, `OCCUPIED`, `CLEANING`, `MAINTENANCE`, `ARCHIVED`), unique DB indexes blocking concurrent bed/stay races, check-in conversion, and atomic bed transfers closing the old stay chronologically. | Verified concurrency race winners and capacity reconciliation in [`tests/beds-and-concurrency.test.ts`](../tests/beds-and-concurrency.test.ts). |
| **Phase 3 — Resident Onboarding, Cloud Storage & Migration** | Resumable `ONB-*` tokens locked upon `VERIFIED`, on-demand token rotation, magic-byte file checks (`validateUploadContent`), private storage adapter (`vercel-blob` -> `s3` -> `database` fallback -> `local`), protected downloads (`/api/files/[id]`), and 0-write dry-run + idempotent CSV migration. | Prevented Vercel read-only filesystem crashes, disallowed spoofed MIME types, and ensured safe Excel-to-PostgreSQL imports. |
| **Phase 4 — Billing Cycles, UPI Gateway & Ledger Safety** | Monthly/quarterly/semester/annual cycles, midnight-safe `Asia/Kolkata` proration, property late fees, sequential `INV-YYYYMM-NNNN` & `RCPT-YYYYMM-NNNN` sequences, single-use maker-checker approvals (`DISCOUNT`, `EXPENSE`, `REFUND`, `THRESHOLD_CHANGE`), `razorpay`/`upi_direct`/`sandbox` gateway webhooks, offline proof queue, `reversePayment()`, and formula-safe exports. | Ensured zero double-billing across transfers, no deposit-as-revenue mixing, and replay-proof financial approvals. |
| **Phase 5 — Checkout, Inspections & Settlements** | Timestamped exit notices, move-in/out inspections, deposit-capped deductions, explicit resident `ACKNOWLEDGE` / `DISPUTE` workflow, co-approved refunds above threshold, and housekeeping turnover release back to `VACANT`. | Blocked silent auto-approval of proposed deductions and synchronized deposit reversals with open checkout balances. |
| **Phase 6 — Maintenance, WhatsApp, Communications & Overview** | Property-isolated tickets with emergency manager routing and `RESOLVED`-only resident close/reopen, Meta WhatsApp Cloud API + bulk `WhatsAppBulkDesk` + `/api/webhooks/whatsapp` `STOP` handling + `/api/cron/rent-reminders`, and RBAC-checked Command Center (`/overview`). | Automated tenant communication while blocking cross-org ticket event leaks and unauthorized dashboard access. |
| **Phase 7 — Resident Portal & Institutional Modules** | Resident Portal (`/portal`), day-weighted utility meter splits, roll-call attendance excluding `APPROVED_LEAVE`, Guardian -> Warden QR leave passes, security visitor desk, mess allergy instructions, and clinically isolated `health_safeguarding_cases` (`sensitive_access_audit_logs`). | Protected minor/adult consent rules and blocked general owners/staff from clinical safeguarding records. |
| **Phase 8 — Seed, Cross-Browser E2E & CI** | Realistic multi-property demo seed (`src/db/seed.ts` with verified emails & second approver `director@demo.hostelops.in`), GitHub Actions CI ([`ci.yml`](../.github/workflows/ci.yml)), TypeScript/ESLint/Vitest (**44** tests) + Playwright (**9** journeys). | Proved end-to-end flows work in a compiled Next.js production server (`next start -p 3005`). |
| **Phase 9 — Hosted Cloud Deployment** | `vercel.json`, `docker-compose.yml`, [`docs/DEPLOYMENT.md`](./DEPLOYMENT.md), production env checklist (`DATABASE_URL`, `AUTH_SECRET`, `BLOB_READ_WRITE_TOKEN`/`S3_*`, optional Resend & Meta WhatsApp). | Separated live cloud provisioning steps cleanly from verified repo functionality. |

---

## 3. What Was Reviewed & Corrected During Verification

AI-generated code was never accepted solely on "compiles cleanly." Every domain area underwent manual code audits, negative security/concurrency testing, and full-stack browser runs. The major defects caught and fixed fall into three categories:

### 3.1 Billing, Accounting & Maker-Checker Fixes

1. **Transfer Double-Billing & UTC Midnight Proration Drift**
   - *What failed initially:* Mid-month transfers could produce both a full-period invoice on the old stay and a second full/prorated invoice on the new stay, while UTC calendar math shifted day counts by ±1 around midnight IST (`UTC+05:30`).
   - *Fix applied & reviewed:* Updated [`transferResidentBed`](../src/lib/services/beds.ts) to post differential proration only if an issued non-`VOID` invoice already covers `effectiveDate`; updated [`generateBillingCycleForProperty`](../src/lib/services/finance.ts) to sort stays chronologically, clip `TRANSFERRED` stays at the day before exit in the property timezone, skip overlapping invoice date windows, and replace UTC math with `getZonedMonthBounds` / `inclusiveDayCount` in [`src/lib/date/index.ts`](../src/lib/date/index.ts). Verified in [`tests/production-fixes-billing-storage.test.ts`](../tests/production-fixes-billing-storage.test.ts) & [`tests/money-and-date.test.ts`](../tests/money-and-date.test.ts).

2. **Maker-Checker Approval Reuse & Unenforced Expense Threshold**
   - *What failed initially:* Earlier approval checks did not atomically mark approvals as consumed or bind them strictly to entity, type, and exact amount—and during follow-up code review of [`recordExpense`](../src/lib/services/finance.ts) vs. the UI message in `src/app/(dashboard)/finance/page.tsx`, we caught that high-value expenses (`EXPENSE`) still bypassed dual approval completely.
   - *Fix applied & reviewed:* Added transactional `consumedAt` claiming across `DISCOUNT`, `REFUND`, `THRESHOLD_CHANGE`, and `EXPENSE` (`202 pendingApproval`), ensuring `reviewedByUserId !== requestedByUserId`, exact `amountPaise`, and matching `targetEntityId`. Added a dedicated integration test verifying same-user blocking, amount tampering rejection, and replay blocking.

3. **Property Late Fees, Sanity Limits, Reversals & Silent Deduction Auto-Approval**
   - *What failed initially:* `property.lateFeePaise` existed on the schema without being charged on overdue prior cycles; excessive payment/deduction amounts lacked validation; `REVERSED` payment flows and resident deduction acknowledgement were incomplete.
   - *Fix applied & reviewed:* Wired `LATE_FEE` billing in `generateBillingCycleForProperty`, enforced `MAX_SINGLE_TRANSACTION_PAISE`, open-dues/deposit limits, and deduction `<= depositHeldPaise` ceilings, added `reversePayment()` (`/api/payments/[id]/reverse`) with deposit checkout sync, and blocked checkout settlement (`confirmPhysicalExitAndSettleRefund`) whenever unacknowledged `PROPOSED` deductions exist.

### 3.2 Security, Access Control & Perimeter Fixes

1. **Cross-Tenant Child Record Queries & Privilege Leaks**
   - *What we caught & corrected:* Scoped `ticketEvents` (`/api/tickets`), `attendanceMarks` (`/api/attendance`), and checkout deductions/inspections/refunds (`/api/checkouts`) strictly to authorized parent IDs; enforced `overview:read` in `/api/overview` (returning `403` for guardians/residents); restricted resident tickets to the resident's active stay property and allowed resident `CLOSED`/`REOPENED` transitions only on `RESOLVED` tickets; stripped `onboardingToken` and staff invite tokens from list/portal/ledger APIs.
   - *Owner threshold self-approval & seed gap:* Audited `PATCH /api/properties/[id]` so raising `makerCheckerThresholdPaise` requires `THRESHOLD_CHANGE` dual approval + full `beforeSafe`/`afterSafe` audit logs, and updated `src/db/seed.ts` to seed second approver `director@demo.hostelops.in`.

2. **Auth Hardening & Production Demo Removal**
   - *What we caught & corrected:* Added DB-backed rate limits (`auth_rate_limits`), 5-attempt 15-minute lockouts, email verification tokens (`24h`), `next.config.ts` CSP/HSTS/frame headers, and separated demo logins to `/demo` (server-gated off in production unless `ENABLE_DEMO_LOGIN="true"`), eliminating demo credentials from `/login` and `/`.

### 3.3 Storage, UI Pagination, Regressions Caught by Tooling & Docs Alignment

1. **Vercel Local-Disk 500s, Overview Denominators & CSV Exports**
   - Replaced local-only upload writes with [`src/lib/storage/index.ts`](../src/lib/storage/index.ts) (Vercel Blob REST, S3/R2 SigV4, PostgreSQL `stored_file_blobs` fallback) + [`validateUploadContent`](../src/lib/storage/validation.ts) magic-byte checks; standardized Overview capacity ring, bar, and legend percentages on `sellableCapacity`; added [`escapeCsvCell`](../src/lib/services/exports.ts) formula-injection protection; replaced timestamp invoice IDs with atomic `nextSequentialDocumentNumber()`.

2. **Defects Caught Specifically by Running Linter, API Audit & Live Playwright E2E**
   - **React Hooks violations caught by ESLint:** While rolling out client pagination across 12 dashboard pages, ESLint flagged duplicate `usePagination(...)` calls placed inside `useEffect` and `.map(...)` callbacks in `residents/page.tsx`, `maintenance/page.tsx`, `staff/page.tsx`, and `guardian/page.tsx` — all removed and verified to 0 lint warnings/errors.
   - **Action-scoped UI feedback:** Replaced top-of-page action alerts (which sat behind open modals or off-screen on long lists) with in-dialog error states, `<ReasonDialog>` error throws, and `<ActionFeedback>` + toast feedback inside each triggering card/tab.
   - **Remaining unpaginated routes found in API audit:** A script checking every `GET` Route Handler showed 6 secondary routes (`/api/mess`, `/api/properties`, `/api/guardians`, `/api/platform`, `/api/residents/[id]/ledger`, and `openInvoices` in `/api/overview`) still lacked `parsePagination` — all updated with `parsePagination` + `pagination` metadata.
   - **Property ordering regression caught by Playwright E2E (`smoke.spec.ts`):** After adding pagination + `orderBy(asc(properties.name))` to `GET /api/properties`, the Playwright E2E test failed checking for bed `104-A` on `/rooms`. Inspection showed `"Sapphire North Campus Hostel"` sorted alphabetically ahead of `"Sapphire Urban PG"` (`SAP-BLR`), flipping the default selected property. Changing the sort to `orderBy(asc(properties.createdAt), asc(properties.name))` restored primary property order and made all **7/7** browser journeys pass.
   - **Checklist & doc truthfulness:** Corrected stale file references (`src/app/login/login-client.tsx` -> split `src/components/auth/*` + `/demo`), updated Vitest (`45/45`) and Playwright (`9/9`) test counts, and kept live Vercel deployment status accurate in [`docs/PHASE-CHECKLIST.md`](./PHASE-CHECKLIST.md) and [`docs/BUGFIX-AND-FEATURES-CHECKLIST.md`](./BUGFIX-AND-FEATURES-CHECKLIST.md).
   - **Hosted URL & Email PDF Links Fix:** Caught that `/api/auth/resend-verification` hardcoded `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` default) and `resolveAppBaseUrl` skipped `host` header fallback; unified deployment-aware URL resolution in `resolveAppBaseUrl` and added signed 30-day view/download PDF tokens (`src/lib/auth/document-token.ts`) plus notice/receipt/ticket/leave-pass email links.
   - **Android PWA & In-Website APK Build Refinements:** Replaced a synchronous `setState` in `useEffect` (`react-hooks/set-state-in-effect`) inside `PwaBootstrap` with a shared `useSyncExternalStore` install-prompt store (`src/lib/pwa/install-prompt.ts`), moved non-route helper `buildAndroidAssetLinks` out of `src/app/.well-known/assetlinks.json/route.ts` into `src/lib/pwa/assetlinks.ts` to keep Next 16 Route Handler exports strict, added `/app` + `GET /api/downloads/android` (`ANDROID_APK_URL` or `public/downloads/hostelops-android.apk`) + `.github/workflows/android-apk.yml`, and eliminated a Turbopack dynamic-FS tracing warning in `src/lib/pwa/apk.ts`.

---

## 4. Final Verification Commands & Evidence

Every commit/change phase concluded only after passing the full local verification pipeline on the built app:

| Check | Command | Latest Verified Result |
| --- | --- | --- |
| Static Types | `npm run typecheck` | **Passed** (`0` errors across `tsc --noEmit`) |
| Linter | `npm run lint` | **Passed** (`0` errors, `0` warnings across `eslint`) |
| Unit & Integration | `npm test` | **Passed** (`8` test suites, `45/45` tests passing against migrated in-memory PGlite DBs) |
| Production Build | `npm run build` | **Passed** (`next build` compiled cleanly, `48/48` static build slots generated across `67` `/api/*` routes, `/.well-known/assetlinks.json`, & `22` pages) |
| End-to-End Browser | `npm run db:migrate`, `npm run db:seed`, `npm run test:e2e` | **Passed** (`9/9` Playwright Chromium journeys against `next start -p 3005`, verifying production login, hidden demo UI, security headers, capacity denominators, UPI QR checkout, staff nav scoping, Guardian `403` isolation, Security tab routing, WhatsApp dual-phone invites, signed PDF view/download links, Notice emails, `/app` & `/api/downloads/android` APK endpoint, PWA/TWA endpoints, and `320px` mobile layout) |
| Automated CI | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Runs `typecheck` -> `lint` -> `test` -> `build` -> `db:migrate` -> `db:seed` -> `test:e2e` on push and pull requests |
