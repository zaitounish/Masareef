import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createJiti } from "jiti";

const testUrl = process.env.MASAREEF_TEST_DATABASE_URL;
function verifiedUrl() {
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
  "upgrade preserves a populated old schema and remains compatible with legacy money writes",
  { skip: !testUrl },
  async () => {
    const client = new pg.Client({ connectionString: verifiedUrl() });
    await client.connect();
    try {
      await client.query("BEGIN");
      const tempSchema = "test_" + randomUUID().replaceAll("-", "");
      await client.query("CREATE SCHEMA " + tempSchema);
      await client.query("SET LOCAL search_path TO " + tempSchema);
      const migration = async (name) => {
        const file = new URL(
          "../prisma/migrations/" + name + "/migration.sql",
          import.meta.url,
        );
        const sql = (await readFile(file, "utf8"))
          .replace(/^BEGIN;\s*/, "")
          .replace(/COMMIT;\s*$/, "");
        await client.query(sql);
      };
      await migration("20261118000000_baseline");
      await client.query(
        `INSERT INTO "User" ("id","email","updatedAt") VALUES ('owner','fixture@example.invalid',now())`,
      );
      await client.query(
        `INSERT INTO "Transaction" ("id","userId","date","amount","description","category","updatedAt") VALUES ('t','owner','2026-10-31 22:30', 2.35,'Metro','Transportation',now())`,
      );
      await client.query(
        `INSERT INTO "MonthlySettings" ("id","userId","month","income","budget","sadqaGoal","updatedAt") VALUES ('m','owner','2026-11',100.10,0,0,now())`,
      );
      await client.query(
        `INSERT INTO "Goal" ("id","userId","title","targetAmount","currentAmount","updatedAt") VALUES ('g','owner','Trip',150,84.45,now())`,
      );
      await migration("20261119000000_ledger");
      await migration("20261119010000_currency_confirmation");
      await migration("20261119020000_currency_lock");
      const row = (
        await client.query(
          `SELECT "postedOn"::text AS day,"amountExact"::text AS amount FROM "Transaction" WHERE id='t'`,
        )
      ).rows[0];
      assert.deepEqual(row, { day: "2026-11-01", amount: "2.35" });
      assert.equal(
        (
          await client.query(
            `SELECT "budgetExact"::text AS amount FROM "BudgetCycle"`,
          )
        ).rows[0].amount,
        "0.00",
      );
      assert.equal(
        (
          await client.query(
            `SELECT "currentAmountExact"::text AS saved FROM "Goal"`,
          )
        ).rows[0].saved,
        "84.45",
      );
      assert.equal(
        (await client.query(`SELECT "currencyConfirmedAt" FROM "User"`)).rows[0]
          .currencyConfirmedAt,
        null,
      );
      await client.query(`UPDATE "Transaction" SET amount=2.45 WHERE id='t'`);
      assert.equal(
        (
          await client.query(
            `SELECT "amountExact"::text AS value FROM "Transaction"`,
          )
        ).rows[0].value,
        "2.45",
      );
      await client.query(
        `UPDATE "Transaction" SET "amountExact"=2.55 WHERE id='t'`,
      );
      assert.equal(
        (await client.query(`SELECT amount FROM "Transaction"`)).rows[0].amount,
        2.55,
      );
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  },
);

test(
  "financial application actions agree with the committed ledger under retries and contention",
  { skip: !testUrl },
  async () => {
    process.env.DATABASE_URL = verifiedUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const sessionFile = fileURLToPath(
      new URL("support/finance-session.mjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: { "@/lib/session": sessionFile, "@": src },
      tryNative: false,
    });
    const { asOwner } = load(sessionFile);
    const acts = load("../src/lib/actions.ts");
    const { prisma } = load("../src/lib/prisma.ts");
    const { cairoDate, monthDay } = load("../src/lib/finance.ts");
    const today = cairoDate(),
      month = today.slice(0, 7);
    const user = await prisma.user.create({
      data: { email: randomUUID() + "@qa.invalid" },
    });
    const other = await prisma.user.create({
      data: { email: randomUUID() + "@qa.invalid" },
    });
    try {
      await asOwner(user.id, async () => {
        await asOwner(other.id, async () => {
          const staleTab = { ownerId: user.id, currency: "EGP" };
          await assert.rejects(
            acts.createTransaction({ date: today, description: "Wrong account", amount: 8, category: "Food" }, "wrong-ledger", staleTab),
            /account or currency changed/,
          );
          await assert.rejects(
            acts.saveBudgetCycle({ mode: "monthly", month, income: 90, budget: 30, sadqaGoal: 0 }, undefined, "wrong-budget", staleTab),
            /account or currency changed/,
          );
          assert.equal((await acts.listLedger()).totalCount, 0);
          assert.equal((await acts.getFinanceOverview()).currencyLocked, false);
          const only = await acts.createTransaction(
            {
              date: today,
              description: "Only one",
              amount: 1,
              category: "Food",
            },
            "only-one",
          );
          await acts.deleteTransaction(only.id);
          assert.equal((await acts.listLedger()).totalCount, 0);
          assert.equal((await acts.getFinanceOverview()).currencyLocked, true);
          await assert.rejects(acts.updateCurrency("USD"));
        });
        const first = await acts.getFinanceOverview();
        assert.equal(first.ownerId, user.id);
        assert.equal(first.activeCycle, null);
        assert.equal(first.currencyLocked, false);
        assert.ok(first.categories.some((c) => c.name === "Transportation"));
        await acts.updateCurrency("EUR");
        const draft = {
          date: today,
          description: "Metro",
          amount: 2.35,
          category: "Transportation",
        };
        const originalContext = { ownerId: first.ownerId, currency: first.currency };
        await assert.rejects(
          acts.bulkCreateTransactions([draft], "ride", originalContext),
          /account or currency changed/,
        );
        const refreshed = await acts.getFinanceOverview();
        assert.equal(refreshed.currency, "EUR");
        assert.equal(refreshed.currencyLocked, false);
        assert.equal((await acts.listLedger()).totalCount, 0);
        const confirmed = { ownerId: refreshed.ownerId, currency: refreshed.currency };
        const [a, b] = await Promise.all([
          acts.createTransaction(draft, "ride", confirmed),
          acts.createTransaction(draft, "ride", confirmed),
        ]);
        assert.equal(a.id, b.id);
        await assert.rejects(
          acts.createTransaction({ ...draft, amount: 6 }, "ride"),
        );
        await assert.rejects(acts.updateCurrency("USD"));
        assert.equal((await acts.getFinanceOverview()).totals.cashOut, 2.35);
        assert.equal((await acts.listLedger()).totalCount, 1);
        const period = {
          mode: "monthly",
          month,
          income: 150,
          budget: 100,
          sadqaGoal: 0,
        };
        const [cycle, sameCycle] = await Promise.all([
          acts.saveBudgetCycle(period, undefined, "first-budget"),
          acts.saveBudgetCycle(period, undefined, "first-budget"),
        ]);
        assert.equal(sameCycle.id, cycle.id);
        await assert.rejects(
          acts.saveBudgetCycle({ ...period, income: 85 }, undefined, "second-budget"),
          /already has a budget/,
        );
        assert.equal((await acts.getMonthlySettings(month)).income, 150);
        await assert.rejects(acts.createBudgetCycle({ ...period, income: 145 }), /already has a budget/);
        assert.equal((await acts.upsertMonthlySettings({ month, income: 125 })).income, 125);
        assert.equal((await acts.saveBudgetCycle(period, cycle.id, "edit-budget")).income, 150);
        const bill = await acts.createRecurringExpense(
          {
            name: "Bus pass",
            amount: 10,
            billingCycle: "monthly",
            startDate: today,
            dueDay: Number(today.slice(8)),
          },
          "bill",
        );
        const before = await acts.getFinanceOverview();
        assert.equal(before.totals.reserved, 10);
        assert.equal(before.totals.available, 87.65);
        const [p1, p2] = await Promise.all([
          acts.payOccurrence("recurring", bill.id, today, "payment1"),
          acts.payOccurrence("recurring", bill.id, today, "payment2"),
        ]);
        assert.equal(p1.id, p2.id);
        const paid = await acts.getFinanceOverview();
        assert.equal(paid.totals.reserved, 0);
        assert.equal(paid.totals.available, 87.65);
        assert.equal(paid.totals.cashOut, 12.35);
        await assert.rejects(acts.updateTransaction(p1.id, { amount: 20 }));
        const g = await acts.createGoal(
          { title: "Trip", targetAmount: 300, targetDate: today },
          "goal",
        );
        await Promise.all([
          acts.depositGoal(g.id, 5, "outside-a"),
          acts.depositGoal(g.id, 5, "outside-b"),
        ]);
        await Promise.all([
          acts.sweepGoal(cycle.id, g.id, "sweep"),
          acts.sweepGoal(cycle.id, g.id, "sweep"),
        ]);
        const swept = await acts.getFinanceOverview();
        assert.equal(swept.totals.available, 0);
        assert.equal(swept.goals[0].currentAmount, 97.65);
        await assert.rejects(acts.sweepGoal(cycle.id, g.id, "second-sweep"));
        await acts.deleteTransaction(p1.id);
        const reversed = await acts.getFinanceOverview();
        assert.equal(reversed.totals.available, 0);
        assert.equal(reversed.totals.reserved, 10);
        assert.equal(
          (await acts.updateGoal(g.id, { targetDate: null })).targetDate,
          undefined,
        );
        const pool = await acts.createGameya(
          {
            name: "Family",
            monthlyShare: 5,
            totalMonths: 3,
            payoutMonth: 1,
            payoutAmount: 15,
            startDate: today,
          },
          "family",
        );
        const r1 = await acts.receiveGameya(pool.id, "receive"),
          r2 = await acts.receiveGameya(pool.id, "receive2");
        assert.equal(r1.id, r2.id);
        assert.equal((await acts.getFinanceOverview()).totals.receipts, 15);
        await acts.deleteTransaction(r1.id);
        assert.equal((await acts.getGameyas())[0].isReceived, false);
        const cat = await acts.createCategory({ name: "Books" });
        await acts.createTransaction(
          { ...draft, category: "Books" },
          "reading",
        );
        await acts.archiveCategory(cat.id);
        assert.equal(
          (await acts.listLedger({ category: "Books" })).totalCount,
          1,
        );
        await assert.rejects(
          acts.createTransaction(
            { ...draft, category: "Books" },
            "invalid-archive",
          ),
        );
        await acts.deleteGoal(g.id);
        assert.equal(
          (await acts.getFinanceOverview()).totals.savingsTransfers,
          87.65,
        );
        const firstPage = await acts.listLedger({ limit: 2 });
        const secondPage = await acts.listLedger({
          limit: 2,
          cursor: firstPage.nextCursor,
        });
        assert.ok(firstPage.nextCursor);
        assert.ok(
          secondPage.items.every(
            (t) => !firstPage.items.some((p) => p.id === t.id),
          ),
        );
        const report = await acts.getAllTimeMonthlySummary();
        assert.equal(
          report.lifetime.totalTransactions,
          (await acts.listLedger()).totalCount,
        );
        assert.equal(report.lifetime.allTimeIncome, 150);
        assert.equal(report.lifetime.allTimeSpent, 4.7);
        assert.equal(monthDay(month, 1), month + "-01");
        await asOwner(other.id, async () => {
          assert.equal((await acts.listLedger()).totalCount, 0);
          await assert.rejects(acts.listLedger({}, user.id), /account changed/);
          await assert.rejects(acts.getAllTimeMonthlySummary(user.id), /account changed/);
          assert.equal((await acts.listLedger({}, other.id)).totalCount, 0);
          await assert.rejects(acts.updateTransaction(a.id, { amount: 50 }));
          await assert.rejects(acts.getFinanceOverview(cycle.id));
        });
      });
    } finally {
      await prisma.user.deleteMany({
        where: { id: { in: [user.id, other.id] } },
      });
      await prisma.$disconnect();
    }
  },
);

test(
  "CSV streams the entire account and preserves the Cairo date and cents beyond the page boundary",
  { skip: !testUrl },
  async () => {
    process.env.DATABASE_URL = verifiedUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const sessionFile = fileURLToPath(
      new URL("support/finance-session.mjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: { "@/lib/session": sessionFile, "@": src },
      tryNative: false,
    });
    const { asOwner } = load(sessionFile),
      { prisma } = load("../src/lib/prisma.ts");
    const report = load("../src/app/api/transactions/export/route.ts");
    const accounts = await Promise.all(
      [1, 2].map(() =>
        prisma.user.create({ data: { email: randomUUID() + "@qa.invalid" } }),
      ),
    );
    try {
      const rows = Array.from({ length: 325 }, (_, i) => ({
        userId: accounts[0].id,
        date: new Date("2026-10-31T22:30:00Z"),
        description: "Coffee " + i,
        category: "Food",
        amount: 0.49,
      }));
      await prisma.transaction.createMany({ data: rows });
      await prisma.transaction.create({
        data: {
          ...rows[0],
          userId: accounts[1].id,
          description: "Other account item",
        },
      });
      await asOwner(accounts[0].id, async () => {
        const stale = await report.GET(new Request("http://localhost/api/transactions/export?ownerId=" + accounts[1].id));
        assert.equal(stale.status, 409);
        assert.match(stale.headers.get("content-type"), /application\/json/);
        assert.match(stale.headers.get("cache-control"), /no-store/);
        const result = await report.GET(
          new Request("http://localhost/api/transactions/export?language=en&ownerId=" + accounts[0].id),
        );
        assert.equal(result.status, 200);
        const data = Buffer.from(await result.arrayBuffer());
        assert.deepEqual([...data.subarray(0, 3)], [239, 187, 191]);
        const text = data.toString("utf8"),
          lines = text.trim().split("\r\n");
        assert.equal(lines.length, 326);
        assert.equal(new Set(lines.slice(1)).size, 325);
        assert.match(
          text,
          /"2026-11-01","Coffee \d+","Food",0.49,"EGP","2026-11"/,
        );
        assert.ok(!text.includes("Other account item"));
      });
    } finally {
      await prisma.user.deleteMany({
        where: { id: { in: accounts.map((a) => a.id) } },
      });
      await prisma.$disconnect();
    }
  },
);
