# WhatsApp & Email Messaging Guide

HostelOps provides a unified, competitor-grade multi-channel notification engine ([`src/lib/notifications/whatsapp.ts`](../src/lib/notifications/whatsapp.ts), [`whatsapp-links.ts`](../src/lib/notifications/whatsapp-links.ts), [`email.ts`](../src/lib/notifications/email.ts), and signed PDF tokens in [`document-token.ts`](../src/lib/auth/document-token.ts)) supporting **Meta WhatsApp Cloud API auto-delivery** (Utility templates & text), a **zero-cost Bulk 1-Click WhatsApp Desk Queue**, and **automated Resend Emails with clickable portal links and one-click View (`?view=1`) / Download PDF links** for registered users.

---

## 1. Quick Answer: Auto-Sending in Bulk vs. Individual Residents

**Yes — you can auto-send in bulk to all registered residents/users AND to individual residents** from both `/finance` and `/communications`:

| Target Scope | Auto-Send via Meta Cloud API? | Bulk Free 1-Click Queue? | Email Channel Included? | Where to Trigger (UI / API) |
| --- | --- | --- | --- | --- |
| **All Unpaid / Monthly Rent Dues (Bulk)** | **Yes** — reaches **both** portal users & phone-only residents (`userId === null`), includes signed Invoice PDF view link, auto-skips `PAID` invoices | **Yes** — `WhatsAppBulkDesk` ("Send Next 1 of N" + Copy All) | **Yes** — sends `sendRentDueEmail` (with signed **View PDF**, **Download PDF** & portal pay links to `residents.email ?? users.email`; checked by default) | `/finance` → **Bulk Rent Reminders** (or select checkboxes) · `/communications` → **Bulk Rent Reminders** (`POST /api/communications` `action: "DISPATCH_BULK_RENT_REMINDERS"`) |
| **Monthly Billing Cycle Run (Bulk)** | **Yes** — sends rent due amount, signed PDF invoice link & portal/onboarding UPI pay link on invoice generation | **Yes** — queued in `WhatsAppBulkDesk` | **Yes** — sends `sendRentDueEmail` (`isNewInvoice: true` + signed **View PDF** & **Download PDF** links) when `sendEmail: true` or Resend configured | `/finance` → **Generate Monthly Invoices** (`POST /api/invoices`) |
| **Announcements / Notices (Bulk)** | **Yes** — sends across a single property or **All Properties** to staff, portal residents & `userId === null` residents | **Yes** — queued in `WhatsAppBulkDesk` | **Yes** — `sendNoticeNotificationEmail` sends notice content + role-scoped portal link (`/portal`, `/guardian`, `/communications`, or `/onboarding/[token]`; `sendEmail: true` by default) | `/communications` → **Publish & Broadcast Notice** (`POST /api/communications` `action: "PUBLISH_ANNOUNCEMENT"`) |
| **Particular Resident (Custom 1:1 Message)** | **Yes** — registered mobile and/or dedicated WhatsApp number | **Yes** — 1-click chat + presets | N/A | `/residents` → **WhatsApp** (`POST /api/communications` `action: "SEND_DIRECT_WHATSAPP"`) |
| **Particular Resident (Onboarding Invite)** | **Yes** — on creation & resend (`userId === null` supported) | **Yes** — 1-click links + Desk QR | **Yes** (`sendResidentOnboardingEmail` when email captured) | `/residents` → **Invite Resident** / **Send Invite** (`POST /api/residents`, `POST /api/residents/[id]/onboarding-link`) |
| **Particular Resident & Staff (Event-Driven Alerts)** | **Yes** — payment receipts (signed PDF URL), maintenance ticket updates & QR gate pass decisions | **Yes** (payment receipts) + In-App | **Yes** — `sendPaymentReceiptEmail` (signed **View** & **Download Receipt PDF** + portal link) on `SUCCEEDED` payments, plus `sendActivityNotificationEmail` on ticket updates (`ASSIGNED`/`IN_PROGRESS`/`RESOLVED`), emergency tickets (`EMERGENCY` to managers → `/maintenance`), & leave/QR pass decisions | Automatic on `/api/payments`, `verify`, `sandbox-confirm`, `/api/webhooks/gateway`, `/api/tickets`, `/api/tickets/[id]/transition`, `/api/leave-passes/[id]/decide` |
| **Automated Scheduled Reminders (Cron)** | **Yes** — runs across all active orgs for `ALL_UNPAID` or `OVERDUE_ONLY` | N/A (headless) | **Yes** (`?includeEmail=true`) | `GET` / `POST /api/cron/rent-reminders` (secured by `CRON_SECRET`) |

---

## 2. Competitor-Grade Bulk WhatsApp Features

### 2.1 How Bulk Sending Works Without Cloud API vs. With Cloud API
1. **With Meta Cloud API Connected (`Auto-WhatsApp Connected`)**:
   - HostelOps dispatches messages in bounded concurrent batches (`runInBatches`, 5 at a time) so 100+ residents receive alerts rapidly without hitting Meta rate limits.
   - Supports **Meta-approved `UTILITY` Templates** (`WHATSAPP_RENT_TEMPLATE_NAME` and `WHATSAPP_NOTICE_TEMPLATE_NAME`) so business-initiated rent reminders and notices deliver reliably even outside Meta's 24-hour customer-service window. When template env vars are unset, it uses formatted free-form `type: "text"` payloads.
   - Already-`PAID` and `VOID` invoices are **auto-suppressed**, and reminders deduplicate per invoice per calendar day (`RENT_DUE_REMINDER:<invoiceId>:<YYYY-MM-DD>` / `OVERDUE_REMINDER:<invoiceId>:<YYYY-MM-DD>`).
2. **With 1-Click Free WhatsApp Desk (`BulkWhatsAppDesk` Queue)**:
   - When Meta Cloud API is not configured (or disabled/errored), HostelOps builds a personalized **Bulk WhatsApp Broadcast & Reminder Queue** (`src/components/whatsapp-bulk-desk.tsx`) on both `/finance` and `/communications`.
   - Click **"Send Next (1 of N)"** to launch each personalized `wa.me` chat in order, automatically marking each row `Opened` and advancing to the next resident — or click **"Copy All"** to copy all personalized messages at once.

### 2.2 Delivery Mode Resolution & Opt-Out Handling
Every dispatch checks `resolveWhatsAppAvailability(org)`:
- **`WHATSAPP_CLOUD_API_TOKEN`** must be set in environment variables.
- **Phone Number ID** must be set via `organizations.whatsappPhoneNumberId` (saved in `/communications`) or `WHATSAPP_PHONE_NUMBER_ID`.
- **`organizations.whatsappEnabled`** must be `true`.
- **`residents.whatsappOptIn`** must not be `false`.
- **Phone Normalization (`normalizeWhatsAppDigits`):** `10` digits → prepends `WHATSAPP_DEFAULT_COUNTRY_CODE` (default `91`); `11` digits starting with `0` → strips `0` and prepends country code; `11–15` digits → preserved as E.164 digits.

```text
Dispatch Request
  │
  ├─ Duplicate `dedupKey` in `notification_outbox`? ──► DEDUPLICATED (no-op)
  ├─ `whatsappOptIn === false`? ──────────────────────► IN_APP (`SENT`, NO_WHATSAPP_CONSENT)
  ├─ Cloud API Active + Valid Phone?
  │    ├─ Meta Graph API 200 OK (template or text) ───► WHATSAPP (`SENT`, stores `wamid`)
  │    └─ Meta Graph API error / timeout ─────────────► IN_APP (`FALLBACK_IN_APP` + `manualWaUrl`)
  └─ Cloud API Unconfigured / Disabled / Bad Phone ───► IN_APP (`FALLBACK_IN_APP` + `manualWaUrl`)
```

---

## 3. Meta Webhook: Live Delivery Tracking & Automatic `STOP` Opt-Out

`/api/webhooks/whatsapp` implements both verification and live webhook processing:
1. **`GET /api/webhooks/whatsapp`:** Handles Meta's `hub.mode=subscribe` & `WHATSAPP_WEBHOOK_VERIFY_TOKEN` handshake.
2. **`POST /api/webhooks/whatsapp`:**
   - Optionally verifies `X-Hub-Signature-256` against `WHATSAPP_APP_SECRET` (`crypto.timingSafeEqual`).
   - **Delivery Status Sync:** Matches Meta `statuses` (`sent`, `delivered`, `read`, `failed`) by `externalMessageId` (`wamid`) and updates `notification_outbox` (`status`, `readAt`, `failureReason`, `deliveryMetadata.metaDeliveryState`).
   - **Opt-Out Compliance:** Detects inbound `STOP`, `UNSUBSCRIBE`, `OPTOUT`, or `OPT OUT` replies and automatically updates `residents.whatsappOptIn = false` (and re-enables on `START` / `SUBSCRIBE`). Residents opted out appear with a `WA Opt-Out` badge in `/residents`.

---

## 4. Setting Up Meta WhatsApp Cloud API (Production)

1. **Create a Meta Developer App:** Enable the **WhatsApp** product, copy your **Phone Number ID**, and generate a permanent **System User Access Token** (`whatsapp_business_messaging`).
2. **Optional Utility Templates (Recommended for Production Cold Reminders):**
   - Create a `UTILITY` template in Meta WhatsApp Manager, e.g., `pg_rent_reminder_v1`:
     > `Hello {{1}}, your rent bill at {{2}} of {{3}} for {{4}} is due by {{5}}. Pay online via UPI here: {{6}}`
   - Create an optional notice `UTILITY` template, e.g., `pg_notice_alert_v1`:
     > `Notice from {{1}} — {{2}}: {{3}}`
3. **Configure Environment Variables (`.env` / Vercel):**
   ```env
   WHATSAPP_CLOUD_API_TOKEN="EAA..."
   WHATSAPP_PHONE_NUMBER_ID="109876543210987"
   WHATSAPP_WEBHOOK_VERIFY_TOKEN="hostelops-whatsapp-verify-secret"
   WHATSAPP_APP_SECRET="your-meta-app-secret"
   WHATSAPP_RENT_TEMPLATE_NAME="pg_rent_reminder_v1"
   WHATSAPP_NOTICE_TEMPLATE_NAME="pg_notice_alert_v1"
   WHATSAPP_TEMPLATE_LANGUAGE="en"
   WHATSAPP_API_VERSION="v21.0"
   WHATSAPP_DEFAULT_COUNTRY_CODE="91"
   CRON_SECRET="random-cron-bearer-secret"
   ```
4. **Link Organization & Webhook:**
   - Save Business Phone + Phone Number ID + **Enable auto-send when connected** in `/communications`.
   - Point Meta's Webhook Callback URL to `https://your-domain.com/api/webhooks/whatsapp` (subscribe to `messages`).

---

## 5. Automated Cron Scheduling (Optional)

To run automated rent reminders on a schedule (e.g., 1st, 3rd, and 6th of every month at 9:30 AM IST):
- Call `GET` or `POST /api/cron/rent-reminders?scope=ALL_UNPAID&includeEmail=true` with `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret: <CRON_SECRET>`).
- Each invoice is deduplicated once per calendar day per scope and already-paid invoices are skipped automatically.
