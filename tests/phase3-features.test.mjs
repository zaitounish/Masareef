import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import sharp from "sharp";

const src = fileURLToPath(new URL("../src", import.meta.url));
const unitLoad = createJiti(import.meta.url, {
  alias: { "@": src },
  tryNative: false,
});

const {
  isCashOut,
  periodBounds,
  periodStatistics,
  calendarReport,
  addDays,
  cairoDate,
} = unitLoad("../src/lib/finance.ts");

test("wallet_transfer is excluded from isCashOut, periodStatistics spent/cashOut/breakdown, and calendarReport", () => {
  const cycle = {
    id: "c-wt",
    mode: "monthly",
    month: "2026-12",
    income: 5000,
    budget: 2000,
    sadqaGoal: 100,
    isActive: true,
  };
  assert.equal(isCashOut({ kind: "wallet_transfer" }), false);
  assert.equal(isCashOut({ kind: "expense" }), true);
  assert.equal(isCashOut({ kind: "commitment" }), true);

  const txns = [
    {
      id: "t1",
      date: "2026-12-05",
      amount: 200,
      description: "Groceries",
      category: "Food",
      kind: "expense",
      sourceType: null,
      sourceId: null,
      dueDate: null,
      fundingCycleId: null,
      createdAt: "2026-12-05T10:00:00Z",
    },
    {
      id: "t2",
      date: "2026-12-05",
      amount: 1500,
      description: "ATM withdrawal",
      category: "Wallet transfer",
      kind: "wallet_transfer",
      sourceType: "wallet_transfer",
      sourceId: null,
      dueDate: null,
      fundingCycleId: null,
      createdAt: "2026-12-05T11:00:00Z",
    },
  ];

  const stats = periodStatistics(cycle, txns, [], "2026-12-05", periodBounds(cycle));
  assert.equal(stats.totals.spent, 200);
  assert.equal(stats.totals.cashOut, 200);
  assert.equal(stats.totals.available, 1800);
  assert.equal(stats.breakdown.length, 1);
  assert.equal(stats.breakdown[0].category, "Food");

  const cal = calendarReport([cycle], txns, "2026-12-10");
  const dec = cal.months.find((m) => m.month === "2026-12");
  assert.equal(dec?.totalSpent, 200);
  assert.equal(dec?.cashOut, 200);
  assert.equal(dec?.transactionCount, 1);
  assert.equal(cal.lifetime.totalTransactions, 1);
});

const testUrl = process.env.MASAREEF_TEST_DATABASE_URL;
function verifiedDbUrl() {
  const url = new URL(testUrl);
  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
    "The database must be on loopback",
  );
  assert.match(
    url.pathname,
    /^\/masareef_(finance|test|qa)(_[a-z0-9]+)?$/,
    "Use a disposable finance database",
  );
  return url.toString();
}

test(
  "Phase 3 DB features: wallets, transfers, balance delete/restore, debts, monthlyLimit, foreign currency, backup v3, resetLedgerData, and /api/extract-image",
  { skip: !testUrl },
  async (t) => {
    process.env.DATABASE_URL = verifiedDbUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    process.env.MASAREEF_KEYS_SECRET =
      process.env.MASAREEF_KEYS_SECRET || randomBytes(32).toString("hex");

    const sessionFile = fileURLToPath(
      new URL("support/finance-session.mjs", import.meta.url),
    );
    const backendContextFile = fileURLToPath(
      new URL("support/backend-context.cjs", import.meta.url),
    );

    const dbLoad = createJiti(import.meta.url, {
      alias: { "@/lib/session": sessionFile, "@": src },
      tryNative: false,
    });
    const routeLoad = createJiti(import.meta.url, {
      alias: {
        "@/lib/session": backendContextFile,
        "next/headers": backendContextFile,
        "@": src,
      },
      tryNative: false,
    });

    const { asOwner } = dbLoad(sessionFile);
    const backendCtx = routeLoad(backendContextFile);
    const { prisma } = dbLoad("../src/lib/prisma.ts");
    const acts = dbLoad("../src/lib/actions.ts");
    const walletsMod = dbLoad("../src/lib/wallets.ts");
    const debtsMod = dbLoad("../src/lib/debts.ts");
    const accountActs = routeLoad("../src/lib/account-actions.ts");
    const backupRoute = routeLoad("../src/app/api/account/backup/route.ts");
    const extractImageRoute = routeLoad("../src/app/api/extract-image/route.ts");

    const ownerRow = await prisma.user.create({
      data: {
        email: `${randomUUID()}@qa.invalid`,
        currency: "EGP",
        currencyConfirmedAt: new Date(),
      },
    });
    const owner = ownerRow.id;
    const ctx = { ownerId: owner, currency: "EGP" };
    const today = cairoDate();
    const currentMonth = today.slice(0, 7);

    const originalFetch = globalThis.fetch;
    const originalGeminiKey = process.env.GEMINI_API_KEY;

    try {
      await asOwner(owner, async () => {
        await acts.saveBudgetCycle(
          {
            mode: "monthly",
            month: currentMonth,
            income: 10000,
            budget: 5000,
            sadqaGoal: 0,
          },
          undefined,
          "p3-cycle",
          ctx,
        );

        await t.test(
          "wallets CRUD, default switching, recordWalletTransfer, and balance updates on create/delete/restore",
          async () => {
            const cash = await walletsMod.createWallet(
              { name: "Pocket Cash", type: "cash", balance: 1000, isDefault: true },
              "p3-w-cash",
              ctx,
            );
            assert.equal(cash.isDefault, true);
            assert.equal(cash.balance, 1000);

            const cib = await walletsMod.createWallet(
              { name: "CIB Bank", type: "bank", balance: 4000, isDefault: true },
              "p3-w-cib",
              ctx,
            );
            assert.equal(cib.isDefault, true);

            const afterSwitch = await walletsMod.listWallets(owner);
            assert.equal(afterSwitch.find((w) => w.id === cash.id)?.isDefault, false);
            assert.equal(afterSwitch.find((w) => w.id === cib.id)?.isDefault, true);

            // Transfer 500 from CIB -> Pocket Cash
            const tr = await walletsMod.recordWalletTransfer(
              {
                fromWalletId: cib.id,
                toWalletId: cash.id,
                amount: 500,
                date: today,
                description: "ATM cash",
              },
              "p3-wt-1",
              ctx,
            );
            assert.equal(tr.transaction.kind, "wallet_transfer");
            assert.equal(tr.fromWallet.balance, 3500);
            assert.equal(tr.toWallet.balance, 1500);

            // Idempotent replay with same operationKey must not double-transfer
            const trReplay = await walletsMod.recordWalletTransfer(
              {
                fromWalletId: cib.id,
                toWalletId: cash.id,
                amount: 500,
                date: today,
                description: "ATM cash",
              },
              "p3-wt-1",
              ctx,
            );
            assert.equal(trReplay.transaction.id, tr.transaction.id);
            const walletsAfterReplay = await walletsMod.listWallets(owner);
            assert.equal(walletsAfterReplay.find((w) => w.id === cib.id)?.balance, 3500);
            assert.equal(walletsAfterReplay.find((w) => w.id === cash.id)?.balance, 1500);

            // Expense with walletId deducts balance, delete reverses, restore re-applies
            const exp = await acts.createTransaction(
              {
                date: today,
                amount: 200,
                description: "Wallet dinner",
                category: "Food",
                kind: "expense",
                walletId: cash.id,
              },
              "p3-exp-w",
              ctx,
            );
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              1300,
            );

            // Confirm wallet_transfer is excluded from Today spent/cashOut
            const ov = await acts.getFinanceOverview();
            assert.equal(ov.totals.spent, 200);
            assert.equal(ov.totals.cashOut, 200);

            // Confirm readLedger excludes wallet_transfer from totalsByKind.spent and returns totalAmount for kind=wallet_transfer
            const ledgerAll = await acts.listLedger({});
            assert.equal(ledgerAll.totalsByKind.spent, 200);
            const ledgerWt = await acts.listLedger({ kind: "wallet_transfer" });
            assert.equal(ledgerWt.totalCount, 1);
            assert.equal(ledgerWt.totalAmount, 500);
            assert.equal(ledgerWt.totalsByKind.spent, 0);

            // updateWallet succeeds on a wallet with a negative balance (e.g. -250.50)
            const ccWallet = await walletsMod.createWallet(
              { name: "Credit Card Neg", type: "credit_card", balance: -250.5 },
              "p3-w-cc-neg",
              ctx,
            );
            assert.equal(ccWallet.balance, -250.5);
            const ccUpdated = await walletsMod.updateWallet(
              ccWallet.id,
              { name: "Credit Card Neg Updated", statementBalance: 250.5 },
              ctx,
            );
            assert.equal(ccUpdated.balance, -250.5);
            assert.equal(ccUpdated.statementBalance, 250.5);
            const ccNegativeUpdate = await walletsMod.updateWallet(
              ccWallet.id,
              { balance: -300.25 },
              ctx,
            );
            assert.equal(ccNegativeUpdate.balance, -300.25);

            // bulkUpdateTransactions changing kind updates Wallet.balance accurately
            const bulkW = await walletsMod.createWallet(
              { name: "Bulk Kind Wallet", type: "bank", balance: 1000 },
              "p3-w-bulk",
              ctx,
            );
            const bTx1 = await acts.createTransaction(
              {
                date: today,
                amount: 100,
                description: "Bulk item 1",
                category: "Food",
                kind: "expense",
                walletId: bulkW.id,
              },
              "p3-bulk-tx-1",
              ctx,
            );
            const bTx2 = await acts.createTransaction(
              {
                date: today,
                amount: 50,
                description: "Bulk item 2",
                category: "Food",
                kind: "expense",
                walletId: bulkW.id,
              },
              "p3-bulk-tx-2",
              ctx,
            );
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === bulkW.id)?.balance,
              850,
            );
            // expense (-150) -> refund (+150): net delta +300 -> 1150
            await acts.bulkUpdateTransactions([bTx1.id, bTx2.id], { kind: "refund" }, ctx);
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === bulkW.id)?.balance,
              1150,
            );
            // refund (+150) -> receipt (+150): net delta 0 -> 1150
            await acts.bulkUpdateTransactions(
              [bTx1.id, bTx2.id],
              { kind: "receipt", category: "Bank income" },
              ctx,
            );
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === bulkW.id)?.balance,
              1150,
            );
            // receipt (+150) -> expense (-150): net delta -300 -> 850
            await acts.bulkUpdateTransactions(
              [bTx1.id, bTx2.id],
              { kind: "expense", category: "Food" },
              ctx,
            );
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === bulkW.id)?.balance,
              850,
            );
            await acts.bulkDeleteTransactions([bTx1.id, bTx2.id], ctx);
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === bulkW.id)?.balance,
              1000,
            );

            const delToken = await acts.deleteTransaction(exp.id, ctx);
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              1500,
            );

            await acts.restoreDeletedTransaction(delToken.deleted, ctx);
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              1300,
            );

            // Update & delete an unused wallet
            const tempW = await walletsMod.createWallet(
              { name: "InstaPay Temp", type: "instapay", balance: 100 },
              "p3-w-tmp",
              ctx,
            );
            const updatedTmp = await walletsMod.updateWallet(
              tempW.id,
              { name: "InstaPay Renamed", balance: 250 },
              ctx,
            );
            assert.equal(updatedTmp.name, "InstaPay Renamed");
            assert.equal(updatedTmp.balance, 250);
            await walletsMod.deleteWallet(tempW.id, ctx);
            assert.equal(
              (await walletsMod.listWallets(owner)).some((w) => w.id === tempW.id),
              false,
            );
          },
        );

        await t.test(
          "debts create/settle (partial, full, over-settle 409) and delete/restore reversal",
          async () => {
            const cash = (await walletsMod.listWallets(owner)).find(
              (w) => w.name === "Pocket Cash",
            );
            const cashStart = cash.balance;

            const lent = await debtsMod.createDebt(
              {
                personName: "Omar",
                direction: "lent",
                originalAmount: 600,
                dueDate: addDays(today, 5),
                notes: "Lunch split",
              },
              "p3-debt-lent",
              ctx,
            );
            assert.equal(lent.status, "open");
            assert.equal(lent.settledAmount, 0);

            const borrowed = await debtsMod.createDebt(
              {
                personName: "Salma",
                direction: "borrowed",
                originalAmount: 400,
              },
              "p3-debt-bor",
              ctx,
            );
            assert.equal(borrowed.direction, "borrowed");

            // Partial settlement with linked receipt transaction into Pocket Cash
            const partial = await debtsMod.settleDebt(
              lent.id,
              {
                amount: 250,
                date: today,
                createTransaction: true,
                transactionKind: "receipt",
                category: "Bank income",
                walletId: cash.id,
              },
              "p3-settle-1",
              ctx,
            );
            assert.equal(partial.debt.settledAmount, 250);
            assert.equal(partial.debt.status, "open");
            assert.equal(partial.transaction?.kind, "receipt");
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              cashStart + 250,
            );

            // Over-settlement > remaining (350) must throw 409
            await assert.rejects(
              debtsMod.settleDebt(
                lent.id,
                { amount: 400, date: today, createTransaction: false },
                "p3-settle-over",
                ctx,
              ),
              (err) => err.status === 409,
            );

            // Full settlement of remaining 350 with linked refund
            const full = await debtsMod.settleDebt(
              lent.id,
              {
                amount: 350,
                date: today,
                createTransaction: true,
                transactionKind: "refund",
                category: "Food",
                walletId: cash.id,
              },
              "p3-settle-2",
              ctx,
            );
            assert.equal(full.debt.settledAmount, 600);
            assert.equal(full.debt.status, "settled");
            assert.ok(full.transaction?.id);

            // Deleting that linked settlement transaction reopens the debt and reverses wallet balance
            const delSettlement = await acts.deleteTransaction(full.transaction.id, ctx);
            const reopened = (await debtsMod.listDebts(owner)).find((d) => d.id === lent.id);
            assert.equal(reopened?.settledAmount, 250);
            assert.equal(reopened?.status, "open");
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              cashStart + 250,
            );

            // Restoring the deleted settlement transaction re-settles the debt and re-applies wallet balance
            await acts.restoreDeletedTransaction(delSettlement.deleted, ctx);
            const reSettled = (await debtsMod.listDebts(owner)).find((d) => d.id === lent.id);
            assert.equal(reSettled?.settledAmount, 600);
            assert.equal(reSettled?.status, "settled");
            assert.equal(
              (await walletsMod.listWallets(owner)).find((w) => w.id === cash.id)?.balance,
              cashStart + 600,
            );

            // Delete unused borrowed debt
            await debtsMod.deleteDebt(borrowed.id, ctx);
            assert.equal(
              (await debtsMod.listDebts(owner)).some((d) => d.id === borrowed.id),
              false,
            );
          },
        );

        await t.test(
          "Category monthlyLimit and foreign currency originalAmount/originalCurrency persist",
          async () => {
            const foodCat = (await acts.getCategories()).find((c) => c.name === "Food");
            const updatedCat = await acts.updateCategory(
              foodCat.id,
              { monthlyLimit: 500 },
              ctx,
            );
            assert.equal(updatedCat.monthlyLimit, 500);

            const fxTx = await acts.createTransaction(
              {
                date: today,
                amount: 495,
                description: "Software sub",
                category: "Food",
                kind: "expense",
                originalAmount: 10,
                originalCurrency: "USD",
              },
              "p3-fx-tx",
              ctx,
            );
            assert.equal(fxTx.originalAmount, 10);
            assert.equal(fxTx.originalCurrency, "USD");

            const ledger = await acts.listLedger({ search: "Software sub" });
            assert.equal(ledger.items[0]?.originalAmount, 10);
            assert.equal(ledger.items[0]?.originalCurrency, "USD");
          },
        );
      });

      await backendCtx.run(owner, async () => {
        await t.test(
          "GET /api/account/backup exports v3 payload with wallets, debts, reminderPreference, monthlyLimit, and FX fields",
          async () => {
            await accountActs.updateReminderPreference(
              {
                inAppEnabled: true,
                pushEnabled: false,
                emailDigestEnabled: true,
                daysBefore: 5,
                dailyBudgetAlert: true,
              },
              ctx,
            );
            const res = await backupRoute.GET(
              new Request("http://localhost/api/account/backup"),
            );
            assert.equal(res.status, 200);
            const backup = await res.json();
            assert.equal(backup.version, 3);
            assert.ok(Array.isArray(backup.wallets) && backup.wallets.length >= 2);
            assert.ok(Array.isArray(backup.debts) && backup.debts.length >= 1);
            assert.equal(backup.reminderPreference?.daysBefore, 5);
            assert.equal(backup.reminderPreference?.emailDigestEnabled, true);
            const food = backup.categories.find((c) => c.name === "Food");
            assert.equal(food?.monthlyLimit, 500);
            const fx = backup.transactions.find((x) => x.originalCurrency === "USD");
            assert.equal(fx?.originalAmount, 10);
          },
        );

        await t.test(
          "POST /api/extract-image validates size (>5MB -> 413), mime/magic (415), and extracts valid PNG & JPEG via sharp + mocked Gemini",
          async () => {
            process.env.GEMINI_API_KEY = "qa-gemini-image-fixture";

            // > 5MB -> 413
            const bigForm = new FormData();
            bigForm.append(
              "file",
              new Blob([new Uint8Array(5 * 1024 * 1024 + 16)], {
                type: "image/png",
              }),
              "huge.png",
            );
            const res413 = await extractImageRoute.POST(
              new Request("http://localhost/api/extract-image", {
                method: "POST",
                body: bigForm,
              }),
            );
            assert.equal(res413.status, 413, await res413.clone().text());

            // Disallowed MIME -> 415
            const pdfForm = new FormData();
            pdfForm.append(
              "file",
              new Blob([Buffer.from("%PDF-1.4 fake")], {
                type: "application/pdf",
              }),
              "doc.pdf",
            );
            const res415Mime = await extractImageRoute.POST(
              new Request("http://localhost/api/extract-image", {
                method: "POST",
                body: pdfForm,
              }),
            );
            assert.equal(res415Mime.status, 415, await res415Mime.clone().text());

            // Spoofed PNG magic bytes -> 415
            const spoofForm = new FormData();
            spoofForm.append(
              "file",
              new Blob([Buffer.from("NOT_A_REAL_PNG_FILE")], {
                type: "image/png",
              }),
              "fake.png",
            );
            const res415Magic = await extractImageRoute.POST(
              new Request("http://localhost/api/extract-image", {
                method: "POST",
                body: spoofForm,
              }),
            );
            assert.equal(res415Magic.status, 415, await res415Magic.clone().text());

            // Mock Gemini response
            let geminiCalls = 0;
            globalThis.fetch = async (url) => {
              if (String(url).includes("generativelanguage.googleapis.com")) {
                geminiCalls += 1;
                return new Response(
                  JSON.stringify({
                    candidates: [
                      {
                        content: {
                          parts: [
                            {
                              text: JSON.stringify({
                                Items: [
                                  {
                                    Amount: 145.5,
                                    Description: "Seoudi Market",
                                    Category: "Food",
                                    Date: today,
                                  },
                                ],
                              }),
                            },
                          ],
                        },
                      },
                    ],
                  }),
                  { status: 200, headers: { "content-type": "application/json" } },
                );
              }
              return originalFetch(url);
            };

            const validPng = await sharp({
              create: {
                width: 8,
                height: 8,
                channels: 3,
                background: { r: 240, g: 240, b: 240 },
              },
            })
              .png()
              .toBuffer();

            const pngForm = new FormData();
            pngForm.append(
              "file",
              new Blob([validPng], { type: "image/png" }),
              "receipt.png",
            );
            const resPng = await extractImageRoute.POST(
              new Request("http://localhost/api/extract-image", {
                method: "POST",
                body: pngForm,
              }),
            );
            assert.equal(resPng.status, 200, await resPng.clone().text());
            const jsonPng = await resPng.json();
            assert.equal(jsonPng.Items.length, 1);
            assert.equal(jsonPng.Items[0].Amount, 145.5);
            assert.equal(jsonPng.Items[0].Category, "Food");

            const validJpeg = await sharp({
              create: {
                width: 8,
                height: 8,
                channels: 3,
                background: { r: 200, g: 220, b: 240 },
              },
            })
              .jpeg()
              .toBuffer();

            const jpegForm = new FormData();
            jpegForm.append(
              "file",
              new Blob([validJpeg], { type: "image/jpeg" }),
              "receipt.jpg",
            );
            const resJpeg = await extractImageRoute.POST(
              new Request("http://localhost/api/extract-image", {
                method: "POST",
                body: jpegForm,
              }),
            );
            assert.equal(resJpeg.status, 200, await resJpeg.clone().text());
            const jsonJpeg = await resJpeg.json();
            assert.equal(jsonJpeg.Items.length, 1);
            assert.equal(geminiCalls, 2);
          },
        );

        await t.test(
          "resetLedgerData clears Phase 3 wallets, debts, reminderPreference, pushSubscriptions, and category monthlyLimit",
          async () => {
            await prisma.pushSubscription.create({
              data: {
                userId: owner,
                endpoint: `https://push.qa.invalid/${randomUUID()}`,
                p256dh: "p256dh-reset",
                auth: "auth-reset",
              },
            });

            await accountActs.resetLedgerData("RESET", ctx);

            assert.equal(await prisma.wallet.count({ where: { userId: owner } }), 0);
            assert.equal(await prisma.debt.count({ where: { userId: owner } }), 0);
            assert.equal(
              await prisma.reminderPreference.count({ where: { userId: owner } }),
              0,
            );
            assert.equal(
              await prisma.pushSubscription.count({ where: { userId: owner } }),
              0,
            );
            const catsAfter = await prisma.category.findMany({
              where: { userId: owner },
            });
            assert.ok(catsAfter.every((c) => c.monthlyLimit === null));
          },
        );
      });
    } finally {
      globalThis.fetch = originalFetch;
      if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = originalGeminiKey;
      await prisma.user.deleteMany({ where: { id: owner } });
      await prisma.$disconnect();
    }
  },
);
