# Security, Privacy & Financial Controls

HostelOps enforces multi-tenant isolation, authentication hardening, cryptographic webhook verification, private document storage, and dual-control financial approvals directly on the server.

---

## 1. Multi-Tenant & Role-Based Access Control

- **Organization & Property Scoping:** Every operational table stores `organizationId` (and `propertyId` where applicable). API Route Handlers and service functions pass `ctx` (`requireAuth` + `requirePermission`) and check organization/property membership before reading or mutating records.
- **Cross-Tenant Child Isolation:** Child entities (`ticketEvents`, `attendanceMarks`, `depositDeductions`, `roomInspections`, `refundTransactions`) are strictly filtered against authorized parent IDs belonging to the caller's organization/property.
- **Instant Access Revocation:** Revoking a staff role assignment (`POST /api/staff/[assignmentId]/revoke`) runs `revokeAllUserSessions()`, incrementing `users.tokenVersion` and stamping `user_sessions.revokedAt` so active JWT cookies fail validation immediately on the next request.
- **15-Role Least Privilege:**
  - `overview:read` blocks `RESIDENT`, `PARENT_GUARDIAN`, `MAINTENANCE_STAFF`, `SECURITY_STAFF`, `MESS_STAFF`, `HOUSEKEEPING_STAFF`, and `MEDICAL_SAFEGUARDING_OFFICER` from `/overview` and `/api/overview`.
  - Global search (`/api/overview?q=`) requires `resident:read`, `bed:read`, or `payment:read`.
  - `/api/platform` restricts plan & support views to platform and organization admin roles (`403` for residents, guardians, and line staff).

---

## 2. Authentication & Perimeter Hardening

| Control | Implementation | Reference |
| --- | --- | --- |
| **Password Hashing** | `bcryptjs` (cost factor 10) | `src/lib/auth/session.ts` |
| **Session Tokens** | HS256 JWT (`jose`) stored in `HttpOnly`, `SameSite=Lax`, `Secure` (HTTPS) cookie `hostelops_session`, verified against `user_sessions` + `tokenVersion` | `src/lib/auth/session.ts` |
| **DB-Backed Rate Limiting** | Sliding-window buckets in `auth_rate_limits` across `login:ip`, `login:email`, `register:ip`, `verify_email:ip`, `resend_verification:ip`/`email`, and `forgot_pwd:ip`/`email` returning `429` + `Retry-After` | `src/lib/auth/rate-limit.ts` |
| **Account Lockout** | 5 consecutive failed logins lock the account for 15 minutes (`failedLoginAttempts`, `lockedUntil`) | `src/app/api/auth/login/route.ts` |
| **Email Verification** | Self-serve registration stores SHA-256 token hashes (`24h` expiry) and blocks login with `403 EMAIL_NOT_VERIFIED` until verified via `/verify-email` | `src/lib/services/organization.ts` |
| **Password Setup & Reset** | Single-use `2h` signed setup/reset tokens sent via email (`/api/auth/forgot-password` -> `/reset-password`), updating `passwordHash`, marking email verified, and invalidating prior sessions (`tokenVersion++`) | `src/lib/auth/password-reset.ts` |
| **Production Demo Isolation** | Quick Demo Sign-In cards and credentials are hidden on `/login`, `/register`, `/demo`, and `/` whenever `NODE_ENV === "production"` unless `ENABLE_DEMO_LOGIN="true"` (`/demo` displays a disabled notice) | `src/app/login/page.tsx`, `src/app/demo/page.tsx`, `src/app/page.tsx` |
| **Startup Secret Validation** | Production refuses startup if `AUTH_SECRET` starts with `dev-` or fails Zod length constraints | `src/lib/env.ts` |

### HTTP Security Headers (`next.config.ts`)
Applied to all routes (`/:path*`):
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `X-DNS-Prefetch-Control: off`
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `Content-Security-Policy`: `default-src 'self'`, `worker-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, plus `upgrade-insecure-requests` on HTTPS production deployments.
- Dedicated `/sw.js` headers (`Content-Type: application/javascript; charset=utf-8`, `Cache-Control: no-cache, no-store, must-revalidate`, `Content-Security-Policy: default-src 'self'; script-src 'self'`), while `public/sw.js` never caches `/api/*` or authenticated HTML responses (only static `/offline.html`).

---

## 3. Financial Safety & Dual-Control Governance

- **Integer Paise Arithmetic:** All currency amounts (`monthlyRentPaise`, `depositPaise`, `amountPaise`, `lateFeePaise`, `refundablePaise`) use PostgreSQL `integer` paise — preventing floating-point rounding drift.
- **Deposit Liability Segregation:** Security deposits credit `DEPOSIT_LIABILITY` and never inflate `OPERATING_REVENUE` in Cash or Accrual reports (`src/lib/services/finance.ts`).
- **Transaction Sanity Ceilings & Validation:** Server enforces `MAX_SINGLE_TRANSACTION_PAISE`, open-dues validation for `RENT_DUES`, remaining deposit limits for `SECURITY_DEPOSIT`, 12-month advance caps, and deduction totals `<= depositHeldPaise`.
- **Single-Use Maker-Checker Approvals (`approval_requests`):**
  - Covers credit adjustments (`DISCOUNT`), high-value operating expenses (`EXPENSE`), deposit refund settlements (`REFUND`), and property threshold increases (`THRESHOLD_CHANGE`).
  - Consumed atomically inside a database transaction (`consumedAt IS NULL`, `status = 'APPROVED'`, matching `organizationId`, `propertyId`, `requestType`, `targetEntityId`, exact `amountPaise`, and `reviewedByUserId !== requestedByUserId`).
- **Resident-Acknowledged Deductions:** Proposed move-out deductions do not reduce `refundablePaise` until explicitly acknowledged (`ACKNOWLEDGE`) by the resident or resolved after dispute (`APPROVED` / `WAIVED`). Silent auto-approval during settlement is blocked.
- **Cryptographic Webhooks & Scheduled Jobs:** `POST /api/webhooks/gateway` verifies `X-Razorpay-Signature` (`RAZORPAY_WEBHOOK_SECRET`) and `X-Gateway-Signature` (`GATEWAY_WEBHOOK_SECRET`) using `crypto.timingSafeEqual`. Simulated sandbox triggers (`/api/payments/sandbox-confirm`) are rejected with `403` whenever live Razorpay or `upi_direct` mode is active. `POST /api/webhooks/whatsapp` verifies `X-Hub-Signature-256` (`WHATSAPP_APP_SECRET`) when configured, and `/api/cron/rent-reminders` requires `CRON_SECRET` Bearer/`x-cron-secret` authentication.

---

## 4. Private Document Storage, Token Hygiene & Clinical Privacy

- **Upload Validation (`src/lib/storage/validation.ts`):** Magic-byte inspection (`PNG`, `JPEG`, `WebP`, `PDF`), MIME consistency checks, and a strict **5 MB** file size ceiling (`415` / `413` on invalid/oversized files).
- **Private Storage Backends (`src/lib/storage/index.ts`):** Supports private Vercel Blob (`BLOB_READ_WRITE_TOKEN`), AWS S3 / Cloudflare R2 SigV4 (`S3_*`), PostgreSQL `stored_file_blobs` fallback (`db:`), and local disk (`UPLOAD_DIR`). Downloads route exclusively through `/api/files/[id]` with RBAC checks, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.
- **Signed One-Click PDF Links (`src/lib/auth/document-token.ts`):** Email/WhatsApp links for Invoice and Receipt PDFs carry an HS256 JWT (`purpose: "document_access"`, 30-day TTL) bound to exact `docType` (`INVOICE`/`RECEIPT`), `entityId`, and `organizationId` — checked on `/api/invoices/[id]/pdf` and `/api/payments/[id]/receipt` with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`, allowing registered users to view (`?view=1`) or download without opening cross-record or cross-org access.
- **Email XSS Escaping (`src/lib/notifications/email.ts`):** Dynamic notice titles, bodies, resident names, and URLs are HTML-escaped via `escapeHtml()` before rendering transactional HTML emails.
- **Token Minimization:**
  - `GET /api/residents`, `GET /api/portal`, and `GET /api/residents/[id]/ledger` strip `onboardingToken`. Tokens are only returned on creation or explicit rotation (`POST /api/residents/[id]/onboarding-link`), which rejects with `409` once KYC is `VERIFIED`.
  - `GET /api/staff` omits raw invitation tokens; `POST /api/staff` returns `invitePath` once on creation.
- **Clinical Safeguarding Isolation:** `health_safeguarding_cases` are restricted to `MEDICAL_SAFEGUARDING_OFFICER` (explicitly denied to `HOSTEL_OWNER` and general staff), and every read/write is logged to `sensitive_access_audit_logs` with actor justification.
- **Adult Guardian Consent:** `PARENT_GUARDIAN` accounts can view/approve leave only for minors (`isMinor = true`) or adults with explicit `adultConsentGranted = true` (`src/app/api/guardians/route.ts`, `src/app/api/leave-passes/route.ts`).
- **Formula-Injection-Safe Exports (`src/lib/services/exports.ts`):** `escapeCsvCell` neutralizes leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters across CSV and Excel exports.
