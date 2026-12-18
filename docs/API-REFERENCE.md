# HostelOps REST API Reference

HostelOps exposes **67** Next.js App Router Route Handlers under `/api/*` (plus `/.well-known/assetlinks.json` for Android TWA verification). All endpoints validate inputs with Zod, enforce tenant and role-based permissions server-side, and return typed JSON errors.

---

## 1. Conventions

### Authentication & Session Context
- **Cookie:** `hostelops_session` (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 7-day TTL, HS256 JWT validated against `user_sessions` and `users.token_version`).
- **Role / Property Switching:** Users with multiple `role_assignments` switch active role context via `POST /api/auth/me` (`{ assignmentId }`).
- **Public Routes (No Session Cookie Required):**
  - `GET /api/health`
  - `GET /api/downloads/android` (redirects to `ANDROID_APK_URL` or streams `public/downloads/hostelops-android.apk`; `404 APK_NOT_PUBLISHED` otherwise)
  - `POST /api/auth/login`, `POST /api/auth/register`, `GET|POST /api/auth/verify-email`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, `GET|POST /api/auth/reset-password`
  - `GET|POST /api/onboarding/[token]` (scoped to a single resident onboarding token)
  - `GET|POST /api/staff/accept` (scoped to a single staff invitation token)
  - `POST /api/webhooks/gateway` (requires HMAC `X-Razorpay-Signature` or `X-Gateway-Signature`)
  - `GET|POST /api/webhooks/whatsapp` (Meta Cloud API webhook handshake & listener)

### Pagination
Operational list endpoints accept `?page=<number>&limit=<number>` (default `20`–`50`, capped at `100`; `/api/rooms` defaults to `200` up to `500`, and `/api/overview` `openInvoices` defaults to `100` up to `100`) and return a uniform `pagination` object (`openInvoicesPagination` on `/api/overview`):
```json
{
  "page": 1,
  "limit": 50,
  "total": 124,
  "totalPages": 3,
  "hasMore": true
}
```

### Standard Error Envelope
All errors serialize via `handleApiError` (`src/lib/errors.ts`):
```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```
Rate-limited (`429 RATE_LIMITED`) and locked (`429 ACCOUNT_LOCKED`) responses include a standard `Retry-After` HTTP header.

---

## 2. Endpoint Directory (67 Routes)

### 2.1 Health, Downloads & Authentication (`/api/health`, `/api/downloads/*`, `/api/auth/*`)
| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Runs `SELECT 1` DB readiness check (`200 ok` / `503 error`) |
| `GET` | `/api/downloads/android` | Public | Redirects (`302`) to `ANDROID_APK_URL` or downloads (`200`) `public/downloads/hostelops-android.apk`; returns `404 APK_NOT_PUBLISHED` when unpublished |
| `POST` | `/api/auth/register` | Public (Rate-limited) | Creates organization, subscription, first property, owner account & sends email verification |
| `GET`, `POST` | `/api/auth/verify-email` | Public (Rate-limited) | Verifies single-use 24h email token (`?token=` or JSON `{ token }`) |
| `POST` | `/api/auth/resend-verification` | Public (Rate-limited) | Reissues email verification token for unverified accounts (uses deployment-aware `resolveAppBaseUrl` for link origin) |
| `POST` | `/api/auth/forgot-password` | Public (Rate-limited) | Emails a single-use 2h signed password setup/reset link (`/reset-password?token=...`) to active staff, owners, residents, or guardians |
| `GET`, `POST` | `/api/auth/reset-password` | Public Token | `GET`: validates password setup token & account email; `POST`: updates `passwordHash`, marks email verified & invalidates old sessions |
| `POST` | `/api/auth/login` | Public (Rate-limited) | Authenticates email/password (5-attempt 15-min lockout), returns `{ ok, activeRole }` & sets cookie |
| `POST` | `/api/auth/logout` | Session | Revokes current session & clears cookie |
| `GET`, `POST` | `/api/auth/me` | Session | `GET`: returns `AuthContext`; `POST`: switches active `assignmentId` |

### 2.2 Properties, Rooms, Beds & Stays (`/api/properties/*`, `/api/rooms`, `/api/beds/*`, `/api/holds/*`, `/api/stays/*`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/properties` | Auth / `property:manage` | List paginated accessible properties with bed counts (`pagination`) or create a new property (quota-checked) |
| `PATCH`, `POST` | `/api/properties/[id]` | `property:manage` / `property:archive` | `PATCH`: update notice days, late fee, enabled modules, or request/consume `THRESHOLD_CHANGE` dual approval (`202` when pending); `POST`: archive property |
| `GET`, `POST` | `/api/rooms` | `bed:read` / `bed:manage` | Paginated rooms/beds/holds or create room + auto-generated beds |
| `POST` | `/api/beds/reserve` | `bed:allocate` | Atomic reservation hold on a vacant bed |
| `PATCH` | `/api/beds/[id]/status` | `bed:manage` | Transition non-occupied bed status (`VACANT`, `CLEANING`, `MAINTENANCE`, `ARCHIVED`) |
| `POST` | `/api/holds/[id]/cancel` | `bed:allocate` | Cancel an active reservation hold and restore bed to `VACANT` |
| `POST` | `/api/stays/checkin` | `bed:allocate` | Atomic resident check-in (converts hold or allocates vacant bed) |
| `POST` | `/api/stays/[id]/transfer` | `bed:transfer` | Atomic bed transfer with turnover task & zero-double-bill proration |

### 2.3 Residents, KYC Onboarding, Files & CSV Migration (`/api/residents/*`, `/api/onboarding/*`, `/api/documents/*`, `/api/files/*`, `/api/migration/*`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/residents` | `resident:read` / `resident:write` | Paginated resident directory (tokens stripped) + WhatsApp availability; `POST`: create/resume resident with Mobile + Email + WhatsApp/Email onboarding dispatch (`emailDispatch`, `whatsappDispatch`) |
| `POST` | `/api/residents/[id]/onboarding-link` | `resident:write` | Rotate `ONB-*` token and optionally dispatch WhatsApp invite (`409` if `VERIFIED`) |
| `GET` | `/api/residents/[id]/ledger` | `ledger:read` or self `RESIDENT` | Resident receivable & deposit ledger summary (`onboardingToken` stripped) with paginated `entries` (`pagination`) |
| `POST` | `/api/residents/[id]/documents` | `resident:write` or self `RESIDENT` | Multipart upload of resident KYC document (magic-byte + 5 MB validated) |
| `GET`, `POST` | `/api/onboarding/[token]` | Public Token | `GET`: resume onboarding details; `POST`: save profile/password/agreement or upload KYC doc (`multipart/form-data`) |
| `POST` | `/api/residents/[id]/verify` | `resident:documents:verify` | Directly approve (`VERIFIED`, even without an uploaded file) or request changes (`REJECTED` with reason) on resident KYC |
| `POST` | `/api/documents/[id]/review` | `resident:documents:verify` | Approve (`VERIFIED`) or reject (`REJECTED` with reason) a KYC document |
| `GET` | `/api/files/[id]` | `resident:documents:read` or self `RESIDENT` | Authorized private document download (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`) |
| `GET` | `/api/migration/template` | Auth | Download RFC-4180 CSV spreadsheet template |
| `POST` | `/api/migration/dry-run` | `migration:run` | Validate CSV rows & opening balances with 0 database writes |
| `POST` | `/api/migration/commit` | `migration:run` | Idempotent spreadsheet import with opening receivables/deposits |

### 2.4 Finance, Invoices, Payments, Expenses & Approvals (`/api/invoices/*`, `/api/payments/*`, `/api/expenses`, `/api/approvals`, `/api/reports/finance`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/invoices` | `invoice:read` (or self) / `invoice:generate` | List paginated invoices or generate billing cycle (with late fees, signed WhatsApp/Email PDF view & download links) |
| `POST` | `/api/invoices/[id]/adjust` | `ledger:adjust` | Credit/debit adjustment note (requires maker-checker approval above threshold) |
| `GET` | `/api/invoices/[id]/pdf` | `invoice:read`, self `RESIDENT`, or signed `?token=` | View (`?view=1` / `?disposition=inline`) or download PDF invoice (`pdf-lib`, 30d scoped JWT token supported) |
| `GET`, `POST` | `/api/payments` | `payment:read` (or self) / `payment:record` | List payments + gateway capabilities; `POST`: create `ONLINE_GATEWAY_ORDER` (Razorpay/UPI QR/Sandbox) or record `OFFLINE_OR_PROOF` + WhatsApp/Email receipt PDF links |
| `POST` | `/api/payments/[id]/verify` | `payment:verify` | Approve/reject `PENDING_VERIFICATION` UTR/bank proof + WhatsApp & Email receipt PDF links on `APPROVE` |
| `POST` | `/api/payments/[id]/reverse` | `payment:reverse` | Reverse a `SUCCEEDED` payment, recalculate invoice status & sync open checkout deposits |
| `GET` | `/api/payments/[id]/receipt` | `payment:read`, self `RESIDENT`, or signed `?token=` | View (`?view=1` / `?disposition=inline`) or download PDF receipt (`RCPT-YYYYMM-NNNN`, 30d scoped JWT token supported) |
| `POST` | `/api/payments/sandbox-confirm` | Sandbox mode only (`RESIDENT` owner or `payment:record`) | Sign and replay simulated gateway webhook + trigger WhatsApp receipt |
| `GET`, `POST` | `/api/expenses` | `finance:report` / `expense:manage` | List paginated operating expenses or record an expense (`202 pendingApproval` with single-use `EXPENSE` maker-checker request above property threshold unless `approvalRequestId` supplied) |
| `GET`, `POST` | `/api/approvals` | `finance:report` / `finance:approve_maker_checker` | List paginated approval queue or `APPROVED`/`REJECTED` a maker-checker request (`REFUND`, `DISCOUNT`, `EXPENSE`, `THRESHOLD_CHANGE`) |
| `GET` | `/api/reports/finance` | `finance:report` (`export:read` for `csv`/`xlsx`/`pdf`) | Accrual & cash finance report (`?format=json\|csv\|xlsx\|pdf`) with deposit liability separation |

### 2.5 Checkout, Inspections & Housekeeping (`/api/checkouts/*`, `/api/deductions/*`, `/api/inspections`, `/api/housekeeping`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/checkouts` | `resident:read` (or self) / `checkout:initiate` | List paginated notices, inspections, deductions & refunds; `POST`: submit move-out notice |
| `POST` | `/api/checkouts/[id]/deductions` | `checkout:deduct` | Propose deposit deduction (within deposit held limit) |
| `POST` | `/api/checkouts/[id]/settle` | `checkout:refund` | Physical exit & refund settlement (blocked if `PROPOSED`/`DISPUTED` deductions remain; maker-checker guarded) |
| `POST` | `/api/deductions/[id]` | `RESIDENT` (`ACKNOWLEDGE`/`DISPUTE`) or `checkout:deduct` (`RESOLVE`) | Resident deduction acknowledgement/dispute or staff dispute resolution |
| `POST` | `/api/inspections` | `checkout:inspect` | Record `MOVE_IN` or `MOVE_OUT` room condition checklist |
| `GET`, `POST` | `/api/housekeeping` | `housekeeping:manage` | List or complete/update room turnover cleaning tasks |

### 2.6 Campus Operations, Maintenance, Portals & Safeguarding (`/api/tickets/*`, `/api/utilities`, `/api/attendance`, `/api/leave-passes/*`, `/api/gate/verify`, `/api/visitors`, `/api/mess`, `/api/health-safeguarding`, `/api/portal`, `/api/guardians`, `/api/overview`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/tickets` | `ticket:read_all` / `ticket:read_assigned` / self / `ticket:create` | Paginated tickets & scoped `ticketEvents`; `POST`: create ticket (`EMERGENCY` routes in-app + email alerts to managers) |
| `POST` | `/api/tickets/[id]/transition` | `ticket:manage` or `RESIDENT` (`CLOSED`/`REOPENED` on `RESOLVED`) | Transition ticket state & trigger WhatsApp + email portal-link updates (`ASSIGNED`/`IN_PROGRESS`/`RESOLVED`) |
| `GET`, `POST` | `/api/utilities` | `utility:manage` | List meter readings or record reading + day-weighted split billing |
| `GET`, `POST` | `/api/attendance` | `attendance:manage` | List roll-call sessions & marks or mark attendance (auto-excludes `APPROVED_LEAVE`) |
| `GET`, `POST` | `/api/leave-passes` | `leave:apply`, `leave:approve_warden`, `guardian:ward_read`, `gate:verify` | List or apply for leave/QR gate pass |
| `POST` | `/api/leave-passes/[id]/decide` | `leave:approve_guardian` or `leave:approve_warden` | Guardian or Warden approve/reject/revoke + WhatsApp gate pass notification |
| `POST` | `/api/gate/verify` | `gate:verify` | Scan single-use QR gate pass for `EXIT` or `RETURN` |
| `GET`, `POST` | `/api/visitors` | `visitor:manage` | List or record/check-in/check-out/deny visitors |
| `GET`, `POST` | `/api/mess` | `mess:manage` / `mess:opt` | List paginated meal subscriptions (`pagination`) + recent opt logs or toggle meal opt-in/out & allergies |
| `GET`, `POST` | `/api/health-safeguarding` | `health_safeguarding:read` / `write` | Isolated medical & safeguarding cases (audited in `sensitive_access_audit_logs`) |
| `GET` | `/api/portal` | `RESIDENT` | Aggregated resident self-service payload (ledger, invoices, payments, docs, tickets, passes, checkouts, deductions, announcements) |
| `GET`, `POST` | `/api/guardians` | `PARENT_GUARDIAN` / `staff:manage` or `resident:write` | List paginated permitted wards (minor or `adultConsentGranted`) / links or link/revoke guardian |
| `GET` | `/api/overview` | `overview:read` (search requires `resident:read`/`bed:read`/`payment:read`) | Command Center KPIs, paginated `openInvoices` (`openInvoicesPagination`), or `?q=` scoped global search |

### 2.7 Communications, Webhooks, Cron, Staff & Platform (`/api/communications`, `/api/webhooks/*`, `/api/cron/*`, `/api/staff/*`, `/api/platform`)
| Method | Path | Permission / Scope | Purpose |
| --- | --- | --- | --- |
| `GET`, `POST` | `/api/communications` | Auth / `announcement:manage`, `invoice:generate`, `org:manage`, `resident:write` | `GET`: notices, scoped outbox & WhatsApp status; `POST`: `PUBLISH_ANNOUNCEMENT` (returns `whatsappStats` & `emailStats`), `DISPATCH_BULK_RENT_REMINDERS`, `DISPATCH_OVERDUE_REMINDERS`, `LINK_WHATSAPP`, `SEND_DIRECT_WHATSAPP` |
| `POST` | `/api/webhooks/gateway` | Signature-verified (`X-Razorpay-Signature` / `X-Gateway-Signature`) | Reconcile captured/failed/reversed gateway payments + send WhatsApp receipt |
| `GET`, `POST` | `/api/webhooks/whatsapp` | Meta Webhook (`WHATSAPP_WEBHOOK_VERIFY_TOKEN` / `X-Hub-Signature-256`) | `GET`: verification handshake; `POST`: sync `sent`/`delivered`/`read`/`failed` statuses & process inbound `STOP`/`START` opt-out |
| `GET`, `POST` | `/api/cron/rent-reminders` | `CRON_SECRET` Bearer / `x-cron-secret` | Automated multi-organization scheduled bulk rent due reminders (`?scope=ALL_UNPAID\|OVERDUE_ONLY&includeEmail=true`) |
| `GET`, `POST`, `DELETE` | `/api/staff` | `staff:manage` | List staff/invites/audit log (`token` hidden); `POST`: invite staff & email `/invite/[token]` password setup link (`emailDispatch`); `DELETE`: revoke pending invite (`?inviteId=`) |
| `GET`, `POST` | `/api/staff/accept` | Public Invite Token | `GET`: preview org/role/property; `POST`: set password, accept invite & auto-sign in |
| `POST` | `/api/staff/[assignmentId]/revoke` | `staff:manage` | Deactivate assignment & immediately revoke all active user sessions (`tokenVersion++`) |
| `GET`, `POST` | `/api/platform` | `PLATFORM_SUPER_ADMIN`, `SUPPORT_OPERATOR`, `HOSTEL_OWNER`, `INSTITUTION_ADMIN`, `HOSTEL_ADMIN` | View paginated plans, grants & support cases (`pagination`); `POST`: update subscription, manage time-limited support grants, or raise support case |
