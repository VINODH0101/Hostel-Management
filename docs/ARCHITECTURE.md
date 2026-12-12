# Architecture & Phase Contract — Hostel & Accommodation Management Platform

## 1. Overview
This application is built end-to-end on **Next.js (App Router)** for both frontend UI and backend APIs/Server Actions, backed by **PostgreSQL** via **Drizzle ORM** (supporting both standard PostgreSQL via `node-postgres` and zero-setup local WASM PostgreSQL via `@electric-sql/pglite` for local dev/testing).

Reference specification: [hostel-management-prd.md](../hostel-management-prd.md).

## 2. Directory Structure
```text
src/
  app/
    (public)/              # Landing, login, resident onboarding invite links
    (dashboard)/           # Authenticated workspace shell (role- & mode-aware)
      overview/            # Command center (FR-16)
      properties/          # Multi-property, buildings, floors, policies (FR-01)
      rooms/               # Interactive bed occupancy board & transfers (FR-02, FR-03)
      residents/           # Directory, onboarding, documents, bulk CSV migration (FR-04, FR-05, FR-06)
      finance/             # Billing cycles, invoices, payments, ledger, expenses, reports (FR-07..11, FR-32)
      checkout/            # Notice, inspection, deductions, disputes, refund settlement (FR-10, FR-26, FR-27)
      maintenance/         # Complaints, emergency triage, SLA tracking (FR-12)
      communications/      # Announcements & scheduled reminder outbox (FR-13)
      operations/          # Property-mode optional Phase 2 modules: attendance, leave/QR pass, gate visitors, mess, utilities
      staff/               # Staff invites, scoped roles, session revocation, audit logs (FR-14)
      portal/              # Resident mobile-first self-service portal (FR-15)
      guardian/            # Verified parent/guardian portal (FR-22)
      platform/            # Platform Super Admin plans, quotas & audited support grants (FR-17)
      settings/            # Profile, active role/property switcher, mode & policy config
    api/                   # Scoped REST endpoints, webhooks, file downloads, exports, health
  db/
    schema/                # Normalized Drizzle pg-core tables & partial unique indexes
    index.ts               # Dual-driver Postgres / PGlite connection + transactional helper
    seed.ts                # Deterministic multi-property demo seed
  lib/
    auth/                  # Session signing, DB tokenVersion verification, instant revocation
    rbac/                  # 15-role permission matrix, property & record scope guards, sensitive access audit
    money/                 # Integer paise math, INR formatting, proration & rounding utilities
    audit/                 # Immutable audit log & sensitive medical/safeguarding audit writers
    validation/            # Shared Zod schemas for forms and APIs
    services/              # Pure domain & transactional business logic (beds, billing, ledger, checkout, csv)
```

## 3. Non-Negotiable Invariants
1. **Integer Paise Currency:** Every monetary value is stored in `bigint`/`integer` paise (`₹1.00 = 100`). No floating-point calculations.
2. **Deposit Liability Separation:** Security deposits are posted to liability accounts and never included in operating revenue or P&L income.
3. **Atomic Bed Integrity:** PostgreSQL partial unique indexes and serializable/row-locked transactions prevent overlapping active stays or double-booked holds.
4. **Immutable Issued Invoices & Append-Only Ledger:** Issued invoices cannot be mutated; adjustments create new credit/debit ledger entries.
5. **Idempotent Mutations:** CSV imports, recurring billing runs, payment webhooks, refund payouts, and reminder dispatches enforce idempotency keys.
6. **Deny-by-Default Server Authorization:** Every API route and server action verifies `session.tokenVersion`, organization/property scope, role permissions, and clinical isolation (`HOSTEL_OWNER` cannot read medical/safeguarding notes without explicit clinical role).
