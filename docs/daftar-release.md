# Daftar redesign and release plan

## Product and interface

Make recording a daily expense the shortest path from opening Masareef. Base the interface on the everyday Egyptian account book. Use warm paper `#F7F4EB`, carbon ink `#202B36`, ink blue `#254B8D`, aligned amounts and two rules under totals. Use local Instrument Sans and Cairo. Every main view has an Egyptian Arabic and an English presentation, a dark palette, keyboard controls and a small-screen layout.

| Destination | Behavior |
| --- | --- |
| Today | Show the period, available amount, reserved payments and entry action. Link to the supporting ledger rows. |
| Add | Record a short note or type an expense. Edit each item's amount, category, description and date. Confirm one save for the entire batch. |
| Ledger | Search and page through dated entries. Open monthly reports, edit expenses, reverse linked payments and export CSV. |
| Pending | Paste an English or Arabic alert or forward one from a paired phone. Save several formats for each bank sender. Review the amount, date and direction before approving an expense or cash receipt, or deny the suggestion. |
| Plan | Set up periods, manage actual payment occurrences, record savings transfers and confirm gam'eya receipts. |
| Account | Manage language, appearance, profile, categories, providers and older device records. Support sign out and deep links. |

## Implementation sequence

1. Inventory the existing routes, schema, local storage formats and calculations. Keep working URLs and model representative households on an isolated PostgreSQL database. Include fractional fares, repeated purchases, a household with no budget and a payday that crosses calendar months.
2. Build the interface around the ledger. On a phone, keep entry and navigation within reach of the thumb. On a desktop, use a permanent navigation rail and align period totals with their supporting rows. Use logical CSS properties for Arabic, visible keyboard focus, native form labels, and a reduced-motion treatment for savings milestones.
3. Build Add and Today around one confirmed save. Keep typed and voice drafts editable, show the amount and currency before submission, and preserve the original operation reference after a lost response. Show a spending limit only once the household has actually set one.
4. Make Ledger and Reports use the same date, category and money rules as Today. Keep a record’s original category available after it is archived. Page the ledger, stream complete exports, and make a monthly report open the corresponding entries.
5. Move Plan and Account onto the same financial model. Separate payments owed, cash received, charity and savings. Put account identity and currency checks inside each financial write, and bind device recovery to the account that claims the records.
6. Rehearse schema changes on both new and populated databases. Compare source and destination totals, run the acceptance checks below, then verify a hosted Preview against its own Supabase branch. Roll out only after verifying the backup and migration against that copy.

### Bank SMS rollout

1. Apply `20261119030000_bank_messages` and `20261119040000_bank_formats` in order on the preview database. The tables hold pending decisions, phone registrations and owner-specific formats. Confirm the Prisma runtime can use them and the public Supabase roles have no access.
2. In Pending, save two formats for one bank sender and another bank’s format. Preview synthetic alerts, including an ambiguous date. Paste each alert with its sender and check the extracted fields before approving or denying it.
3. Pair an Android phone and an iPhone to the HTTPS preview using the steps at `/pending/setup`. Test an eligible bank sender on each model. Confirm a verification message is skipped, a phone can be disconnected, and a second bank can be added to the same phone.
4. Replay an identified delivery before and after changing its format. Check Pending and export the ledger. A repeated delivery should reuse the same review decision. A denied item should contribute zero entries and an approved item exactly one.

## Financial rules

* Available funds equal the everyday spending budget less everyday expenses, unpaid commitments due in that period and transfers funded by that period. With 1,000 EGP in budget and a 300 EGP unpaid bill the available amount is 700 EGP. Confirming the payment converts the reservation into actual spending.
* Include Sadqa in cash out and account for it in a separate allowance. A gam'eya receipt is cash in. Raising a budget requires a deliberate budget edit.
* Record each savings deposit with its source. A sweep moves the full available cycle amount into one goal. Preserve opening goal balances.
* Use Cairo calendar dates and exact two-decimal amounts. Attribute custom-cycle income to its first day. Keep the original transaction timestamp. Reserve through today for an open payday cycle, and display a daily target once its end is known.
* New ledgers default to EGP and can select a currency before the first financial record. Existing historical numbers retain their recorded values. Prompt migrated accounts to confirm their stored currency unit. Unknown historical exchange rates require reconciliation with the owner's records.

## Defects and regression coverage

| Defect | Regression scenario |
| --- | --- |
| False success and duplicate writes | Block a save, keep the draft, retry the same operation, and count one resulting expense or batch. |
| Incorrect recurring and installment totals | Pay one weekly occurrence, verify the next remains unpaid, reverse a linked payment and settle the exact final installment. |
| Double spending after a sweep | Submit two funding requests together and verify the source and goal balances. |
| Missing first budget or categories | Use an email account to record the first expense before configuring a budget. Save a deliberate zero. |
| Inconsistent dates, totals and exports | Compare Today, Ledger, period reports and CSV for fractional amounts, Cairo midnight, Sadqa, custom income, quotes and historical categories. |
| Shared device recovery | Sign out with an unsaved draft, sign in as another user, and verify account-specific access. Recover two equal fares with distinct IDs and a goal with an opening balance. Reconcile earlier imports explicitly, confirm unlabeled currencies and retry an interrupted claim. |
| Service worker and voice | Install the production service worker, go offline, reopen a draft, reconnect and confirm manually. Check short uploads, microphone cleanup and both provider paths. |
| Authentication and preferences | Complete an email link to a protected deep link. Verify locale, persisted theme, bounded avatar and write-only provider keys. |

## Vercel and Supabase release sequence

### Prepare the hosted preview from the dashboards

Open the intended project in the Supabase dashboard. Create a development branch or select a separate staging project. Open its connection details and take the pooled runtime URL and the direct or session URL from that same database. Use those URLs for the migration rehearsal below.

In the Vercel project's **Settings**, open **Environment Variables** and select **Preview**. Add the database URLs, both application secrets, the preview callback origin and the SMTP configuration from `.env.example`. If the project already has other preview deployments, scope these values to the redesign branch. Verify the configured production branch in the project's Git settings.

After the preview database passes the migration checks, create the Preview from the redesign branch through the project's connected Git repository. Vercel builds a pushed nonproduction branch automatically when Git deployments are enabled. An authenticated local CLI can also run `npx vercel link` to select the existing project, then `npx vercel deploy` to create a Preview from the checkout. Open the resulting Preview URL to perform the hosted checks in step 5.

### Rehearse the migration and release

1. Create a Supabase development branch or an isolated database copy for the Vercel Preview. Configure Preview and Production environments separately. Use the pooled URL for `DATABASE_URL`, a direct or session URL for `DIRECT_URL`, and TLS with a trusted certificate. Keep `NEXTAUTH_SECRET` and `MASAREEF_KEYS_SECRET` independent and stable in each environment. Set the callback origin and SMTP settings for that environment.
2. For an existing database, take a backup and verify that it restores. Compare the existing database with the schema in `prisma/migrations/20261118000000_baseline/migration.sql` on the copy. Inspect any drift before registering the baseline. For a verified existing schema, run `npx prisma migrate resolve --applied 20261118000000_baseline` with the copy's connection. A new database applies the entire history with `npx prisma migrate deploy`.
3. Run `npx prisma migrate deploy` on the copy. Compare account and record counts, expense sums, opening goal balances, installment progress and currency by owner before and after. Inspect unexpected overlaps and unusual historical decimals. Verify PostgreSQL grants and row-level security with the actual roles used by the deployment. Supabase Data API clients and the trusted Prisma runtime have different roles.
4. Migrate existing provider keys with `node scripts/encrypt-provider-keys.mjs` in the selected environment. Its default run reports counts and the database identity. After confirming the identity and retaining the encryption secret, rerun with `--apply --target <reported-identity>`. Repeat the count afterward.
5. Build the Vercel Preview, complete email sign in, record and correct a voice note, install the app and test offline entry. Run the financial checks on synthetic and reconciled copy data. After those checks, apply the rehearsed migrations to production and promote the tested app. Observe save errors, email failures, function errors and database connection counts.
6. Keep the backup and original ledger records during rollback. Compatibility triggers synchronize the legacy money columns. Older clients do not understand new transfer and receipt entry types. Pause financial writes during any rollback to an older release and verify totals before reopening it.

## Local acceptance checks

Use separate, disposable PostgreSQL databases on loopback and apply the tracked migrations to each one using its own Prisma URLs. The unit and service command is `npm test`. Set `MASAREEF_TEST_DATABASE_URL` to `masareef_finance` and `MASAREEF_BACKEND_TEST_URL` to an empty migrated `masareef_backend`. Set `MASAREEF_LEGACY_TEST_URL` to `masareef_legacy` for recovery and `MASAREEF_BANK_DEVICE_TEST_URL` to `masareef_bank_device` for device intake. The database tests report a skip when their connection is absent.

For browser acceptance, point `MASAREEF_TEST_DATABASE_URL` and both Prisma URLs at a separate migrated `masareef_e2e` database. Install Chromium with `npx playwright install chromium` or set `MASAREEF_TEST_BROWSER` to an installed Chrome executable. Run `npm run build` followed by `npm run test:e2e`. Playwright starts the production server and a local SMTP mailbox on ports 3382 and 3383. The suite obtains its magic links from that mailbox, records synthetic microphone input, and verifies the save against the database. Provider responses in this test are fixtures. Preview acceptance includes the configured email and voice providers.

## Verification on 19 November 2026

| Check | Result |
| --- | --- |
| Parser, financial, device, draft and recovery tests | 72 passed with PostgreSQL 16 fixtures and no skipped cases. The bank checks include sender isolation, competing review decisions, unreferenced purchases that look alike, and identified retries after format deletion. |
| Production browser flows | 9 passed. The bank flows cover approval, denial, phone intake and using the same message wording for different transaction types and date orders at two banks. |
| Accessibility and responsive layout | Axe reported zero WCAG 2 and 2.1 A/AA violations on the sampled English desktop and Arabic mobile screens, including Pending, Bank formats, the mobile format editor and phone setup. The sampled screens fit a 390-pixel viewport. Keyboard testing verified that closing the Ledger dialog restores focus to the entry that opened it. |
| Build quality | Lint, application and worker TypeScript checks, Prisma validation and two successive Windows production builds passed. |
| Database history | All six migrations applied to local preview and test databases. Prisma reported no difference between the preview schema and the tracked model. The populated legacy test compared amounts and account ownership after migration. |
| Hosted release | The local browser suite simulated phone deliveries over the intake endpoint. Physical Android and iPhone forwarding, hosted email and voice providers, database role grants and backup restoration still require the HTTPS Vercel preview and its own Supabase database. |
