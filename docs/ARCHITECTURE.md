# Architecture & Phase Contract — Hostel & Accommodation Management Platform

## 1. Overview
This application is built end-to-end on **Next.js (App Router)** for both frontend UI and backend APIs/Server Actions, backed by **PostgreSQL** via **Drizzle ORM** (supporting both standard PostgreSQL via `node-postgres` and zero-setup local WASM PostgreSQL via `@electric-sql/pglite` for local dev/testing).

Reference specification: [hostel-management-prd.md](../hostel-management-prd.md).

### Runtime stack
- **Framework:** Next.js 16 App Router (React 19, TypeScript strict), Route Handlers under `src/app/api`.
- **UI:** Tailwind CSS v4 + Radix UI primitives (shadcn-style local components), Lucide icons.
- **Data:** PostgreSQL + Drizzle ORM; `@electric-sql/pglite` embedded fallback for local/test.
- **Validation:** Zod schemas (defined inline in route handlers; environment validated in `lib/env.ts`).
- **Documents & exports:** `pdf-lib` (invoices, receipts, reports), `exceljs` (`.xlsx`), `papaparse` (CSV), `qrcode` (gate passes).
- **Testing:** Vitest (unit + integration against an in-memory migrated PGlite database) and Playwright (multi-role smoke journey).

## 2. Directory Structure
```text
src/
  app/
    layout.tsx               # Root layout: fonts, toast provider, pre-paint theme bootstrap
    globals.css              # Tailwind v4 import, light/dark tokens, shared keyframes
    page.tsx                 # Public marketing landing page
    login/                   # Sign-in form + one-click role demo launcher
    register/               # Organization + first property registration
    invite/[token]/          # Staff invitation acceptance (public link)
    onboarding/[token]/      # Resumable resident KYC onboarding (public link)
    (dashboard)/             # Authenticated workspace shell (force-dynamic)
      layout.tsx             # requireShellContext() -> AppShell (redirects to /login)
      overview/              # Command center (FR-16)
      properties/            # Multi-property, buildings, floors, policies (FR-01)
      rooms/                 # Interactive bed occupancy board & transfers (FR-02, FR-03)
      residents/             # Directory, onboarding, documents, bulk CSV migration (FR-04..06)
      finance/               # Billing cycles, invoices, payments, ledger, expenses, reports (FR-07..11, FR-32)
      checkout/              # Notice, inspection, deductions, disputes, refund settlement (FR-10, FR-26, FR-27)
      maintenance/           # Complaints, emergency triage, SLA tracking (FR-12)
      communications/        # Announcements & scheduled reminder outbox (FR-13)
      operations/            # Mode-gated attendance, leave/QR passes, gate visitors, mess, utilities
      staff/                 # Staff invites, scoped roles, session revocation, audit logs (FR-14)
      portal/                # Resident mobile-first self-service portal (FR-15)
      guardian/              # Verified parent/guardian portal (FR-22)
      platform/              # Platform Super Admin plans, quotas & audited support grants (FR-17)
    api/                     # Scoped REST endpoints (see §7)
  components/
    layout/                  # AppShell (sidebar/header/search/mobile nav), ThemeToggle
    ui/                      # Accessible primitives: button, card, dialog, table, tabs, toast, ...
                             # Domain primitives: page-header, stat-card, empty-state,
                             # auth-loader, password-input, skeleton, occupancy-ring, reason-dialog
    landing/                 # hero-preview interactive demo widget
    status-badge.tsx         # Icon + label bed/status badges
    gate-pass-qr.tsx         # QR rendering for single-use gate passes
  db/
    schema/                  # enums.ts, tenancy.ts, accommodation.ts, finance.ts, operations.ts, index.ts
    index.ts                 # Dual-driver connection, singleton Proxy, in-memory PGlite helper
    migrate.ts               # Programmatic migration runner (used by CLI + tests)
    seed.ts                  # Deterministic multi-property demo seed
  lib/
    auth/                    # session.ts (JWT cookie, DB sessions, revocation), server-helpers.ts
    rbac/                    # 15-role permission matrix, scope guards, clinical isolation
    money/                   # Integer paise math, INR formatting, proration & rounding
    date/                    # Timezone-aware date/date-time formatting helpers
    audit/                   # Immutable audit log & sensitive medical/safeguarding writers
    services/                # Transactional domain logic (see §6)
    env.ts                   # Zod-validated environment configuration
    errors.ts                # Typed AppError hierarchy + unified API error serializer
    utils.ts                 # cn(), status-label formatting, shared helpers
tests/
  *.test.ts                  # Unit + concurrency/integration suites
  e2e/smoke.spec.ts          # Playwright multi-role smoke journey
  helpers/test-db.ts         # In-memory PGlite + migrations + fake AuthContext
drizzle/                     # Generated SQL migration + snapshot/journal
docs/                        # Architecture, deployment, phase checklist
```

Root configuration: `next.config.ts` (PGlite/bcrypt externalized, Tailwind Turbopack loader), `drizzle.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.mjs`, `docker-compose.yml` (optional Postgres 16), `vercel.json`.

## 3. Rendering & Request Flow
- The dashboard layout is a **Server Component** using `requireShellContext()`: it resolves the session, loads organization/subscription/property scope, and redirects unauthenticated users to `/login`. `export const dynamic = "force-dynamic"` keeps per-session shell data out of shared caches.
- `AppShell` is a **Client Component** that renders role-filtered navigation, property/role switching, global search (`/api/overview?q=`), the theme toggle, mobile drawer, and bottom quick nav.
- Operational pages are client components with explicit `loading` / `error` / `empty` states. They call scoped JSON route handlers and re-fetch on property/role changes.
- Route handlers are the authorization boundary: they resolve the session, check permissions and organization/property scope, then delegate to `lib/services` inside transactions.
- There is **no `middleware.ts`/proxy layer**; enforcement lives in server helpers and each route handler (deny-by-default).

## 4. Authentication & Authorization
- **Credentials:** bcrypt (`bcryptjs`, cost 10) hashes in `users.passwordHash`.
- **Session cookie:** `hostelops_session` containing a `jose` HS256 JWT (`sessionId`, `userId`, `tokenVersion`) with a 7-day TTL. A matching `userSessions` row records role assignment, user agent, expiry, and revocation.
- **Every request resolution** (`resolveAuthFromToken`) verifies: JWT signature, unrevoked/unexpired session row, active user, `tokenVersion` equality against both user and session, and at least one active role assignment.
- **Roles:** users hold one or more `roleAssignments` (organization- and/or property-scoped). The active assignment is stored on the session; switching roles updates `activeRoleAssignmentId`.
- **Support access:** `PLATFORM_SUPER_ADMIN` / `SUPPORT_OPERATOR` gain organization context only through unexpired, unrevoked `supportAccessGrants`.
- **Instant revocation:** `revokeAllUserSessions()` increments `users.tokenVersion` and marks all sessions revoked, invalidating every outstanding JWT.
- **Permission checks:** `requirePermission(ctx, permission, scope)` enforces the 15-role permission map plus organization/property scope. `HOSTEL_OWNER` is intentionally denied `health_safeguarding:*`; sensitive reads are written to `sensitiveAccessAuditLogs`.

## 5. Data Model
Drizzle schema is split into four domain modules (`src/db/schema`), totalling **47 tables** and **22 PostgreSQL enums**:

- **tenancy:** organizations, organizationSubscriptions, properties, buildings, floors, users, userSessions, roleAssignments, staffInvitations, supportAccessGrants, auditLogs, sensitiveAccessAuditLogs.
- **accommodation:** roomTypes, rooms, beds, residents, residentDocuments, reservationHolds, stays, migrationBatches.
- **finance:** invoices, invoiceLineItems, ledgerEntries, payments, paymentAllocations, gatewaySettlements, expenses, approvalRequests, checkoutNotices, roomInspections, depositDeductions, refundTransactions, housekeepingTasks.
- **operations:** maintenanceTickets, ticketEvents, announcements, notificationOutbox, utilityMeterReadings, guardianLinks, leavePasses, attendanceSessions, attendanceMarks, visitorLogs, messSubscriptions, messOptLogs, healthSafeguardingCases, supportCases.

Integrity is enforced in the schema with partial unique indexes: one active hold per bed, one active stay per bed, one active stay per resident, unique invoice per stay/cycle, unique payment/refund idempotency keys, unique migration batch keys, and unique room/bed codes per property.

## 6. Domain Services (`src/lib/services`)
- **beds.ts** — room/bed creation, occupancy summary, hold expiry, atomic reserve/cancel, check-in, transfer, status changes.
- **finance.ts** — recurring billing generation, ledger adjustments, confirmed payment recording, offline proof verification, HMAC gateway webhook order/processing, resident ledger summary, financial reports, expenses.
- **checkout.ts** — checkout notice, inspection, deductions, disputes/resolution, maker-checker approval, physical exit + refund settlement, housekeeping turnover.
- **operations.ts** — maintenance ticket creation/transitions, announcements + notification outbox, reminder dispatch, utility meter split billing, command-center snapshot.
- **institutional.ts** — guardian linking/revocation, leave-pass apply/approve, single-use QR gate verification, roll-call attendance, visitor logging, mess opt-in/out, health/safeguarding records.
- **residents.ts** — resumable onboarding, token resume, private uploads, document attach/review/read authorization.
- **organization.ts** — org+owner registration, bed quota enforcement, property hierarchy creation/archival, staff invite/accept/revoke, support grants, subscription updates.
- **migration.ts** — CSV parsing, dry-run validation, idempotent commit with provenance.
- **exports.ts** — CSV, Excel, invoice PDF, receipt PDF, and report PDF generation.

## 7. API Surface
All handlers live under `src/app/api` and return JSON unless they stream a document/export.

- **Auth & session:** `auth/login`, `auth/logout`, `auth/me` (GET context, POST role switch), `auth/register`.
- **Inventory & residents:** `properties`, `properties/[id]`, `rooms`, `beds/reserve`, `beds/[id]/status`, `holds/[id]/cancel`, `stays/checkin`, `stays/[id]/transfer`, `residents`, `residents/[id]/ledger`, `residents/[id]/documents`, `documents/[id]/review`, `files/[id]`.
- **Onboarding & migration:** `onboarding/[token]`, `migration/dry-run`, `migration/commit`, `migration/template`.
- **Finance:** `invoices`, `invoices/[id]/adjust`, `invoices/[id]/pdf`, `payments`, `payments/[id]/verify`, `payments/[id]/receipt`, `payments/sandbox-confirm`, `expenses`, `approvals`, `reports/finance`.
- **Checkout & housekeeping:** `checkouts`, `checkouts/[id]/deductions`, `checkouts/[id]/settle`, `deductions/[id]`, `inspections`, `housekeeping`.
- **Operations:** `tickets`, `tickets/[id]/transition`, `communications`, `utilities`, `attendance`, `leave-passes`, `leave-passes/[id]/decide`, `gate/verify`, `visitors`, `mess`, `health-safeguarding`.
- **Staff & platform:** `staff`, `staff/accept`, `staff/[assignmentId]/revoke`, `platform`, `guardians`, `overview`, `portal`.
- **Integrations & health:** `webhooks/gateway` (HMAC-signed), `health`.

### Error contract
`handleApiError` serializes errors as `{ error: { code, message, details? } }` with typed statuses: `401` unauthorized, `403` forbidden, `402` quota exceeded, `404` not found, `409` conflict (including PostgreSQL `23505` unique violations), `422` Zod validation, `500` unexpected. Client pages surface `error.message` inline and via toasts.

## 8. UI System & Theming
- **Design tokens:** `globals.css` defines semantic CSS variables (`--background`, `--primary`, status colors) mapped through Tailwind v4 `@theme inline`; `.dark` overrides provide the dark palette.
- **Theme handling:** a pre-paint inline script in `app/layout.tsx` applies the stored/system theme before first paint (no light flash). `ThemeToggle` keeps `localStorage`, the `.dark` class, `color-scheme`, and OS theme changes in sync.
- **Reusable primitives:** `components/ui` provides accessible buttons (with loading state), cards, dialogs, tables, tabs, inputs, selects, badges, alerts, toasts (`aria-live`), skeletons, empty states, page headers, stat cards, password input with visibility toggle, and the full-screen `AuthLoader` used during sign-in/sign-up/demo launches.
- **Shared conventions:** `PageHeader` unifies page titles/actions; `StatCard` supports whole-card navigation; status badges pair icon + label for WCAG AA; focus rings, reduced-motion fallbacks, and a skip-to-content link are global.
- **Responsive shell:** desktop sidebar with grouped navigation and user summary; mobile drawer with scroll lock + animated entry; mobile bottom nav with a "More" entry and safe-area padding.
- **Feedback:** every data view has loading skeletons, destructive/success alerts, and empty states with a next action.

## 9. Money, Dates & Audit
- All money is integer **paise** (`₹1.00 = 100`); `lib/money` owns formatting, proration, and rounding.
- `lib/date` centralizes India-locale date/date-time formatting to avoid drift between server and client.
- `lib/audit` writes immutable audit entries for privileged actions and a separate sensitive-access log for medical/safeguarding reads.

## 10. Environment, Database & Deployment
Validated in `lib/env.ts` with Zod:

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `DATABASE_URL` | `pglite://./.pglite` | `pglite://` uses embedded storage; `postgresql://` uses `pg` pool (max 10) |
| `AUTH_SECRET` | dev value | Min 16 chars; production rejects values starting with `dev-` |
| `GATEWAY_WEBHOOK_SECRET` | dev value | Min 12 chars; verifies signed gateway callbacks |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL |
| `UPLOAD_DIR` | `./.uploads` | Local document storage; not durable on Vercel |

- **Local:** `npm run db:migrate` + `npm run db:seed`; optional Postgres via `docker compose up -d` (`postgres:16-alpine`).
- **Migrations:** Drizzle Kit generates `drizzle/`; `src/db/migrate.ts` applies them programmatically (including in-memory test DBs).
- **Deployment:** `vercel.json` declares Next.js; hosted Postgres (Neon/Supabase) recommended. Resident document uploads require persistent object storage in production.

## 11. Testing & Quality Gates
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`.
- Unit/integration suites cover money/date math, RBAC + tenancy isolation, bed concurrency, finance/migration/checkout, and institutional workflows.
- Tests build a migrated **in-memory PGlite** database via `createMigratedTestDb()` and inject fake `AuthContext`s.

## 12. Non-Negotiable Invariants
1. **Integer Paise Currency:** Every monetary value is stored in `bigint`/`integer` paise (`₹1.00 = 100`). No floating-point calculations.
2. **Deposit Liability Separation:** Security deposits are posted to liability accounts and never included in operating revenue or P&L income.
3. **Atomic Bed Integrity:** PostgreSQL partial unique indexes and serializable/row-locked transactions prevent overlapping active stays or double-booked holds.
4. **Immutable Issued Invoices & Append-Only Ledger:** Issued invoices cannot be mutated; adjustments create new credit/debit ledger entries.
5. **Idempotent Mutations:** CSV imports, recurring billing runs, payment webhooks, refund payouts, and reminder dispatches enforce idempotency keys.
6. **Deny-by-Default Server Authorization:** Every API route and server action verifies `session.tokenVersion`, organization/property scope, role permissions, and clinical isolation (`HOSTEL_OWNER` cannot read medical/safeguarding notes without explicit clinical role).
