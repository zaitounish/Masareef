import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const testUrl = process.env.MASAREEF_TEST_DATABASE_URL;

test(
  "bank alert review against disposable PostgreSQL",
  { skip: !testUrl },
  async (t) => {
    const target = new URL(testUrl);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname));
    assert.match(
      target.pathname,
      /^\/masareef_(finance|test|qa)(_[a-z0-9]+)?$/,
    );
    process.env.DATABASE_URL = target.toString();
    process.env.NEXTAUTH_SECRET = "bank-pending-disposable-session-fixture";
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const session = fileURLToPath(
      new URL("./support/finance-session.mjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: { "@/lib/session": session, "@": src },
      tryNative: false,
    });
    const { asOwner } = load(session);
    const { prisma } = load("../src/lib/prisma.ts");
    const { intakeBankAlert } = load("../src/lib/bank-db.ts");
    const bank = load("../src/lib/bank-pending.ts");
    const ledger = load("../src/lib/actions.ts");
    const { cairoDate } = load("../src/lib/finance.ts");
    const today = cairoDate();
    const owners = await Promise.all(
      [1, 2].map(() =>
        prisma.user.create({ data: { email: randomUUID() + "@qa.invalid" } }),
      ),
    );
    const [owner, other] = owners.map((row) => row.id);
    const ctx = { ownerId: owner, currency: "EGP" };
    const expense = {
      direction: "expense",
      amount: 49.75,
      currency: "EGP",
      description: "Grocer",
      postedOn: today,
    };
    const review = { ...expense, category: "Food" };
    const device = await prisma.bankDeviceToken.create({
      data: {
        userId: owner,
        name: "QA handset",
        tokenHash: randomUUID(),
        tokenHint: "fixture",
        allowedSenders: ["BANK"],
        currency: "EGP",
      },
    });
    const deliver = (eventKey, candidate = expense, sender = "BANK") =>
      intakeBankAlert(
        owner,
        { source: "device", eventKey, sender, candidate },
        device.id,
      );
    try {
      await asOwner(owner, async () => {
        await t.test(
          "stable delivery retries retain denials and distinct equal purchases remain independent",
          async () => {
            const [one, retry] = await Promise.all([
              deliver("one"),
              deliver("one"),
            ]);
            assert.equal(retry.id, one.id);
            // 20261129000000_readiness_indexes locks currency on BankDeviceToken/BankAlert insert
            assert.equal(
              (await ledger.getFinanceOverview()).currencyLocked,
              true,
            );
            const two = await deliver("two");
            assert.notEqual(one.id, two.id);
            assert.equal(two.possibleDuplicate, true);
            assert.equal(
              (await bank.denyBankMessage(one.id, "deny", ctx)).status,
              "denied",
            );
            assert.equal((await deliver("one")).status, "denied");
            assert.equal(
              (await bank.approveBankMessage(one.id, review, "late", ctx))
                .status,
              "denied",
            );
            await assert.rejects(
              deliver("one", { ...expense, amount: 50 }),
              /different details/,
            );
            assert.equal((await ledger.listLedger()).totalCount, 0);
            assert.equal(await bank.countPendingBankMessages(owner), 1);
            const first = await deliver(undefined);
            const second = await deliver(undefined);
            assert.notEqual(first.id, second.id);
            const page = await bank.listPendingBankMessages(
              { search: "grocer", limit: 1 },
              owner,
            );
            const next = await bank.listPendingBankMessages(
              { search: "grocer", limit: 1, cursor: page.nextCursor },
              owner,
            );
            assert.equal(page.totalCount, 3);
            assert.notEqual(page.items[0].id, next.items[0].id);
            const unknown = {
              ...expense,
              amount: null,
              direction: null,
              reference: null,
            };
            const unresolved = await deliver(undefined, unknown);
            const repeated = await deliver(undefined, unknown);
            assert.notEqual(repeated.id, unresolved.id);
            assert.equal(repeated.possibleDuplicate, true);
          },
        );

        await t.test(
          "manual imports strip original text, ignore verification messages, and share the review queue",
          async () => {
            const ignored = await bank.importBankSms(
              { text: "Your verification code is 481905" },
              "otp",
              ctx,
            );
            assert.deepEqual(ignored, {
              status: "ignored",
              reason: "verification",
            });
            const message = {
              text: "Your card ending 4321 was debited EGP 12.50 at Grocer. Available balance EGP 456.23.",
              sender: "BANK",
            };
            const manual = await bank.importBankSms(message, "manual-one", ctx);
            assert.equal(manual.status, "queued");
            assert.equal(manual.alert.source, "manual");
            assert.equal(
              (await bank.importBankSms(message, "manual-one", ctx)).alert.id,
              manual.alert.id,
            );
            const persisted = await prisma.bankAlert.findUniqueOrThrow({
              where: { id: manual.alert.id },
            });
            assert.ok(!JSON.stringify(persisted).includes(message.text));
            assert.ok(!JSON.stringify(persisted).includes("456.23"));
            assert.ok(!JSON.stringify(persisted).includes("4321"));
          },
        );

        await t.test(
          "expense approval posts once, reversal cannot reopen delivery, and mixed decisions are atomic",
          async () => {
            const event = await deliver("approve");
            const [a, b] = await Promise.all([
              bank.approveBankMessage(event.id, review, "approve-1", ctx),
              bank.approveBankMessage(event.id, review, "approve-2", ctx),
            ]);
            assert.equal(a.transactionId, b.transactionId);
            assert.equal((await ledger.listLedger()).totalAmount, 49.75);
            await ledger.deleteTransaction(a.transactionId, ctx);
            assert.equal((await deliver("approve")).status, "reversed");
            assert.equal(
              (
                await bank.approveBankMessage(
                  event.id,
                  review,
                  "approve-again",
                  ctx,
                )
              ).status,
              "reversed",
            );
            assert.equal((await ledger.listLedger()).totalCount, 0);
            const disputed = await deliver("two-decisions");
            const outcomes = await Promise.all([
              bank.denyBankMessage(disputed.id, "racing-deny", ctx),
              bank.approveBankMessage(
                disputed.id,
                review,
                "racing-approve",
                ctx,
              ),
            ]);
            assert.equal(outcomes[0].status, outcomes[1].status);
            const actual = await prisma.transaction.count({
              where: { userId: owner, sourceId: disputed.id },
            });
            assert.equal(actual, outcomes[0].status === "approved" ? 1 : 0);
          },
        );

        await t.test(
          "review resolves unknown amounts, requires explicit foreign settlement, and rejects stale or foreign owners",
          async () => {
            const unclear = await deliver("unclear", {
              ...expense,
              amount: null,
              currency: "USD",
              postedOn: null,
            });
            assert.equal(unclear.amount, null);
            await assert.rejects(
              bank.approveBankMessage(
                unclear.id,
                { ...review, amount: null },
                "unclear",
                ctx,
              ),
            );
            await assert.rejects(
              bank.approveBankMessage(
                unclear.id,
                { ...review, currency: "USD" },
                "foreign",
                ctx,
              ),
              /ledger currency/,
            );
            await assert.rejects(
              bank.approveBankMessage(unclear.id, review, "unconfirmed", ctx),
              /settled amount/,
            );
            await assert.rejects(
              bank.approveBankMessage(unclear.id, review, "stale", {
                ...ctx,
                currency: "USD",
              }),
              /currency changed/,
            );
            await asOwner(other, async () => {
              const otherCtx = { ownerId: other, currency: "EGP" };
              await assert.rejects(
                bank.denyBankMessage(unclear.id, "wrong-owner", otherCtx),
                /not found/,
              );
              await assert.rejects(
                bank.approveBankMessage(unclear.id, review, "wrong-owner", ctx),
                /account changed/,
              );
              await assert.rejects(
                bank.listPendingBankMessages({}, owner),
                /account changed/,
              );
              assert.equal(await bank.countPendingBankMessages(other), 0);
            });
            const booked = await bank.approveBankMessage(
              unclear.id,
              { ...review, amount: 79.05, confirmedSettlement: true },
              "resolved",
              ctx,
            );
            assert.equal(booked.currency, "USD");
            assert.equal(booked.amount, null);
            assert.equal(
              Number(
                (
                  await prisma.transaction.findUniqueOrThrow({
                    where: { id: booked.transactionId },
                  })
                ).amount,
              ),
              79.05,
            );
          },
        );

        await t.test(
          "approved salary enters receipts once and denial of an already budgeted salary leaves cash unchanged",
          async () => {
            const cycle = await ledger.saveBudgetCycle({
              mode: "monthly",
              month: today.slice(0, 7),
              income: 1000,
              budget: 600,
              sadqaGoal: 0,
            });
            const before = await ledger.getFinanceOverview();
            const salary = {
              ...expense,
              amount: 300,
              direction: "income",
              description: "Salary",
            };
            const credit = await deliver("salary", salary);
            const approved = await bank.approveBankMessage(
              credit.id,
              salary,
              "new-income",
              ctx,
            );
            const after = await ledger.getFinanceOverview();
            assert.equal(after.activeCycle.id, cycle.id);
            assert.equal(after.totals.budget, before.totals.budget);
            assert.equal(after.totals.available, before.totals.available);
            assert.equal(after.totals.receipts - before.totals.receipts, 300);
            const existingSalary = await deliver("already-budgeted", salary);
            await bank.denyBankMessage(existingSalary.id, "covered", ctx);
            assert.equal(
              (await ledger.getAllTimeMonthlySummary()).lifetime.allTimeIncome,
              1300,
            );
            await ledger.deleteTransaction(approved.transactionId, ctx);
            assert.equal((await deliver("salary", salary)).status, "reversed");
            assert.equal(
              (await ledger.getAllTimeMonthlySummary()).lifetime.allTimeIncome,
              1000,
            );
          },
        );

        await t.test(
          "device intake rechecks sender, registered currency and revocation under the ledger lock",
          async () => {
            await assert.rejects(
              deliver("wrong-sender", expense, "OTHER"),
              /Sender unavailable/,
            );
            await prisma.bankDeviceToken.update({
              where: { id: device.id },
              data: { currency: "EUR" },
            });
            await assert.rejects(deliver("wrong-unit"), /currency changed/);
            await prisma.bankDeviceToken.update({
              where: { id: device.id },
              data: { revokedAt: new Date() },
            });
            await assert.rejects(deliver("one"), /Device unavailable/);
          },
        );
      });
    } finally {
      await prisma.user.deleteMany({
        where: { id: { in: owners.map((row) => row.id) } },
      });
      await prisma.$disconnect();
    }
  },
);
