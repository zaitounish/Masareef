# Masareef · مصاريف

Masareef is a bilingual personal ledger for daily expenses, payday budgets, Sadqa, savings and Egyptian gam'eyas. The Daftar interface has a paper and ink theme, a mobile tab bar and a desktop ledger. Egyptian Arabic and English voice notes can contain several purchases, each reviewed before saving.

## Run locally

Use Node.js 22.12 or newer and PostgreSQL. Copy `.env.example` to a local environment file and configure the database, NextAuth, mail and provider encryption settings. Use a separate test database for development.

```sh
npm ci
npx prisma migrate deploy
npm run dev
```

The migration command above is for a **new, empty database**. Existing Masareef databases that predate the tracked history require the baseline procedure in the [release plan](docs/daftar-release.md).

Production and Vercel Preview use email sign in. Local development also supports a synthetic login when `ALLOW_DEV_SIGNIN=1` is explicitly set. The app uses NextAuth for identity, Prisma with the PostgreSQL driver for Supabase, and Webpack for Serwist. Vercel uses the ordinary `npm run build` command. On Windows the production build uses an in-memory Webpack cache to avoid a repeat-build failure in the filesystem hasher.

## Using the ledger

* **Today** shows the spending budget after expenses, unpaid commitments and transfers funded from the period. Sadqa has its own target. Open any amount to inspect the records behind it.
* **Add** supports manual entries and microphone capture. Connect Groq or Gemini in Account for voice. When the connection drops, a draft stays on this device under the signed-in account. Reconnecting restores it for an explicit save.
* **Ledger** groups expenses by Cairo date. Search, filter, edit or reverse records, open calendar reports, or download the full matching CSV.
* **Plan** contains monthly and payday budgets, bills, installments, gam'eyas and savings. Record savings from the cycle or from money saved elsewhere. Confirm a gam'eya payout once when it arrives.
* **Account** manages profile, language, theme, currency, voice providers, categories and sign out. Older device data can be reviewed and claimed here. The original remains available after reconciliation.

## Bank SMS and Pending

Open **Pending** from the navigation or Ledger. Paste a bank transaction SMS to create a review item, or connect a phone to receive new alerts from selected bank senders. The parser runs in Masareef. It keeps the extracted transaction fields and discards the original message. A verification code or declined payment does not create a review item.

Check the amount, currency, merchant, date and direction before approving. Approval records one expense or cash receipt. Denial dismisses the alert. If two messages look alike, check the duplicate indicator before deciding. A phone token can send an alert for review. Posting money still requires signing in to the ledger.

In **Pending > Bank formats**, save a named template for each type of message your bank sends. For example, a purchase format could read `Card purchase of {currency} {amount} at {merchant} on {date}.` Use `{ignore}` for changing text such as a card ending or an available balance. Set a date order when the bank uses dates such as `04/11/2026`. Preview a sample to see exactly which fields will reach Pending. Preview text stays in the browser. Each account can keep multiple formats for the same sender and separate formats for other banks. Type or select the sender when pasting. Forwarded alerts already carry it.

Automatic intake requires the deployed HTTPS app and a sender-specific automation on the phone. The in-app guide at `/pending/setup` covers Tasker on Android and Shortcuts on iPhone. Each automation forwards new matching alerts. Manual paste works for older messages and for senders the phone cannot target. Use **Connected phones > Edit senders** to add another bank to an existing phone, then update the forwarding automation. Apply the tracked bank message and bank format migrations to the preview database before releasing the interface.

## Verification

`npm run lint` checks the source. `npm run typecheck` checks the app and the service worker. `npm test` runs the unit tests. Database integration cases require a disposable loopback PostgreSQL URL in `MASAREEF_TEST_DATABASE_URL`. See [release and testing instructions](docs/daftar-release.md) for the browser suite and deployment checks.
