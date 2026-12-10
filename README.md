# Masareef · مصاريف

[![CI](https://github.com/zaitounish/Masareef/actions/workflows/ci.yml/badge.svg)](https://github.com/zaitounish/Masareef/actions/workflows/ci.yml)

**Live app:** [masareef-zaitounish.vercel.app](https://masareef-zaitounish.vercel.app) (email sign-in)

## What it does

An installable, offline-capable expense tracker for everyday money in Egypt, in Egyptian Arabic (RTL) and English.

* **Log spending fast.** Type an entry, speak a voice note or snap a receipt. Several purchases in one note become separate items you review before saving (Groq or Gemini).
* **Turn bank SMS into records.** Paste or forward an Egyptian bank alert (CIB, NBE, Banque Misr, InstaPay, Vodafone Cash and more). Masareef extracts the amount, merchant and date into a Pending item to approve.
* **Budget around payday.** See what is safe to spend today after bills, installments, gam'eyas, debts and savings, with a separate Sadqa target.
* **Works offline.** The PWA queues entries on the device and syncs when the connection returns.

Built with Next.js 16, React 19, Prisma 7 on PostgreSQL (Supabase), NextAuth email sign-in and Serwist.

## Screenshots

<!--
TODO: add 2-3 screenshots to docs/screenshots/ and uncomment this table.

| Arabic (RTL) | English | Mobile |
| --- | --- | --- |
| ![Today screen in Arabic](docs/screenshots/today-ar.png) | ![Ledger in English](docs/screenshots/ledger-en.png) | ![Voice entry on mobile](docs/screenshots/voice-mobile.png) |
-->

_Screenshots coming soon._

## Overview

Masareef is a bilingual (Egyptian Arabic RTL and English LTR) personal finance ledger and installable PWA for daily expenses, payday budgets, Sadqa, savings, wallets, debts, Egyptian gam'eyas, and bank SMS tracking. The **Daftar** interface uses a paper-and-ink theme (light and dark palettes, discreet balance masking, a mobile bottom tab bar, and a desktop navigation rail). Voice notes in Egyptian Arabic or English and receipt images can extract multiple purchases for review before saving.

## Using the ledger

* **Today (`/`)** shows the active cycle's available spending budget (after everyday expenses, unpaid due commitments, and cycle-funded transfers), a separate Sadqa target, category spending-limit alerts, overdue and upcoming payment reminders, wallet summaries, and a discreet mode toggle to mask amounts. Open any figure to inspect the ledger rows behind it.
* **Add (`/add`)** supports manual entries (`expense`, `receipt`, `refund`), microphone voice capture (multi-purchase extraction in Egyptian Arabic or English), and receipt or screenshot scanning (up to 5 MB via `/api/extract-image`).
  * Amount fields evaluate inline math expressions, including Arabic/Eastern numerals (for example `120 + 35 * 2`).
  * Includes frequent merchant suggestions, optional wallet selection, and original foreign-currency tracking (`EGP`, `USD`, `EUR`, `SAR`, `AED`, `KWD`, `GBP`).
  * **Offline support**: caches an offline overview snapshot and queues entries in IndexedDB (`masareef-offline-v1`) under the signed-in account, syncing automatically when connectivity returns. Unsubmitted drafts also remain on-device for explicit confirmation.
  * Voice and receipt extraction use the user's encrypted Groq or Gemini API keys from Account (with a live connection test), or an optional server-side `GEMINI_API_KEY` fallback when configured.
* **Ledger (`/history`) & Reports (`/master-sheet`)** group entries by Cairo calendar date (`Africa/Cairo`).
  * Search, filter (date range, cycle, month, category, and entry kind including refunds and wallet transfers), and sort (`newest`, `oldest`, `highest`, `lowest`).
  * Edit entries, reverse linked payments, undo deletes, or bulk edit and bulk delete rows.
  * Import transactions via the CSV import modal or export the full matching ledger to CSV (`/api/transactions/export`).
  * **Reports (`/master-sheet`)** displays all-time monthly summaries and a monthly spending-vs-budget bar chart linking back to the matching ledger entries.
* **Plan (`/commitments`)** manages monthly and custom payday budget cycles, recurring bills (`weekly`, `monthly`, `yearly`), installments, Egyptian gam'eyas (with one-time payout confirmation), savings goals (including cycle sweeps and editing saved amounts), and **Debts** (tracking money lent or borrowed with due dates and partial or full settlements linked to transactions and wallets).
* **Account (`/settings`)** manages profile and avatar, language (`ar-eg` / `en`), theme (`light` / `dark`), discreet mode, preferred Add mode (`voice` / `manual`), and one-tap currency confirmation/locking.
  * **Wallets**: track Cash, Bank, Credit Card (credit limit, statement balance, due day), InstaPay, and Vodafone Cash balances, plus wallet-to-wallet transfers.
  * **Categories**: create, reorder, set monthly spending limits, and archive categories while keeping historical labels intact.
  * **Reminders**: configure in-app alerts, Web Push notifications, and daily email digests (lead days before due dates and daily budget alerts).
  * **Integrations & Data**: save and test Groq/Gemini API keys, download a full JSON account backup (`/api/account/backup`), claim older device data (keeping the original records available after reconciliation), and sign out.

## Bank SMS and Pending

Open **Pending** (`/pending`) from the navigation or Ledger. Paste a bank transaction SMS to create a review item, or pair a phone at `/pending/setup` to forward new alerts from selected bank senders over HTTPS.

* The parser runs in Masareef, keeps only the extracted transaction fields, and discards the original message body. Verification codes/OTPs and declined payments do not create review items.
* Review the amount, currency, merchant, date, direction, and duplicate indicator before deciding. Approving posts one expense or cash receipt (with optional wallet selection) and learns merchant-to-category rules; denying dismisses the alert. Posting transactions always requires signing in to the ledger.
* In **Pending > Bank formats** (`/pending/formats`), choose from built-in Egyptian presets (**CIB, NBE, Banque Misr, QNB, InstaPay outgoing/incoming, Vodafone Cash, Telda**) or save custom named templates using `{currency}`, `{amount}`, `{merchant}`, `{date}`, `{reference}`, and `{ignore}`, with configurable date order (`auto`, `dmy`, `mdy`) and an in-browser live preview. Each account can store multiple formats per sender across different banks.
* Automatic intake requires a deployed HTTPS app and a sender-specific phone automation (the `/pending/setup` guide covers Tasker on Android and Shortcuts on iPhone) using a scoped device token. Use **Connected phones > Edit senders** to add another bank to an existing phone and update the phone automation accordingly.

## Run locally

Use Node.js 22.12 or newer and PostgreSQL. Copy [`.env.example`](.env.example) to `.env`, configure the required values, and run:

```sh
npm ci
npx prisma migrate deploy
npm run dev
```

`npx prisma migrate deploy` is for a **new, empty database**. Existing Masareef databases that predate the tracked migration history require the baseline procedure in the [release plan](docs/daftar-release.md).

### Environment variables

See [`.env.example`](.env.example) for full template comments:

| Group | Variables | Notes |
| --- | --- | --- |
| Database | `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_CA_CERT` (optional) | PostgreSQL / Supabase connection strings (pooled runtime + direct/session for migrations). |
| Auth & encryption | `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `MASAREEF_KEYS_SECRET` | `MASAREEF_KEYS_SECRET` must be at least 32 characters for encrypting stored Groq/Gemini keys. |
| Email | `EMAIL_SERVER_HOST`, `EMAIL_SERVER_PORT`, `EMAIL_SERVER_USER`, `EMAIL_SERVER_PASSWORD`, `EMAIL_FROM` | Used for sign-in emails and optional daily reminder digests. |
| Local dev login | `ALLOW_DEV_SIGNIN` | Set to `1` for synthetic local sign-in under `next dev` (disabled on Vercel). |
| AI fallback & models | `GEMINI_API_KEY`, `GROQ_MODEL`, `GEMINI_MODEL` | Optional server-wide Gemini fallback when users have not saved personal keys, plus model overrides. |
| Cron & Web Push | `CRON_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | `CRON_SECRET` secures `GET`/`POST /api/cron/reminders` (scheduled daily at `0 7 * * *` in [`vercel.json`](vercel.json)). Generate VAPID keys with `npx web-push generate-vapid-keys`. |

### Authentication and build notes

* Production and Vercel Preview use NextAuth email sign-in, sending both a magic link and a **6-digit sign-in code** so installed mobile PWAs can sign in directly inside the app.
* Built with Next.js 16 (Webpack mode for Serwist PWA), React 19, Prisma 7 (`@prisma/adapter-pg`), NextAuth v4, and Tailwind CSS v4.
* Vercel uses `npm run build`. On Windows, the production build uses an in-memory Webpack cache to avoid a repeat-build failure in the filesystem hasher.

## Verification

[GitHub Actions](.github/workflows/ci.yml) runs lint, typecheck and the unit tests on every push to `main` and on pull requests. Database suites skip in CI.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server (`next dev --webpack`). |
| `npm run build` / `npm start` | Build and serve the production app. |
| `npm run lint` | Run ESLint across the project. |
| `npm run typecheck` | Typecheck both the app (`tsconfig.json`) and service worker (`tsconfig.worker.json`). |
| `npm test` | Run unit and integration tests (`tests/*.test.mjs`). Database suites require disposable loopback PostgreSQL URLs (`MASAREEF_TEST_DATABASE_URL`, `MASAREEF_BACKEND_TEST_URL`, `MASAREEF_LEGACY_TEST_URL`, `MASAREEF_BANK_DEVICE_TEST_URL`) and skip when absent. |
| `npm run test:e2e` | Run the Playwright browser acceptance suite. |

See the [release and testing instructions](docs/daftar-release.md) for browser suite setup, migration baselining, and Vercel/Supabase deployment checks.
