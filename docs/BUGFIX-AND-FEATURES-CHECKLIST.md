# Bug Fixes, Security Hardening & Production Features Checklist

Tracks every item from the client production-readiness review, the WhatsApp Business messaging enhancement with in-app fallback, and latency/loader optimizations.

Related docs: [Product Guide](./PRODUCT-GUIDE.md) · [WhatsApp Messaging](./WHATSAPP-MESSAGING.md) · [REST API Reference](./API-REFERENCE.md) · [Security & Compliance](./SECURITY-AND-COMPLIANCE.md) · [Architecture](./ARCHITECTURE.md) · [Deployment](./DEPLOYMENT.md)

---

## 1. Client Assessment Bug Fixes — Billing & Money Logic

- [x] **#1 Prevent transfer double-billing** (`src/lib/services/beds.ts`, `src/lib/services/finance.ts`)
  - Only post differential mid-month transfer proration ledger entries in `transferResidentBed` when an issued non-VOID invoice already covers `effectiveDate`.
  - In `generateBillingCycleForProperty`, process `ACTIVE` and `TRANSFERRED` stays chronologically, clip `TRANSFERRED` stays to the day before exit in property timezone, and skip any stay whose date window overlaps an existing non-VOID invoice for the resident in the same `cycleKey`.
- [x] **#2 Single-use, target-bound, exact-amount-bound maker-checker approvals** (`src/db/schema/finance.ts`, `src/lib/services/finance.ts`, `src/lib/services/checkout.ts`, `src/app/(dashboard)/checkout/page.tsx`, `src/app/(dashboard)/properties/page.tsx`, `src/app/(dashboard)/finance/page.tsx`)
  - Added `consumedAt` and `consumedByUserId` to `approvalRequests`.
  - Credit adjustments (`DISCOUNT`), high-value expenses (`EXPENSE`), deposit refund settlements (`REFUND`), and threshold increases (`THRESHOLD_CHANGE`) atomically claim `approvalRequests` inside a DB transaction requiring matching `organizationId`, `propertyId`, `requestType`, `targetEntityId`, exact `amountPaise`, `status = 'APPROVED'`, `consumedAt IS NULL`, and `reviewedByUserId !== requestedByUserId`.
  - User-facing UI alerts and approval descriptions display resident/property names and formatted amounts without exposing raw internal UUIDs, and automatically attach granted single-use approvals behind the scenes when finalizing refunds, expenses, or threshold changes.
- [x] **#3 IST / timezone-aware proration and cycle boundaries** (`src/lib/date/index.ts`, `src/lib/services/beds.ts`, `src/lib/services/finance.ts`, `src/lib/services/operations.ts`)
  - Added `getZonedDateParts`, `getZonedDateKey`, `getZonedDayStart`, `getZonedDayEnd`, and `getZonedMonthBounds`.
  - Updated `inclusiveDayCount` to map instants into the property's calendar date (`Asia/Kolkata` by default) so timestamps near midnight IST (e.g., `2026-11-30T19:00:00Z` = `2026-12-01 00:30 IST`) prorate cleanly across month boundaries and metered utility splits.
- [x] **#4 Property late fee applied during billing** (`src/lib/services/finance.ts`, `src/app/(dashboard)/properties/page.tsx`)
  - When `property.lateFeePaise > 0`, `generateBillingCycleForProperty` checks for unpaid overdue prior-cycle invoices (`dueDate < cycleDate` and remaining due > 0) and applies `LATE_FEE` once per resident per `cycleKey`, plus property policy editing UI for `lateFeePaise`.
- [x] **#5 Payment & deduction sanity limits + payment reversal** (`src/lib/services/finance.ts`, `src/lib/services/checkout.ts`, `src/lib/rbac/policies.ts`, `src/app/api/payments/[id]/reverse/route.ts`, `src/app/(dashboard)/finance/page.tsx`)
  - Added `MAX_SINGLE_TRANSACTION_PAISE` ceiling, remaining-invoice/open-dues validation for `RENT_DUES`, remaining deposit validation for `SECURITY_DEPOSIT`, 12-month ceiling for `ADVANCE`, and total non-waived deductions `<= depositHeldPaise` validation.
  - Added `payment:reverse` permission, transactional `reversePayment()` (offsetting debit ledger entries, recalculating allocated invoice statuses, safeguarding deposit balances), `POST /api/payments/[id]/reverse`, and Reverse action/filter in Finance UI.
- [x] **#6 Proposed deductions require resident acknowledgement before counting/settlement** (`src/db/schema/finance.ts`, `src/lib/services/checkout.ts`, `src/app/api/deductions/[id]/route.ts`, `src/app/(dashboard)/portal/page.tsx`, `src/app/(dashboard)/checkout/page.tsx`)
  - Added `residentAcknowledgedAt` and `residentAcknowledgedByUserId` on `depositDeductions`.
  - Updated `recomputeCheckoutNumbers` so only `APPROVED` deductions count toward `approvedDeductionsPaise` and `refundablePaise`.
  - Removed silent auto-approval on checkout settlement; `confirmPhysicalExitAndSettleRefund` blocks settlement while `PROPOSED` or `DISPUTED` deductions remain.
  - Added `acknowledgeDepositDeduction` (`ACKNOWLEDGE` action in `/api/deductions/[id]`), Acknowledge button in Resident Portal, and `"Awaiting Resident Ack"` status/guard in Checkout UI.

---

## 2. Client Assessment Bug Fixes — Security & Permissions

- [x] **#7 Cross-tenant child event/mark/deduction isolation** (`src/app/api/tickets/route.ts`, `src/app/api/attendance/route.ts`, `src/app/api/checkouts/route.ts`)
  - `/api/tickets` scopes `ticketEvents` with `inArray(ticketEvents.ticketId, ticketIds)`.
  - `/api/attendance` scopes `attendanceMarks` with `inArray(attendanceMarks.sessionId, sessionIds)`.
  - `/api/checkouts` scopes `depositDeductions`, `roomInspections`, and `refundTransactions` to the authorized paginated notice/stay IDs.
- [x] **#8 Dual-control maker-checker threshold increases + full audit + second demo approver** (`src/app/api/properties/[id]/route.ts`, `src/lib/rbac/policies.ts`, `src/db/seed.ts`, `src/app/demo/page.tsx`, `src/components/auth/quick-demo-launcher.tsx`)
  - Raising `makerCheckerThresholdPaise` creates a `THRESHOLD_CHANGE` `approvalRequest` (`202 pendingApproval`) and requires approval by a distinct reviewer before atomic consumption.
  - Added complete `beforeSafe`, `afterSafe`, and `reason` logging to `auditLogs` for all property policy updates (`lateFeePaise`, `noticePeriodDays`, `makerCheckerThresholdPaise`, `enabledModules`).
  - Granted `HOSTEL_ADMIN` `finance:approve_maker_checker` + `finance:report` and added org-wide co-approver `director@demo.hostelops.in` (`INSTITUTION_ADMIN`, "Nandini Deshmukh") to seed data and demo launcher.
- [x] **#9 Strip raw onboarding & invite tokens from list & portal APIs** (`src/app/api/residents/route.ts`, `src/app/api/residents/[id]/onboarding-link/route.ts`, `src/app/api/portal/route.ts`, `src/app/api/staff/route.ts`, `src/lib/services/residents.ts`, `src/app/(dashboard)/residents/page.tsx`, `src/app/(dashboard)/staff/page.tsx`)
  - `GET /api/residents` and `GET /api/portal` exclude `onboardingToken`; added `POST /api/residents/[id]/onboarding-link` to rotate & issue a link on demand (`409` once `VERIFIED`).
  - `GET /api/staff` excludes `token` from `staffInvitations`; `POST /api/staff` returns `invitePath` once on creation.
- [x] **#10 Enforce `overview:read` & search permissions** (`src/lib/rbac/policies.ts`, `src/lib/services/operations.ts`, `src/app/api/overview/route.ts`, `src/components/layout/app-shell.tsx`)
  - Added `overview:read` permission checked in both `getCommandCenterSnapshot()` and `/api/overview`; search (`?q=`) rejects non-staff (`RESIDENT`, `PARENT_GUARDIAN`, and staff without `resident:read`/`bed:read`/`payment:read`); property filters apply consistently.
  - Added `getDefaultHomeRoute(role)` so logins and brand navigation route specialist staff, residents, and guardians directly to their authorized workspace.
- [x] **#11 Resident maintenance ticket property isolation & lifecycle rules** (`src/lib/services/operations.ts`)
  - Residents can only submit tickets for their active stay's `propertyId` (or `primaryPropertyId`), matching room, and own `residentId`.
  - Residents can only `CLOSED` or `REOPENED` tickets once staff sets status to `RESOLVED`.
- [x] **#12 Auth rate limiting, lockout, email verification, security headers & hidden prod demo UI** (`src/db/schema/tenancy.ts`, `src/lib/auth/rate-limit.ts`, `src/lib/notifications/email.ts`, `src/lib/services/organization.ts`, `src/app/api/auth/*`, `src/app/verify-email/*`, `src/app/login/*`, `src/app/register/page.tsx`, `src/app/page.tsx`, `next.config.ts`)
  - DB-backed sliding-window rate limiter (`auth_rate_limits`) applied to login, registration, email verification, and verification resends with `Retry-After` HTTP headers on `429`.
  - Account lockout for 15 minutes after 5 failed password attempts (`failedLoginAttempts`, `lockedUntil`).
  - Registration requires email verification (`emailVerificationTokenHash`, `emailVerificationExpiresAt`, `RESEND_API_KEY` + dev log fallback, `/verify-email` UI & `/api/auth/verify-email` / `/api/auth/resend-verification` APIs; blocks login with `403 EMAIL_NOT_VERIFIED` until confirmed).
  - Security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Strict-Transport-Security`, environment-aware `Content-Security-Policy`) configured in `next.config.ts`.
  - Production builds (`NODE_ENV === "production"` unless `ENABLE_DEMO_LOGIN=true`) hide demo quick-login cards, credentials (`Demo@1234`), and prefilled demo inputs.

---

## 3. Client Assessment Bug Fixes — Product, Storage & CI

- [x] **#13 Cloud-ready object storage adapter for resident uploads** (`src/lib/storage/index.ts`, `src/db/schema/accommodation.ts`, `src/lib/services/residents.ts`, `src/app/api/files/[id]/route.ts`)
  - Native `fetch` + `node:crypto` storage backends: Vercel Blob REST API (`BLOB_READ_WRITE_TOKEN`), AWS S3 / Cloudflare R2 SigV4 (`S3_*`), PostgreSQL `stored_file_blobs` serverless fallback when filesystem is read-only (`db:` keys), and local disk `UPLOAD_DIR` in dev/test.
  - Added `X-Content-Type-Options: nosniff` on file downloads and blocked onboarding-token uploads once KYC is `VERIFIED`.
- [x] **#14 Consistent Bed Capacity denominator in Overview** (`src/app/(dashboard)/overview/page.tsx`)
  - Standardized Overview ring, stacked bar, and legend percentages (`Occupied`, `Reserved`, `Vacant`) on `sellableCapacity` (`Cleaning` and `Repairs` displayed as counts excluded from rentable capacity).
- [x] **#15 Updated Playwright E2E tests, GitHub Actions CI & truthful docs** (`tests/e2e/smoke.spec.ts`, `playwright.config.ts`, `vitest.config.ts`, `.github/workflows/ci.yml`, `docs/*`)
  - Updated `smoke.spec.ts` to test real form login, verify production `/login` hides demo quick-login cards, check updated headings/labels, verify Overview Bed Capacity, and assert Guardian `403` on `/api/overview`.
  - Added `.github/workflows/ci.yml` running `typecheck`, `lint`, `test`, `build`, `db:migrate`, `db:seed`, and `test:e2e`.
- [x] **#16 Hardened exports, upload content validation, sequential numbering & API pagination** (`src/lib/services/exports.ts`, `src/lib/storage/validation.ts`, `src/lib/services/sequences.ts`, `src/lib/pagination.ts`, `src/app/api/*`)
  - Added `escapeCsvCell` formula-injection escaping on CSV and string Excel cells.
  - Added `validateUploadContent` magic-byte header verification (PNG, JPEG, WebP, PDF), declared MIME matching, and 5 MB ceiling (`415`/`413`).
  - Added atomic `nextSequentialDocumentNumber()` (`INV-YYYYMM-0001`, `RCPT-YYYYMM-0001`).
  - Added `?page=&limit=` SQL pagination + `pagination` metadata across all operational & admin list endpoints (`residents`, `residents/[id]/ledger`, `staff`, `invoices`, `payments`, `expenses`, `approvals`, `checkouts`, `tickets`, `attendance`, `communications`, `visitors`, `leave-passes`, `housekeeping`, `utilities`, `mess`, `properties`, `guardians`, `platform`, `health-safeguarding`, `rooms`, and `openInvoices` in `overview`), plus client pagination bars (`PaginationControls` + `usePagination`) across all 12 dashboard modules.

---

## 4. New Feature — WhatsApp Cloud API Integration (with Automatic In-App Fallback)

- [x] **Organization WhatsApp linking & resident opt-in** (`src/db/schema/tenancy.ts`, `src/db/schema/accommodation.ts`, `src/lib/services/organization.ts`, `src/app/api/communications/route.ts`, `src/app/(dashboard)/communications/page.tsx`)
  - Stores `whatsappEnabled`, `whatsappPhoneNumberId`, and `whatsappBusinessNumber` per organization (`WHATSAPP_SETTINGS_UPDATED` audit trail) and `whatsappOptIn` per resident.
  - Added WhatsApp Business Linking & Fallback status controls in `/communications` (`LINK_WHATSAPP` action + optional WhatsApp toggle on urgent/broadcast announcements).
- [x] **Meta Cloud API dispatch + graceful `IN_APP` fallback** (`src/lib/notifications/whatsapp.ts`, `src/lib/services/operations.ts`, `src/db/schema/operations.ts`)
  - Dispatches via Meta Graph API (`graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`) when configured (`WHATSAPP_CLOUD_API_TOKEN` + Phone Number ID), org-linked, and resident-opted-in; saves returned `wamid` in `externalMessageId`.
  - Automatically falls back to `channel: "IN_APP"`, `status: "FALLBACK_IN_APP"` (storing `manualWaUrl` `https://wa.me/...` and fallback reason in `deliveryMetadata`) whenever Cloud API credentials are absent, org disabled WhatsApp, resident opted out, phone invalid, or Meta API errors.

---

## 5. Performance Optimization & Interactive Loaders

- [x] **Eliminate sequential server & client waterfalls** (`src/lib/auth/server-helpers.ts`, `src/lib/auth/session.ts`, `src/lib/services/operations.ts`, `src/app/api/properties/route.ts`, `src/app/(dashboard)/{overview,finance,communications,maintenance,rooms,operations}/page.tsx`)
  - Parallelized org/subscription/property queries in `requireShellContext`, session/user/assignment queries in `resolveAuthFromToken`, 6 snapshot queries in `getCommandCenterSnapshot`, per-property metadata in `GET /api/properties`, and initial multi-endpoint fetches/JSON parsing across dashboard pages.
  - Returned `activeRole` directly from `POST /api/auth/login` to eliminate extra `/api/auth/me` round-trip during sign-in.
- [x] **Instant loading states & zero frozen UI** (`src/app/(dashboard)/loading.tsx`, `src/components/layout/app-shell.tsx`, `src/app/(dashboard)/{finance,residents,portal,overview,rooms}/page.tsx`)
  - Added `(dashboard)/loading.tsx` App Router skeleton fallback.
  - Added top animated navigation progress bar, clicked-link spinner, and full-screen `AuthLoader` during role switches and sign-out in `AppShell` using derived render state (zero cascading effect renders).
  - Added per-action loading indicators on payment proof review, payment reversal, maker-checker approvals, deduction acknowledgements, onboarding link rotation, and property switcher controls.

---

## 6. New Feature — Multi-Provider UPI & Payment Gateway Adapter

- [x] **Configurable provider adapter (`auto` | `sandbox` | `razorpay` | `upi_direct`)** (`src/lib/env.ts`, `src/lib/payments/gateway.ts`)
  - `resolvePaymentGatewayCapabilities()` resolves `razorpay` (when `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` set), `upi_direct` (when `MERCHANT_UPI_VPA` set), or `sandbox` fallback cleanly.
  - Generates standard NPCI `upi://pay?...` deep-link intent URIs (`buildUpiIntentUri`) with two-decimal `INR` amounts and `%20` percent-encoded parameters for Google Pay / PhonePe / Paytm / BHIM compatibility.
- [x] **Live Razorpay Orders API + signed `X-Razorpay-Signature` webhooks** (`src/lib/services/finance.ts`, `src/app/api/webhooks/gateway/route.ts`, `src/app/api/payments/route.ts`, `src/app/api/payments/sandbox-confirm/route.ts`, `src/app/api/portal/route.ts`)
  - `createOnlineGatewayCheckout()` creates live Razorpay Orders (`POST https://api.razorpay.com/v1/orders`) in `razorpay` mode or direct NPCI QR/sandbox orders in `upi_direct`/`sandbox` mode without breaking backward compatibility of `createOnlineGatewayOrder()`.
  - `POST /api/webhooks/gateway` verifies both `X-Razorpay-Signature` (`RAZORPAY_WEBHOOK_SECRET`, handling `payment.captured`, `payment.failed`, `refund.processed`) and internal `X-Gateway-Signature` via `crypto.timingSafeEqual`, feeding a unified transactional `applyGatewayEventToLedger()` path.
  - `POST /api/payments/sandbox-confirm` is strictly gated to `simulationAllowed === true` (`sandbox` mode) and verifies order ownership/RBAC before triggering webhook settlement.
- [x] **Resident Portal UPI QR Checkout Modal** (`src/components/upi-checkout-dialog.tsx`, `src/app/(dashboard)/portal/page.tsx`)
  - Displays dynamic NPCI UPI QR code (`qrcode`), masked/merchant VPA copy controls, `Open in UPI App` deep link, and mode-appropriate actions (simulated HMAC webhook confirm/fail controls in Sandbox mode; UTR verification submission in Direct UPI / Razorpay modes).

---

## 7. Commercial SaaS UI & Visual System Upgrade

- [x] **Cohesive Indigo–Teal–Emerald Light & Obsidian Dark Design Palette** (`src/app/globals.css`, `src/components/ui/*`, `src/components/layout/app-shell.tsx`)
  - Replaced default slate/link-blue colors with a high-contrast Indigo (`#4f46e5`) + Teal/Emerald + Amber/Rose semantic token palette across both light and dark modes, paired with soft radial ambient page depth and `.saas-grid-bg` texture utilities.
  - Upgraded `Button` gradients & tactile depth, layered `Card` elevations, colored top-accent `StatCard` bars & icon rings, pill-chip `PageHeader` eyebrows, segmented `Tabs`, luminous `Input`/`Select` focus rings, refined `Table` surfaces, and an SVG Indigo-to-Teal gradient `OccupancyRing`.
- [x] **Landing, Auth, Shell & Dashboard Visual Polish** (`src/app/page.tsx`, `src/components/landing/hero-preview.tsx`, `src/components/auth/auth-portal.tsx`, `src/app/(dashboard)/overview/page.tsx`)
  - Refreshed `AppShell` navigation highlights, user profile subscription card, and top glassmorphic header.
  - Updated landing page metrics (`49 Tables`), colorful capability icon chips, highlighted `"Popular"` pricing tier, unified Overview capacity legend tiles matching status pills, and ambient login surfaces.
- [x] **Express Resident & 1-Step Staff Onboarding + Multi-Number WhatsApp Dispatch** (`src/lib/services/residents.ts`, `src/lib/notifications/whatsapp.ts`, `src/lib/notifications/whatsapp-links.ts`, `src/components/resident-invite-share-dialog.tsx`, `src/app/api/residents/route.ts`, `src/app/api/residents/[id]/onboarding-link/route.ts`, `src/app/onboarding/[token]/page.tsx`, `src/app/invite/[token]/page.tsx`, `src/app/(dashboard)/residents/page.tsx`, `src/app/(dashboard)/staff/page.tsx`)
  - Resident quick-invite only requires Name and Registered Mobile (`emergencyContactName`/`Phone` optional); `/onboarding/[token]` combines profile details, inline ID file upload, expandable house rules confirmation, and single-click `"Complete & Submit Onboarding"`.
  - Removed the raw URL banner from the Residents directory; instead staff get automatic Meta Cloud API WhatsApp delivery (even when `resident.userId` is null) OR a clean **`ResidentInviteShareDialog`** with silent copy, scannable Desk QR (`qrcode`), dedicated **WhatsApp Number** support, and an **"Also send to registered number"** option that dispatches deduplicated invites to both numbers.
  - Staff invitations auto-refresh pending links without duplicates, support `DELETE /api/staff?inviteId=...` revocation, preview organization/role/property on `/invite/[token]`, and auto-sign in immediately upon setting one password (`POST /api/staff/accept` -> `redirectTo` home dashboard).
- [x] **Eliminated Browser Unhandled Promise Rejections & Safe API Error Extraction** (`src/lib/http.ts`, `src/components/ui/reason-dialog.tsx`, `src/components/layout/app-shell.tsx`, `src/app/(dashboard)/*`, `src/app/{invite,onboarding}/[token]/page.tsx`)
  - Extracted shared safe JSON & validation-detail error helpers (`readJsonSafe`, `formatApiErrorMessage`, `toErrorMessage`).
  - Audited all client components via TypeScript AST analysis and eliminated every catchless `try/finally`, unguarded async handler (`raiseComplaint` and peer mutations), unguarded `.then()`, and uncaught `ReasonDialog` callback (`TOTAL_ISSUES=0`).
  - Added client length validation guards on Resident Portal complaint fields and zero-balance dues auto-fill/empty-state handling.
- [x] **Deposit-Reversal Checkout Sync & Smoother Checkout/Turnover Flow** (`src/lib/services/finance.ts`, `src/lib/services/checkout.ts`, `src/app/api/approvals/route.ts`, `src/app/api/residents/route.ts`, `src/app/(dashboard)/finance/page.tsx`, `src/app/(dashboard)/checkout/page.tsx`)
  - Reversing or collecting/verifying a `SECURITY_DEPOSIT` payment now atomically syncs open unsettled `checkoutNotices.depositHeldPaise` and `refundablePaise`, preventing stale refund calculations after deposit reversal; `submitCheckoutNotice` also blocks duplicate open checkout notices per stay.
  - Finance approvals surface `Requested by` names and clear second-approver/role guidance instead of triggering blind `403` clicks.
  - Checkout & Turnover UI shows resident/bed names (instead of raw stay IDs), filters Add Deduction strictly to open checkouts, keeps modals open with clear inline/toast errors, lets staff pick refund payout method (`UPI`/`BANK_TRANSFER`/`CASH`), auto-opens the Housekeeping tab for Housekeeping Staff, and synchronizes completed turnover checklists in DB.

- [x] **Dedicated `/demo` Launcher, Unified `/login` + `/register` Portal & Action-Scoped UI Feedback** (`src/app/{login,register,demo}/page.tsx`, `src/components/auth/{auth-portal.tsx,sign-in-form.tsx,sign-up-form.tsx,quick-demo-launcher.tsx}`, `src/components/ui/action-feedback.tsx`, `src/app/api/platform/route.ts`, `src/app/api/leave-passes/route.ts`, `src/app/api/communications/route.ts`, `src/app/api/staff/route.ts`, `src/app/(dashboard)/{operations,staff,rooms,overview,communications,guardian,platform,properties,checkout,maintenance,portal}/page.tsx`)
  - Split Quick Demo Sign-In into standalone `/demo` (`QuickDemoLauncher` gated behind `NODE_ENV !== "production" || ENABLE_DEMO_LOGIN === "true"`) with category filter tabs (`Spotlight`, `Management`, `Campus Staff`, `Residents & Family`, `All Roles`), live role search, and form prefill toggles, leaving `/login` and `/register` as focused production-clean `AuthPortal` flows.
  - Localized all error, info, and success alerts directly inside triggering `<Dialog>` modals (`createError`, `paymentModalError`, `expenseModalError`, `reminderModalError`, `upiModalError`, etc.), `<ReasonDialog>`, and card/tab `<ActionFeedback>` slots + toasts so users never scroll to the top of a page after an action.
  - Fixed Campus & Gate (`/operations`) controlled `<Tabs>` role routing so Security Desk, Mess Staff, Medical Officer, and Warden automatically open their authorized tab instead of locking onto `utilities`; wired live Roll Call Attendance (`GET/POST /api/attendance`), dynamic approved pass chips, loading skeletons, and action spinners.
  - Enforced organization admin role access on `/api/platform`, adult-ward consent checks on guardian `/api/leave-passes`, and capability gating on `/api/communications` + `/communications`; parallelized `/api/staff`, `/api/communications`, `/api/platform`, `/rooms`, and `/overview` data loading.
  - Simplified WhatsApp workflows for notices, urgent alerts, overdue reminders, and verified residents (validates registered mobile numbers cleanly, supports free Meta Cloud API auto-delivery + 1-click free `wa.me` desk links across `/communications` and `/residents`), simplified Test Payment UX in `UpiCheckoutDialog` & Resident Portal, and replaced technical developer jargon across all public and dashboard pages with clear commercial hospitality wording.
  - Wired end-to-end resident portal account activation (both via staff upfront email/password OR resident setting password in `/onboarding/[token]`), automatic WhatsApp rent bill & portal payment links on monthly billing (`POST /api/invoices`), automatic WhatsApp PDF receipt confirmation on payment (`POST /api/payments`, `verify`, `sandbox-confirm`, `/api/webhooks/gateway`), real-time ticket/leave pass WhatsApp updates, and Meta webhook verification/listener at `/api/webhooks/whatsapp`.
- [x] **Competitor-Grade Bulk WhatsApp, Dual-Contact Resident Registration & Webhook Sync** (`src/components/whatsapp-bulk-desk.tsx`, `src/lib/notifications/whatsapp.ts`, `src/lib/notifications/email.ts`, `src/lib/services/operations.ts`, `src/app/api/communications/route.ts`, `src/app/api/residents/route.ts`, `src/app/api/invoices/route.ts`, `src/app/api/webhooks/whatsapp/route.ts`, `src/app/api/cron/rent-reminders/route.ts`, `src/app/(dashboard)/{finance,communications,residents}/page.tsx`, `src/app/onboarding/[token]/page.tsx`)
  - Implemented `dispatchBulkRentDueReminders` (supporting `ALL_UNPAID` monthly dues + `OVERDUE_ONLY`, selected `invoiceIds`, organization-wide or single-property scope, `userId === null` phone-only residents, auto-skipping `PAID` invoices, Meta `UTILITY` templates, and email copies) plus throttled batching (`runInBatches`) for bulk announcements & billing runs.
  - Added reusable `WhatsAppBulkDesk` guided queue ("Send Next 1 of N", Copy All, Pending/All filters) inside both `/finance` (with unpaid invoice selection checkboxes) and `/communications`.
  - Upgraded `/residents` Quick Invite & `/onboarding/[token]` to capture Mobile + Email together and dispatch `sendResidentOnboardingEmail` alongside WhatsApp invites without blocking walk-in opt-outs.
  - Upgraded `POST /api/webhooks/whatsapp` with optional `X-Hub-Signature-256` verification, live `notificationOutbox` delivery status sync, and automatic `STOP`/`START` opt-out toggling on `residents.whatsappOptIn`, plus `CRON_SECRET`-authenticated `/api/cron/rent-reminders`.
  - Hid raw `/invite/...` token strings from `/staff` page banners and converted remaining `res.json()` client handlers across all pages to `readJsonSafe` + `formatApiErrorMessage`.
- [x] **Signed One-Click PDF View/Download Email Links, All-Event Email Notifications & Deployment URL Resolution** (`src/lib/auth/document-token.ts`, `src/lib/notifications/email.ts`, `src/lib/notifications/whatsapp.ts`, `src/lib/services/operations.ts`, `src/app/api/auth/{register,resend-verification}/route.ts`, `src/app/api/invoices/route.ts`, `src/app/api/invoices/[id]/pdf/route.ts`, `src/app/api/payments/[id]/receipt/route.ts`, `src/app/api/communications/route.ts`, `src/app/api/tickets/route.ts`, `src/app/(dashboard)/{portal,finance,communications}/page.tsx`)
  - Added signed 30-day scoped document tokens (`src/lib/auth/document-token.ts`) binding `docType` (`INVOICE`/`RECEIPT`), `entityId`, and `organizationId` so registered users can **View (`?view=1` inline)** or **Download** invoice & receipt PDFs directly from email or WhatsApp links (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
  - Expanded transactional emails (`sendNoticeNotificationEmail`, `sendPaymentReceiptEmail`, `sendActivityNotificationEmail`, enhanced `sendRentDueEmail` with PDF links & `residents.email ?? users.email` fallback) across notices (with `/communications` toggle + role-scoped `/portal`/`/guardian`/`/communications`/`/onboarding/[token]` links), invoices, rent reminders, `SUCCEEDED` payment receipts, ticket updates, emergency alerts, and leave/QR gate pass decisions.
  - Added `View PDF` / `View` + `Download` links in `/portal` and `/finance`, and fixed `resolveAppBaseUrl` + `resend-verification` / `register` to resolve canonical `NEXT_PUBLIC_APP_URL` or `x-forwarded-host` / `host` headers instead of leaking `http://localhost:3000` in hosted emails.
- [x] **Installable Android PWA, In-Website `/app` APK Download & TWA CI** (`src/app/manifest.ts`, `public/icons/*`, `public/sw.js`, `public/offline.html`, `src/lib/pwa/*`, `src/components/pwa/*`, `src/app/app/page.tsx`, `src/app/api/downloads/android/route.ts`, `src/app/.well-known/assetlinks.json/route.ts`, `.github/workflows/android-apk.yml`, `src/app/layout.tsx`, `next.config.ts`, `src/lib/env.ts`, `docs/ANDROID-PWA-GUIDE.md`)
  - Added Next.js `manifest.ts`, branded PNG launcher icons (`192x192`, `512x512`, `maskable`, `apple-touch-icon`), security-scoped `/sw.js` (network-first navigation with offline HTML fallback only; zero caching of `/api/*` or authenticated pages), strict `/sw.js` & `worker-src 'self'` CSP headers, `PwaBootstrap` install banner + shared `useSyncExternalStore` install state, dedicated `/app` mobile download page, `GET /api/downloads/android` (`ANDROID_APK_URL` `https://` redirect or `public/downloads/hostelops-android.apk` stream, `404 APK_NOT_PUBLISHED` otherwise), env-configurable `/.well-known/assetlinks.json`, and GitHub Actions `.github/workflows/android-apk.yml` Bubblewrap `.apk`/`.aab` builder.

---

## 8. Pending Live Cloud Deployment Tasks

- [x] Applied migration `drizzle/0001_vengeful_lady_vermin.sql` and cleanly re-seeded Neon PostgreSQL (`db:migrate` + `TRUNCATE ... CASCADE` + `db:seed`).
- [ ] Configure Resend DNS records (`RESEND_API_KEY`, `EMAIL_FROM`, `NEXT_PUBLIC_APP_URL`) + optional `BLOB_READ_WRITE_TOKEN` (or `S3_*`) + `WHATSAPP_*` / `ENABLE_DEMO_LOGIN` in Vercel Production env.
- [ ] Push latest changes & trigger Vercel production redeploy, then verify live email verification, signed PDF email links, and KYC storage checks.
