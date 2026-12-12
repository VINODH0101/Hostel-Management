# HostelOps — Residential & Campus Accommodation Platform

Full-stack **Next.js (App Router)** application built end-to-end from [hostel-management-prd.md](./hostel-management-prd.md), covering hostel/PG operations, billing, deposits, resident self-service, and campus safety.

- [Architecture & Phase Contract](./docs/ARCHITECTURE.md)
- [Deployment Guide](./docs/DEPLOYMENT.md)
- [Phase Checklist](./docs/PHASE-CHECKLIST.md)

## Tech Stack
- **Frontend & Backend:** Next.js 16 (App Router, TypeScript strict, Route Handlers)
- **Styling & UI:** Tailwind CSS v4 + Radix UI / shadcn-style accessible components (`WCAG 2.2 AA` focus/contrast, icon + label status badges, `320px`+ responsive, light/dark theme)
- **Database & ORM:** PostgreSQL via Drizzle ORM (`drizzle-orm/node-postgres` in production + `@electric-sql/pglite` embedded PostgreSQL for zero-setup local dev and isolated tests)
- **Validation:** Zod (inline schemas in route handlers; environment validated at startup)
- **Documents & Exports:** `pdf-lib` (invoices, receipts, finance reports), `exceljs` (`.xlsx`), `papaparse` (RFC-4180 CSV), `qrcode` (QR gate passes)
- **Testing:** Vitest (unit + integration against a migrated in-memory PGlite DB) and Playwright (multi-role E2E smoke journey)

## Implemented Scope
- **Phase 1 Core (`FR-01` – `FR-17`):** Multi-property setup & configurable modes (`PG`, `PRIVATE_HOSTEL`, `CO_LIVING`, `COLLEGE_HOSTEL`, `SCHOOL_BOARDING`), room & bed inventory (physical vs sellable capacity), atomic bed reservations/check-ins/transfers, resumable resident KYC onboarding, guided bulk CSV migration (dry-run + idempotent commit + provenance), recurring billing & proration, signed HMAC gateway webhook + UTR proof queue, append-only ledger separating security-deposit liabilities from revenue, checkout notice/inspection/disputes/maker-checker refunds, expenses & P&L reports, emergency maintenance routing, deduplicated reminders, staff RBAC + instant session revocation, resident self-service portal, command center, and platform subscriptions/support grants.
- **Coupled Operational & Institutional Modules (`FR-18` – `FR-29`, `FR-32`):** Housekeeping turnover blocking bed release until cleaned, move-in/out inspections, utility meter reset validation & fair occupancy split, roll-call attendance excluding approved leaves, minor/guardian leave approval chains & single-use QR gate passes, visitor gate desk, mess allergy instructions, and isolated Medical/Safeguarding records (`HOSTEL_OWNER` denied; reads audited to `SensitiveAccessAuditLog`).

## UI & UX Highlights
- **Role-aware app shell:** desktop sidebar with grouped navigation and role switcher, animated mobile drawer with scroll lock, and a mobile bottom nav with a “More” entry.
- **Global command search:** debounced resident/bed/receipt lookup with loading state, grouped results, clear button, outside-click dismissal, and `Ctrl/⌘ + K` focus shortcut.
- **Light/dark theme:** pre-paint bootstrap prevents theme flash on reload; the toggle also follows OS preference changes.
- **Auth feedback:** branded full-screen loader during sign-in, organization registration, and one-click demo launches; password visibility toggle and correct `autocomplete` hints.
- **Consistent workspace UI:** shared `PageHeader`, clickable `StatCard`s with hover lift, unified loading/empty/error states, and toast notifications.
- **Accessibility:** skip-to-content link, visible focus rings, `aria-live` toasts, semantic status badges, reduced-motion fallbacks, and balanced heading wrapping.

## Quick Local Setup
```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open `http://localhost:3000/login` to use the **One-Click Role Evaluation Launcher** (password for all demo users: `Demo@1234`). The launcher covers owner/admin, finance, warden, security, maintenance, housekeeping, mess, medical, resident, and guardian roles.

### Optional Local PostgreSQL via Docker
```bash
docker compose up -d
# Set DATABASE_URL="postgresql://hostel:hostel_dev_password@localhost:5432/hostel_ops" in .env
npm run db:migrate
npm run db:seed
```

### Environment Variables
Copy values from [`.env.example`](./.env.example). Defaults are validated at startup by `src/lib/env.ts`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `pglite://./.pglite` | `pglite://` embedded storage or `postgresql://` pooled connection |
| `AUTH_SECRET` | dev-only value | JWT signing secret; production rejects `dev-` prefixes |
| `GATEWAY_WEBHOOK_SECRET` | dev-only value | HMAC verification for gateway callbacks |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Public base URL |
| `UPLOAD_DIR` | `./.uploads` | Local resident-document storage |

## Project Structure (summary)
```text
src/
  app/            # Public pages, (dashboard) workspace, API route handlers
  components/     # App shell, UI primitives, landing widget, domain badges/QR
  db/             # Drizzle schema, dual-driver connection, migrations, seed
  lib/            # Auth, RBAC, money, dates, audit, domain services, env, errors
tests/            # Vitest suites + Playwright E2E
drizzle/          # Generated SQL migrations
docs/             # Architecture, deployment, phase checklist
```
See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full route/API/data-model breakdown.

## Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
```

