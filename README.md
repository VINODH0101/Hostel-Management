# HostelOps — Residential & Campus Accommodation Platform

Full-stack **Next.js (App Router)** frontend and backend application built end-to-end from [hostel-management-prd.md](./hostel-management-prd.md).

## Tech Stack
- **Frontend & Backend:** Next.js 16 (App Router, TypeScript strict, Route Handlers)
- **Styling & UI:** Tailwind CSS v4 + Radix UI / shadcn-style accessible components (`WCAG 2.2 AA` focus/contrast/icon+label badges, `320px`+ responsive, Light/Dark theme)
- **Database & ORM:** PostgreSQL via Drizzle ORM (`drizzle-orm/node-postgres` in production + `@electric-sql/pglite` embedded PostgreSQL for zero-setup local dev & isolated testing)
- **Documents & Exports:** `pdf-lib` (invoices, receipts, finance reports), `exceljs` (`.xlsx`), `papaparse` (RFC-4180 CSV), `qrcode` (QR gate passes)
- **Testing:** Vitest (unit + concurrent Postgres integration suites) & Playwright (multi-role E2E browser journeys)

## Implemented Scope
- **Phase 1 Core (`FR-01` – `FR-17`):** Multi-property setup & configurable modes (`PG`, `PRIVATE_HOSTEL`, `CO_LIVING`, `COLLEGE_HOSTEL`, `SCHOOL_BOARDING`), Room & Bed inventory (physical vs sellable capacity), atomic bed reservations/check-ins/transfers, resumable resident KYC onboarding, guided bulk CSV migration (dry-run + idempotent commit + provenance), recurring billing & proration, signed HMAC gateway webhook + UTR proof queue, append-only ledger separating security deposit liabilities from revenue, checkout notice/inspection/disputes/maker-checker deposit refund, expenses & P&L reports, emergency maintenance routing, deduplicated reminders, staff RBAC + instant session revocation, resident self-service portal, command center, and platform subscriptions/support grants.
- **Coupled Operational & Institutional Modules (`FR-18` – `FR-29`, `FR-32`):** Housekeeping turnover blocking bed release until cleaned, move-in/out inspections, utility meter reset validation & fair occupancy split, roll-call attendance excluding approved leaves, minor/guardian leave approval chains & single-use QR gate passes, visitor gate desk, mess allergy instructions, and isolated Medical/Safeguarding records (`HOSTEL_OWNER` denied; reads audited to `SensitiveAccessAuditLog`).

## Quick Local Setup
```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```
Open `http://localhost:3000/login` to use the **One-Click Role Evaluation Launcher** (password for all demo users: `Demo@1234`).

### Optional Local PostgreSQL via Docker
```bash
docker compose up -d
# Set DATABASE_URL="postgresql://hostel:hostel_dev_password@localhost:5432/hostel_ops" in .env
npm run db:migrate
npm run db:seed
```

## Verification Commands
```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Vercel + Neon/Supabase Live Deployment
See the complete step-by-step guide in [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).

Quick summary:
1. Create a hosted PostgreSQL database (Neon or Supabase) and copy both the pooled URL (for Vercel) and the direct URL (for migrations).
2. Set `DATABASE_URL`, `AUTH_SECRET`, `GATEWAY_WEBHOOK_SECRET`, and `NEXT_PUBLIC_APP_URL` in Vercel.
3. Run `npm run db:migrate` against the production database from your machine, then optionally `npm run db:seed` for demo data.
4. Import the GitHub repository into Vercel and deploy. The build command is `npm run build`.

> Document uploads use local disk storage. Vercel's filesystem is temporary, so connect persistent object storage before using resident document uploads in production.
