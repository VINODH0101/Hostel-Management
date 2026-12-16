# HostelOps SaaS Product & Operations Guide

**HostelOps** is a multi-tenant, multi-property SaaS platform for Paying Guest (PG) accommodations, private hostels, co-living spaces, college hostels, and school boarding houses. It replaces scattered spreadsheets and paper registers with atomic bed inventory, rupee-accurate billing, deposit-segregated accounting, dispute-safe move-out settlements, campus safety workflows, and integrated WhatsApp notifications.

---

## 1. SaaS Plans & Quota Enforcement

Organizations select a subscription tier at signup (`/register`) or manage upgrades through the Platform workspace (`/platform`). Quotas are enforced server-side (`src/lib/services/organization.ts`) based on active beds and non-archived properties.

| Tier | Monthly Price | Max Active Beds | Max Properties | Target Segment |
| --- | --- | --- | --- | --- |
| **Free** | `₹0` | 10 | 1 | Small PG pilots and evaluation |
| **Starter** | `₹399 / mo` | 50 | 1 | Single-building PG or hostel |
| **Professional** *(Popular)* | `₹999 / mo` | 200 | 3 | Growing multi-property operators |
| **Business** | `₹2,499 / mo` | 750 | 10 | Regional co-living & commercial operators |
| **Institutional / Enterprise** | Custom | 100,000 | 500 | Universities, colleges & boarding campuses |

### Billing & Account Lifecycle States
- **Trialing (`TRIALING`) / Active (`ACTIVE`):** Full operational access within plan quotas.
- **Grace Period (`PAST_DUE_GRACE`) / Read-Only Suspension (`SUSPENDED_READ_ONLY`):** Financial records, activity logs, and CSV/XLSX/PDF exports (`export:read`) remain accessible — audit trails and tenant financial data are never locked behind a paywall.
- **Cancelled (`CANCELLED`):** Organization exports remain preservable for compliance.

---

## 2. Property Modes & Configurable Modules

Each property under an organization operates in one of five modes (`property_mode`), with per-property module toggles editable on `/properties`:

| Property Mode | Default Enabled Modules | Ideal For |
| --- | --- | --- |
| `PG` | Visitors, Mess, Utilities, Housekeeping, Inspections | Urban Paying Guest residences |
| `PRIVATE_HOSTEL` | Leave Passes, Visitors, Mess, Utilities, Housekeeping, Inspections | Private student & working hostels |
| `CO_LIVING` | Leave Passes, Visitors, Mess, Utilities, Housekeeping, Inspections | Managed shared living studios |
| `COLLEGE_HOSTEL` | Attendance, Leave Passes, Visitors, Guardian Portal, Mess, Utilities, Housekeeping, Inspections, Safeguarding | University & college hostels |
| `SCHOOL_BOARDING` | Attendance, Leave Passes, Visitors, Guardian Portal, Mess, Housekeeping, Inspections, Safeguarding | Residential schools & junior campuses |

Each property also configures its **timezone** (default `Asia/Kolkata`), **notice period days** (default `30`), **monthly late fee** (`lateFeePaise`), **maker-checker approval threshold** (default `₹1,000` / `100,000` paise), **post-checkout data retention days** (default `365`), and **house rules text**.

---

## 3. Role-Based Access Control (15 Roles)

Users sign in via email/password on the unified `/login` and `/register` portal (`AuthPortal`), while interactive sandbox demos live on a dedicated `/demo` route (disabled in strict production unless `ENABLE_DEMO_LOGIN="true"`). Switching active roles (`/api/auth/me`) immediately refreshes navigation and routes the user to their authorized home workspace (`getDefaultHomeRoute`). All workspace tables & lists include responsive client/server pagination, and action errors, warnings, and confirmations render directly inside the active dialog or section alongside toast notifications.

### 3.1 Portal Password Setup & Account Activation
Every role configures a personal password cleanly without shared credentials:
- **Hostel Owners:** Set password during workspace signup (`/register`) and verify their email via `/verify-email`.
- **Invited Staff:** `POST /api/staff` creates a scoped invitation link (`/invite/<token>`) and dispatches `sendStaffInviteEmail`. Clicking the email link lets the staff member create & confirm their personal login password and opens their workspace immediately.
- **Residents:** When invited with Name + Mobile + Email in `/residents`, leaving the optional password field blank lets the resident create & confirm their own Resident Portal password directly inside `/onboarding/<token>` before submitting KYC (if desk staff set a password upfront, the resident can also update it on the onboarding page).
- **Self-Service Set / Reset Password:** Any active Staff member, Owner, Resident, or Guardian can use **Forgot or set password?** on `/login` (or `/reset-password`) to receive a signed, single-use 2-hour password setup link (`/api/auth/forgot-password` -> `/api/auth/reset-password`).

| Role | Default Home | Core Responsibilities & Guardrails |
| --- | --- | --- |
| `PLATFORM_SUPER_ADMIN` | `/platform` | Platform-wide subscription tiers, support cases & grant oversight |
| `SUPPORT_OPERATOR` | `/platform` | Read-only export access (`export:read`) scoped by time-limited, audited `SupportAccessGrant`s |
| `HOSTEL_OWNER` | `/overview` | Organization owner; full operations, billing, WhatsApp linking, staff & support grants *(explicitly blocked from clinical/safeguarding records)* |
| `INSTITUTION_ADMIN` | `/overview` | Institutional oversight, co-approval of maker-checker requests, wardens & campus attendance |
| `HOSTEL_ADMIN` | `/overview` | Property operations, co-approval of maker-checker requests (`finance:approve_maker_checker`), residents, staff & reports |
| `WARDEN` | `/overview` | Bed allocation/transfer, inspections, tickets, announcements, attendance, leave approvals & visitors |
| `ACCOUNTANT` | `/overview` | Cycle billing, payment collection/proof verification/reversals, expenses, utilities, ledger & exports |
| `ADMISSIONS_OFFICER` | `/overview` | Bed allocation, resident onboarding, and document verification preview |
| `MAINTENANCE_STAFF` | `/maintenance` | Assigned complaint triage and resolution (`ticket:read_assigned`, `ticket:manage`) |
| `HOUSEKEEPING_STAFF` | `/checkout` | Room turnover checklists and post-checkout cleaning clearance (`housekeeping:manage`) |
| `SECURITY_STAFF` | `/operations` | QR gate pass exit/return verification and visitor desk logging (`gate:verify`, `visitor:manage`) |
| `MESS_STAFF` | `/operations` | Daily mess meal planning, opt-in/out headcounts & dietary allergy tracking (`mess:manage`) |
| `MEDICAL_SAFEGUARDING_OFFICER` | `/operations` | Isolated clinical, medical alert & safeguarding case records with `sensitive_access_audit_logs` |
| `RESIDENT` | `/portal` | Mobile-first self-service: dues, UPI QR checkout, deduction acknowledgement/disputes, tickets, leave passes, mess, docs |
| `PARENT_GUARDIAN` | `/guardian` | Verified ward status & leave approval (minors or adults with explicit `adultConsentGranted`) |

---

## 4. End-to-End Operational Workflows

### 4.1 Rooms, Sellable Capacity & Atomic Bed Allocation (`/rooms`, `/overview`)
- **Sellable vs. Physical Capacity:** Beds in `CLEANING`, `MAINTENANCE`, or `ARCHIVED` states are excluded from `sellableCapacity` across the Command Center occupancy ring, bar, and legend.
- **Race-Safe Reservations & Check-In:** Partial unique database indexes (`uniq_active_hold_per_bed`, `uniq_active_stay_per_bed`, `uniq_active_stay_per_resident`) and transactional locks guarantee only one concurrent allocation succeeds per bed or resident.
- **Zero-Double-Bill Bed Transfers:** Mid-month transfers close the old stay, place the vacated bed into `CLEANING`, open the new stay, and compute differential proration only when an issued invoice already covers the transfer date.

### 4.2 Express Resident Onboarding (Mobile + Email), KYC Verification & Bulk Migration (`/residents`, `/onboarding/[token]`)
- **Dual-Contact Quick Invite:** Staff capture **Full Name**, **Registered Mobile Number (WhatsApp)**, and **Email Address** together (with an explicit opt-out checkbox for walk-ins without email yet). Entering an email enables Resident Portal access and dispatches **both** WhatsApp and Email (`sendResidentOnboardingEmail`) invites without exposing raw tokens.
- **Resumable Private Onboarding & Portal Password Setup:** Residents open `/onboarding/[token]` to confirm their **Email Address** (required to submit), create & confirm their **Resident Portal Password** (required if not already created by staff), upload optional ID documents (magic-byte validated PNG/JPEG/WebP/PDF up to 5 MB), accept house rules, and click **Complete & Submit Onboarding** (`SUBMITTED`). Raw onboarding tokens are hidden from list APIs and rotated on demand (`POST /api/residents/[id]/onboarding-link`); uploads and rotation lock once `VERIFIED`.
- **After Resident Submits Onboarding — How Staff Verify KYC:**
  1. The resident moves to status `Submitted` (`SUBMITTED`) and appears in the **Ready to Verify** alert inside `/residents`.
  2. If the resident uploaded an ID document, staff can view it (`/api/files/[id]`) and click verify/reject directly in the **Documents** column (`POST /api/documents/[id]/review`).
  3. Whether or not an ID file was uploaded online (e.g., physical ID checked at reception), authorized staff click **Verify KYC** directly in **Onboarding Actions** (`POST /api/residents/[id]/verify`) to mark the resident `VERIFIED` and auto-ensure portal login access, or click **Request Fix** (`REJECTED` with a reason) so the resident can resume `/onboarding/[token]` and update details.
- **Guided Spreadsheet Migration:** Staff download `/api/migration/template`, preview every row with **0 database writes** (`POST /api/migration/dry-run`), and commit idempotently (`POST /api/migration/commit`) with opening deposit & receivable ledger provenance.

### 4.3 Billing, Multi-Provider UPI & Ledger Accounting (`/finance`, `/portal`)
- **Rupee-Accurate Integer Math:** All amounts are stored as integer **paise** (`100 paise = ₹1.00`) with `Asia/Kolkata` timezone-aware midnight-safe cycle boundaries.
- **Deposit Liability Segregation:** Security deposits are credited to `DEPOSIT_LIABILITY` — never mixed with `OPERATING_REVENUE` on Cash or Accrual P&L reports.
- **Sequential Document Numbers & Direct Email PDF Access:** Transaction-locked `INV-YYYYMM-NNNN` and `RCPT-YYYYMM-NNNN` sequences generate PDF invoices (`/api/invoices/[id]/pdf`) and receipts (`/api/payments/[id]/receipt`) with both **View PDF** (`?view=1` inline in browser) and **Download** options in `/portal`, `/finance`, and signed 30-day links inside invoice/receipt emails.
- **Multi-Provider Payment Gateway (`src/lib/payments/gateway.ts`):**
  - `razorpay`: Live/test Razorpay Orders API (`https://api.razorpay.com/v1/orders`) + `X-Razorpay-Signature` webhooks (`payment.captured`, `payment.failed`, `refund.processed`).
  - `upi_direct`: Generates standard NPCI `upi://pay?...` deep-link QR codes for any merchant VPA (`MERCHANT_UPI_VPA`) with UTR proof reconciliation.
  - `sandbox`: Interactive UPI QR simulator + HMAC-signed webhook test flow (`simulationAllowed` automatically disables when live Razorpay or `upi_direct` is active).
- **Payment Reversals & Maker-Checker Controls:** Reversing a payment (`/api/payments/[id]/reverse`) offsets ledger entries, recalculates invoice status, and syncs open checkout deposit totals. Discounts, high-value expenses (`EXPENSE`), threshold increases (`THRESHOLD_CHANGE`), and refunds above threshold require single-use, target-bound, exact-amount approval by a distinct reviewer (`reviewedByUserId !== requestedByUserId`).

### 4.4 Move-Out, Inspection & Dispute-Safe Deposit Settlement (`/checkout`)
1. **Checkout Notice:** Timestamped notice calculates expected departure using `property.noticePeriodDays` and snapshots `depositHeldPaise`.
2. **Move-In / Move-Out Inspection:** Room condition checklist (`GOOD` / `DAMAGED` / `MISSING`) compared against move-in baseline.
3. **Itemized Deductions & Resident Consent:** Proposed deductions (`PROPOSED`) do **not** reduce `refundablePaise` and cannot be settled silently. Residents explicitly click **Acknowledge** (`ACKNOWLEDGE`) or **Dispute** (`DISPUTE`) from `/portal`; disputed items are resolved (`APPROVED` or `WAIVED`) by authorized staff.
4. **Dual-Approved Refund & Turnover:** Refunds require single-use maker-checker approval when above threshold; physical exit moves the bed to `CLEANING` and opens a `TURNOVER` housekeeping task.

### 4.5 Campus Operations, Gate Passes & Communications (`/operations`, `/maintenance`, `/communications`)
- **Metered Utilities:** Record electric/water/gas readings (including meter rollover/reset validation) and split bills fairly across active room occupants weighted by active days in the billing period.
- **Attendance & QR Gate Passes:** Roll-call sessions automatically exclude residents on `APPROVED_LEAVE`. Leave requests route through optional Guardian pre-approval and Warden approval, issuing single-use QR gate passes scanned at the gate (`/api/gate/verify`).
- **Maintenance SLA & Resident Isolation:** Emergency tickets trigger immediate in-app + email alerts (`/maintenance`) to property managers; ticket updates (`ASSIGNED`, `IN_PROGRESS`, `RESOLVED`) notify residents with portal links; residents can only log tickets for their active stay's property and can only close or reopen tickets after staff marks them `RESOLVED`.
- **WhatsApp Business, Notice Emails, Bulk Rent Reminders & Event Alerts:** Bulk monthly/overdue rent reminders (`All Unpaid` / `Overdue Only` / checkbox-selected invoices in `/finance` & `/communications`), organization-wide or property-scoped notice broadcasts (with email portal links enabled by default), payment receipt PDF emails, leave/QR gate pass decision emails, Meta Utility template support, 1-click bulk queue (`WhatsAppBulkDesk`), automatic `STOP` opt-out handling, and optional `/api/cron/rent-reminders` scheduling. See [WHATSAPP-MESSAGING.md](./WHATSAPP-MESSAGING.md).
