import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const {
  periodBounds,
  periodStatistics,
  calendarReport,
  agendaForPeriod,
  addDays,
  cairoDate,
} = load("../src/lib/finance.ts");
const { normalizeVoiceDraft } = load("../src/lib/voice.ts");
const { EGYPTIAN_BANK_PRESETS } = load("../src/lib/bank-format-presets.ts");
const { validateBankPattern, previewBankFormat } = load(
  "../src/lib/bank-format-parser.ts",
);
const { normalizeBankSender } = load("../src/lib/bank-sender.ts");

const entry = (
  date,
  amount,
  kind = "expense",
  category = "Food",
  additional = {},
) => ({
  id: "fixture-" + Math.random(),
  description: "Item",
  date,
  amount,
  kind,
  category,
  sourceType: null,
  sourceId: null,
  dueDate: null,
  fundingCycleId: null,
  createdAt: date + "T12:00:00Z",
  ...additional,
});

const cycle = {
  id: "c",
  mode: "monthly",
  month: "2026-11",
  income: 1000,
  budget: 500,
  sadqaGoal: 100,
  isActive: true,
};

test("refund accounting reduces net spent/cashOut, raises available, leaves receipts untouched, and handles Sadqa refunds", () => {
  const stats = periodStatistics(
    cycle,
    [
      entry("2026-11-05", 100, "expense", "Food"),
      entry("2026-11-05", 40, "refund", "Food"),
      entry("2026-11-05", 50, "expense", "Transportation"),
      entry("2026-11-05", 30, "expense", "Sadqa"),
      entry("2026-11-05", 10, "refund", "Sadqa"),
      entry("2026-11-05", 200, "receipt", "Bank income"),
      entry("2026-11-06", 20, "expense", "Lifestyle"),
      entry("2026-11-06", 20, "refund", "Lifestyle"),
    ],
    [],
    "2026-11-05",
    periodBounds(cycle),
  );
  assert.equal(stats.totals.spent, 110);
  assert.equal(stats.totals.sadqaSpent, 20);
  assert.equal(stats.totals.cashOut, 130);
  assert.equal(stats.totals.receipts, 200);
  assert.equal(stats.totals.available, 390);
  assert.equal(stats.totals.spentToday, 110);

  const byCategory = Object.fromEntries(
    stats.breakdown.map((b) => [b.category, b.total]),
  );
  assert.deepEqual(byCategory, {
    Food: 60,
    Transportation: 50,
    Sadqa: 20,
  });
  assert.equal("Lifestyle" in byCategory, false);
  const pctSum = stats.breakdown.reduce((acc, b) => acc + b.percent, 0);
  assert.ok(Math.abs(pctSum - 1) < 1e-9);

  const report = calendarReport(
    [cycle],
    [
      entry("2026-11-05", 100, "expense", "Food"),
      entry("2026-11-05", 40, "refund", "Food"),
      entry("2026-11-05", 30, "expense", "Sadqa"),
      entry("2026-11-05", 10, "refund", "Sadqa"),
      entry("2026-11-05", 200, "receipt", "Bank income"),
    ],
    "2026-11-10",
  );
  const nov = report.months.find((m) => m.month === "2026-11");
  assert.equal(nov.cashOut, 80);
  assert.equal(nov.totalSpent, 80);
  assert.equal(nov.receipts, 200);
  assert.equal(report.lifetime.allTimeSadqa, 20);
  assert.equal(nov.categoryBreakdown.Sadqa, 20);
  assert.equal(nov.categoryBreakdown.Food, 60);
  assert.equal(nov.topCategory.name, "Food");
});

test("agendaForPeriod supports biweekly, quarterly, semiannual billing cycles and skips paused Gameya", () => {
  const occurrences = agendaForPeriod(
    {
      installments: [],
      recurringExpenses: [
        {
          id: "bi",
          name: "Cleaner",
          amount: 150,
          billingCycle: "biweekly",
          dueDay: 1,
          category: "Bills",
          isActive: true,
          startDate: "2026-01-01",
          archived: false,
        },
        {
          id: "qtr",
          name: "Water",
          amount: 200,
          billingCycle: "quarterly",
          dueDay: 10,
          category: "Bills",
          isActive: true,
          startDate: "2026-01-10",
          archived: false,
        },
        {
          id: "semi",
          name: "Car service",
          amount: 900,
          billingCycle: "semiannual",
          dueDay: 15,
          category: "Bills",
          isActive: true,
          startDate: "2026-01-15",
          archived: false,
        },
      ],
      gameyas: [
        {
          id: "g-active",
          name: "Active pool",
          monthlyShare: 500,
          totalMonths: 5,
          paidMonths: 0,
          openingPaidMonths: 0,
          payoutMonth: 3,
          payoutAmount: 2500,
          isReceived: false,
          isActive: true,
          startDate: "2026-01-05",
          archived: false,
        },
        {
          id: "g-paused",
          name: "Paused pool",
          monthlyShare: 500,
          totalMonths: 5,
          paidMonths: 0,
          openingPaidMonths: 0,
          payoutMonth: 3,
          payoutAmount: 2500,
          isReceived: false,
          isActive: false,
          startDate: "2026-01-05",
          archived: false,
        },
      ],
    },
    "2026-01-01",
    "2026-09-30",
    [],
  );

  assert.deepEqual(
    occurrences
      .filter((o) => o.commitmentId === "bi" && o.dueDate <= "2026-02-01")
      .map((o) => o.dueDate),
    ["2026-01-01", "2026-01-15", "2026-01-29"],
  );
  assert.deepEqual(
    occurrences
      .filter((o) => o.commitmentId === "qtr")
      .map((o) => o.dueDate),
    ["2026-01-10", "2026-04-10", "2026-07-10"],
  );
  assert.deepEqual(
    occurrences
      .filter((o) => o.commitmentId === "semi")
      .map((o) => o.dueDate),
    ["2026-01-15", "2026-07-15"],
  );
  assert.ok(occurrences.some((o) => o.commitmentId === "g-active"));
  assert.ok(!occurrences.some((o) => o.commitmentId === "g-paused"));
});

test("normalizeVoiceDraft omits Kind on expense and preserves receipt/refund Kind", () => {
  const categories = ["Food", "Transportation", "Not Settled"];
  const draft = normalizeVoiceDraft(
    JSON.stringify({
      Items: [
        {
          Amount: 35,
          Description: "Koshary",
          Category: "Food",
          Date: "2026-11-10",
          Kind: "expense",
        },
        {
          Amount: 500,
          Description: "Freelance payout",
          Category: "Not Settled",
          Date: "2026-11-10",
          Kind: "income",
        },
        {
          Amount: 40,
          Description: "Store cashback",
          Category: "Food",
          Date: "2026-11-10",
          Kind: "refund",
        },
      ],
    }),
    "note",
    categories,
    "2026-11-10",
  );
  assert.equal(draft.Items.length, 3);
  assert.equal(Object.hasOwn(draft.Items[0], "Kind"), false);
  assert.equal(draft.Items[1].Kind, "receipt");
  assert.equal(draft.Items[2].Kind, "refund");
});

test("EGYPTIAN_BANK_PRESETS validate cleanly and match their own sample alerts", () => {
  assert.ok(EGYPTIAN_BANK_PRESETS.length >= 7);
  for (const preset of EGYPTIAN_BANK_PRESETS) {
    assert.equal(
      validateBankPattern(preset.format.pattern).ok,
      true,
      `Invalid pattern in preset ${preset.id}`,
    );
    assert.ok(
      normalizeBankSender(preset.format.sender),
      `Invalid sender in preset ${preset.id}`,
    );
    const preview = previewBankFormat(
      preset.sampleMessage,
      preset.format.sender,
      "2026-11-19",
      preset.format,
    );
    assert.equal(
      preview.ok,
      true,
      `Preset ${preset.id} did not match its sample`,
    );
  }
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
  "Phase 2 DB features: commitments, cycles, goals, bulk/undo, categories, bank auto-learning, BYOK 401 fallback, and resetLedgerData",
  { skip: !testUrl },
  async (t) => {
    process.env.DATABASE_URL = verifiedDbUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    process.env.MASAREEF_KEYS_SECRET =
      process.env.MASAREEF_KEYS_SECRET || randomBytes(32).toString("hex");

    const src = fileURLToPath(new URL("../src", import.meta.url));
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
    const bankPending = dbLoad("../src/lib/bank-pending.ts");
    const accountActs = routeLoad("../src/lib/account-actions.ts");
    const extractRoute = routeLoad("../src/app/api/extract/route.ts");
    const transcribeRoute = routeLoad("../src/app/api/transcribe/route.ts");

    const ownerRow = await prisma.user.create({
      data: { email: randomUUID() + "@qa.invalid" },
    });
    const owner = ownerRow.id;
    const ctx = { ownerId: owner, currency: "EGP" };
    const today = cairoDate();
    const currentMonth = today.slice(0, 7);

    const originalFetch = globalThis.fetch;
    const originalGeminiKey = process.env.GEMINI_API_KEY;

    try {
      await asOwner(owner, async () => {
        await t.test(
          "overdueOccurrences, commitment updates, variable payOccurrence, and payOffInstallment",
          async () => {
            await acts.saveBudgetCycle(
              {
                mode: "monthly",
                month: currentMonth,
                income: 5000,
                budget: 3000,
                sadqaGoal: 0,
              },
              undefined,
              "p2-cur-cycle",
              ctx,
            );
            const pastStart = addDays(currentMonth + "-01", -25);
            const oldBill = await acts.createRecurringExpense(
              {
                name: "Old internet",
                amount: 250,
                billingCycle: "monthly",
                startDate: pastStart,
                dueDay: Number(pastStart.slice(8)),
              },
              "p2-old-bill",
              ctx,
            );
            const ov = await acts.getFinanceOverview();
            const overdueMatch = ov.overdueOccurrences.find(
              (o) => o.commitmentId === oldBill.id,
            );
            assert.ok(overdueMatch, "Expected overdue occurrence in overview");

            const paidCustom = await acts.payOccurrence(
              "recurring",
              oldBill.id,
              overdueMatch.dueDate,
              "p2-var-pay",
              ctx,
              { amount: 265, paidOn: today },
            );
            assert.equal(paidCustom.amount, 265);
            assert.equal(paidCustom.date, today);

            const updatedRec = await acts.updateRecurringExpense(
              oldBill.id,
              { billingCycle: "quarterly", isActive: false },
              ctx,
            );
            assert.equal(updatedRec.billingCycle, "quarterly");
            assert.equal(updatedRec.isActive, false);

            const inst = await acts.createInstallment(
              {
                name: "Laptop",
                totalAmount: 1000,
                monthlyAmount: 250,
                totalMonths: 4,
                openingPaidMonths: 1,
                provider: "ValU",
                startDate: today,
              },
              "p2-inst",
              ctx,
            );
            assert.equal(inst.paidMonths, 1);
            const editedInst = await acts.updateInstallment(
              inst.id,
              { notes: "Zero interest", status: "paused" },
              ctx,
            );
            assert.equal(editedInst.notes, "Zero interest");
            assert.equal(editedInst.status, "paused");

            const payoff = await acts.payOffInstallment(
              inst.id,
              "p2-payoff",
              ctx,
            );
            assert.equal(payoff.transaction.amount, 750);
            assert.equal(payoff.installment.status, "completed");
            assert.equal(payoff.installment.paidMonths, 4);
            await assert.rejects(
              acts.payOffInstallment(inst.id, "p2-payoff-2", ctx),
              /already completed/,
            );

            const gam = await acts.createGameya(
              {
                name: "Office pool",
                monthlyShare: 300,
                totalMonths: 4,
                payoutMonth: 2,
                payoutAmount: 1200,
                openingPaidMonths: 1,
                startDate: today,
              },
              "p2-gam",
              ctx,
            );
            assert.equal(gam.paidMonths, 1);
            const editedGam = await acts.updateGameya(
              gam.id,
              { isActive: false, payoutAmount: 1400 },
              ctx,
            );
            assert.equal(editedGam.isActive, false);
            assert.equal(editedGam.payoutAmount, 1400);
          },
        );

        await t.test(
          "repeatLastCycle carries over surplus and clamps deficit >= 0",
          async () => {
            const sep = await acts.saveBudgetCycle(
              {
                mode: "monthly",
                month: "2025-09",
                income: 2000,
                budget: 1000,
                sadqaGoal: 50,
              },
              undefined,
              "p2-sep",
              ctx,
            );
            await acts.createTransaction(
              {
                date: "2025-09-10",
                amount: 300,
                description: "Sep groceries",
                category: "Food",
              },
              "p2-sep-tx",
              ctx,
            );
            const oct = await acts.repeatLastCycle(
              { mode: "monthly", month: "2025-10" },
              { carryOverSurplus: true },
              "p2-repeat-surplus",
              ctx,
            );
            // Sep budget 1000 + available 700 = 1700
            assert.equal(oct.budget, 1700);
            assert.equal(oct.income, 2000);

            // Deficit scenario: spend 2500 in Oct (available = -800) -> repeat to Nov with budget 500?
            // Wait: prev.budget (1700) + available (-800) = 900; spend 4000 -> available = -2300 -> 1700 + (-2300) clamped to 0!
            await acts.createTransaction(
              {
                date: "2025-10-10",
                amount: 4000,
                description: "Oct emergency",
                category: "Food",
              },
              "p2-oct-tx",
              ctx,
            );
            const nov = await acts.repeatLastCycle(
              { mode: "monthly", month: "2025-11" },
              { carryOverSurplus: true },
              "p2-repeat-deficit",
              ctx,
            );
            assert.equal(nov.budget, 0);
            await acts.deleteBudgetCycle(sep.id, ctx);
            await acts.deleteBudgetCycle(oct.id, ctx);
            await acts.deleteBudgetCycle(nov.id, ctx);
          },
        );

        await t.test(
          "withdrawGoal, goal withdrawal reversal on deleteTransaction, restoreDeletedTransaction, bulkUpdate/bulkDelete",
          async () => {
            const g = await acts.createGoal(
              { title: "Emergency", targetAmount: 1000 },
              "p2-goal",
              ctx,
            );
            await acts.depositGoal(g.id, 200, "p2-dep", null, ctx);
            const wd = await acts.withdrawGoal(g.id, 75, "p2-wd", null, ctx);
            assert.equal(wd.goal.currentAmount, 125);
            assert.equal(wd.transaction.kind, "receipt");

            await assert.rejects(
              acts.withdrawGoal(g.id, 200, "p2-wd-over", null, ctx),
              /savings balance/,
            );

            const delWd = await acts.deleteTransaction(wd.transaction.id, ctx);
            assert.equal(delWd.success, true);
            const goalsAfter = await acts.getGoals();
            assert.equal(
              goalsAfter.find((item) => item.id === g.id).currentAmount,
              200,
            );

            const exp = await acts.createTransaction(
              {
                date: today,
                amount: 45,
                description: "Notes snack",
                category: "Food",
                kind: "expense",
                notes: "Extra spicy",
              },
              "p2-exp-notes",
              ctx,
            );
            assert.equal(exp.notes, "Extra spicy");
            const removed = await acts.deleteTransaction(exp.id, ctx);
            assert.ok(removed.deleted);
            const restored = await acts.restoreDeletedTransaction(
              removed.deleted,
              ctx,
            );
            assert.equal(restored.description, "Notes snack");
            assert.equal(restored.notes, "Extra spicy");
            assert.equal(restored.amount, 45);

            const exp2 = await acts.createTransaction(
              {
                date: today,
                amount: 30,
                description: "Second item",
                category: "Food",
              },
              "p2-exp-2",
              ctx,
            );
            const bulkUp = await acts.bulkUpdateTransactions(
              [restored.id, exp2.id],
              { category: "Transportation", kind: "refund" },
              ctx,
            );
            assert.equal(bulkUp.count, 2);

            const bulkDel = await acts.bulkDeleteTransactions(
              [restored.id, exp2.id],
              ctx,
            );
            assert.equal(bulkDel.count, 2);
          },
        );

        await t.test(
          "restoreDeletedTransaction restores deleted goal withdrawal, gameya payout, and payOffInstallment",
          async () => {
            // 1) Deleted goal withdrawal (receipt) -> decrements Goal.currentAmount and keeps sourceType: "goal"
            const gRestore = await acts.createGoal(
              { title: "Restore Goal", targetAmount: 1000 },
              "p2-goal-res",
              ctx,
            );
            await acts.depositGoal(gRestore.id, 300, "p2-goal-res-dep", null, ctx);
            const wdRes = await acts.withdrawGoal(
              gRestore.id,
              120,
              "p2-goal-res-wd",
              null,
              ctx,
            );
            assert.equal(wdRes.goal.currentAmount, 180);
            const delWdRes = await acts.deleteTransaction(wdRes.transaction.id, ctx);
            assert.equal(
              (await acts.getGoals()).find((item) => item.id === gRestore.id).currentAmount,
              300,
            );
            const restoredWd = await acts.restoreDeletedTransaction(
              delWdRes.deleted,
              ctx,
            );
            assert.equal(restoredWd.kind, "receipt");
            assert.equal(restoredWd.sourceType, "goal");
            assert.equal(restoredWd.sourceId, gRestore.id);
            assert.equal(
              (await acts.getGoals()).find((item) => item.id === gRestore.id).currentAmount,
              180,
            );

            // 2) Deleted gameya payout (receipt) -> sets isReceived: true and keeps sourceType: "gameya"
            const gamRes = await acts.createGameya(
              {
                name: "Restore Pool",
                monthlyShare: 200,
                totalMonths: 3,
                payoutMonth: 2,
                payoutAmount: 600,
                startDate: today,
              },
              "p2-gam-res",
              ctx,
            );
            const payoutTx = await acts.receiveGameya(
              gamRes.id,
              "p2-gam-res-pay",
              ctx,
            );
            assert.equal(
              (await acts.getGameyas()).find((item) => item.id === gamRes.id).isReceived,
              true,
            );
            const delPayout = await acts.deleteTransaction(payoutTx.id, ctx);
            assert.equal(
              (await acts.getGameyas()).find((item) => item.id === gamRes.id).isReceived,
              false,
            );
            const restoredPayout = await acts.restoreDeletedTransaction(
              delPayout.deleted,
              ctx,
            );
            assert.equal(restoredPayout.kind, "receipt");
            assert.equal(restoredPayout.sourceType, "gameya");
            assert.equal(restoredPayout.sourceId, gamRes.id);
            assert.equal(
              (await acts.getGameyas()).find((item) => item.id === gamRes.id).isReceived,
              true,
            );

            // 3) Deleted payOffInstallment (dueDate: null) -> marks installment completed with paidMonths: totalMonths
            const instRes = await acts.createInstallment(
              {
                name: "Restore Phone",
                totalAmount: 900,
                monthlyAmount: 300,
                totalMonths: 3,
                startDate: today,
              },
              "p2-inst-res",
              ctx,
            );
            const payoffRes = await acts.payOffInstallment(
              instRes.id,
              "p2-inst-res-payoff",
              ctx,
            );
            assert.equal(payoffRes.transaction.dueDate, null);
            const delPayoff = await acts.deleteTransaction(
              payoffRes.transaction.id,
              ctx,
            );
            const afterDelInst = (await acts.getInstallments()).find(
              (item) => item.id === instRes.id,
            );
            assert.equal(afterDelInst.status, "active");
            assert.equal(afterDelInst.paidMonths, 0);

            const restoredPayoff = await acts.restoreDeletedTransaction(
              delPayoff.deleted,
              ctx,
            );
            assert.equal(restoredPayoff.kind, "commitment");
            assert.equal(restoredPayoff.sourceType, "installment");
            assert.equal(restoredPayoff.dueDate, null);
            const afterRestoreInst = (await acts.getInstallments()).find(
              (item) => item.id === instRes.id,
            );
            assert.equal(afterRestoreInst.status, "completed");
            assert.equal(afterRestoreInst.paidMonths, 3);
          },
        );

        await t.test(
          "transactional updateCategory rename, hardDeleteCategory, and mergeCategories",
          async () => {
            const coffee = await acts.createCategory(
              { name: "Coffee", color: "#554433" },
              ctx,
            );
            await acts.createTransaction(
              {
                date: today,
                amount: 55,
                description: "Latte",
                category: "Coffee",
              },
              "p2-coffee-tx",
              ctx,
            );
            const renamed = await acts.updateCategory(
              coffee.id,
              { name: "Cafes" },
              ctx,
            );
            assert.equal(renamed.name, "Cafes");
            const ledgerCafes = await acts.listLedger({ category: "Cafes" });
            assert.equal(ledgerCafes.totalCount, 1);

            await assert.rejects(
              acts.hardDeleteCategory(coffee.id, ctx),
              /entries|Merge|Archive/i,
            );

            const foodCat = (await acts.getCategories()).find(
              (c) => c.name === "Food",
            );
            await acts.mergeCategories(coffee.id, foodCat.id, ctx);
            assert.equal(
              (await acts.listLedger({ category: "Cafes" })).totalCount,
              0,
            );

            const unused = await acts.createCategory(
              { name: "DisposableCat" },
              ctx,
            );
            await acts.hardDeleteCategory(unused.id, ctx);
            assert.equal(
              (await acts.getCategories()).some((c) => c.id === unused.id),
              false,
            );
          },
        );

        await t.test(
          "MerchantRule auto-learning, suggestedCategory, possibleDuplicate against Transaction, reopenDeniedBankAlert, and bulkDecideBankAlerts",
          async () => {
            const q1 = await bankPending.importBankSms(
              {
                sender: "ExampleBank",
                text: "Card purchase of EGP 120.00 at Carrefour Maadi on 19/11/2026.",
              },
              "p2-sms-1",
              ctx,
            );
            assert.equal(q1.status, "queued");
            await bankPending.approveBankMessage(
              q1.alert.id,
              {
                direction: "expense",
                amount: 120,
                currency: "EGP",
                postedOn: "2026-11-19",
                description: "Carrefour Maadi",
                category: "Food",
              },
              "p2-sms-app-1",
              ctx,
            );
            const rule = await prisma.merchantRule.findUnique({
              where: {
                userId_merchantKey: {
                  userId: owner,
                  merchantKey: "carrefour maadi",
                },
              },
            });
            assert.equal(rule.category, "Food");

            // Second SMS to same merchant gets suggestedCategory
            const q2 = await bankPending.importBankSms(
              {
                sender: "ExampleBank",
                text: "Card purchase of EGP 90.00 at Carrefour Maadi on 20/11/2026.",
              },
              "p2-sms-2",
              ctx,
            );
            const pendingList = await bankPending.listPendingBankMessages(
              {},
              owner,
            );
            const item2 = pendingList.items.find((x) => x.id === q2.alert.id);
            assert.equal(item2.suggestedCategory, "Food");

            // Cross-check manual Transaction for possibleDuplicate
            await acts.createTransaction(
              {
                date: "2026-11-22",
                amount: 185,
                description: "Manual grocery",
                category: "Food",
              },
              "p2-dup-tx",
              ctx,
            );
            const qDup = await bankPending.importBankSms(
              {
                sender: "ExampleBank",
                text: "Card purchase of EGP 185.00 at Grocery Hub on 22/11/2026.",
              },
              "p2-sms-dup",
              ctx,
            );
            assert.equal(qDup.alert.possibleDuplicate, true);

            // Deny & restore from Reviewed
            await bankPending.denyBankMessage(qDup.alert.id, "p2-deny", ctx);
            const reviewed = await bankPending.listReviewedBankMessages(
              {},
              owner,
            );
            assert.ok(reviewed.items.some((x) => x.id === qDup.alert.id));
            const reopened = await bankPending.restoreDeniedBankMessage(
              qDup.alert.id,
              ctx,
            );
            assert.equal(reopened.status, "pending");

            // Bulk approve 409 guard when an incomplete/foreign alert is included
            const qIncomplete = await bankPending.importBankSms(
              {
                sender: "ExampleBank",
                text: "Card purchase of USD 15.00 at Abroad Shop on 22/11/2026.",
              },
              "p2-sms-usd",
              ctx,
            );
            await assert.rejects(
              bankPending.bulkDecideBankMessages(
                [q2.alert.id, qIncomplete.alert.id],
                "approve",
                { category: "Food" },
                "p2-bulk-bad",
                ctx,
              ),
              (err) => err.status === 409,
            );

            // Bulk approve succeeds atomically for valid EGP alerts
            const bulkOk = await bankPending.bulkDecideBankMessages(
              [q2.alert.id, qDup.alert.id],
              "approve",
              { category: "Food" },
              "p2-bulk-ok",
              ctx,
            );
            assert.equal(bulkOk.count, 2);

            // Bulk deny remaining USD alert
            const bulkDeny = await bankPending.bulkDecideBankMessages(
              [qIncomplete.alert.id],
              "deny",
              {},
              "p2-bulk-deny",
              ctx,
            );
            assert.equal(bulkDeny.count, 1);
          },
        );
      });

      await backendCtx.run(owner, async () => {
        await t.test(
          "BYOK 401/403 falls back to server GEMINI_API_KEY with warning: personal_key_auth_failed",
          async () => {
            await accountActs.setIntegrationKey(
              "groq",
              "gsk_invalid_personal_key_123456",
              ctx,
            );
            process.env.GEMINI_API_KEY = "server-gemini-fallback-fixture";

            globalThis.fetch = async (url) => {
              const target = String(url);
              if (target.includes("api.groq.com")) {
                return new Response(JSON.stringify({ error: "Unauthorized" }), {
                  status: 401,
                  headers: { "Content-Type": "application/json" },
                });
              }
              if (target.includes("generativelanguage.googleapis.com")) {
                const payload = target.includes("extract")
                  ? "{}"
                  : null;
                void payload;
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
                                    Amount: 45,
                                    Description: "Fallback coffee",
                                    Category: "Food",
                                    Date: today,
                                    Kind: "expense",
                                  },
                                ],
                              }),
                            },
                          ],
                        },
                      },
                    ],
                  }),
                  {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                  },
                );
              }
              throw new Error("Unexpected fetch: " + target);
            };

            const extractRes = await extractRoute.POST(
              new Request("http://localhost/api/extract", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: "45 coffee", language: "en" }),
              }),
            );
            assert.equal(extractRes.status, 200);
            const extractJson = await extractRes.json();
            assert.equal(extractJson.warning, "personal_key_auth_failed");
            assert.equal(extractJson.Items[0].Description, "Fallback coffee");

            // Also test /api/transcribe 401 fallback
            globalThis.fetch = async (url) => {
              const target = String(url);
              if (target.includes("api.groq.com")) {
                return new Response("unauthorized", { status: 401 });
              }
              if (target.includes("generativelanguage.googleapis.com")) {
                return new Response(
                  JSON.stringify({
                    candidates: [
                      { content: { parts: [{ text: "45 coffee" }] } },
                    ],
                  }),
                  {
                    status: 200,
                    headers: { "Content-Type": "application/json" },
                  },
                );
              }
              throw new Error("Unexpected fetch: " + target);
            };

            // Minimal valid RIFF/WAV header (>= 12 bytes)
            const wavHeader = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "latin1");
            const form = new FormData();
            form.append(
              "file",
              new Blob([wavHeader], { type: "audio/wav" }),
              "note.wav",
            );
            form.append("language", "en");
            const trRes = await transcribeRoute.POST(
              new Request("http://localhost/api/transcribe", {
                method: "POST",
                body: form,
              }),
            );
            assert.equal(trRes.status, 200);
            const trJson = await trRes.json();
            assert.equal(trJson.warning, "personal_key_auth_failed");
            assert.equal(trJson.text, "45 coffee");
          },
        );

        await t.test(
          "resetLedgerData clears financial tables and unlocks currency while preserving user and categories",
          async () => {
            await accountActs.resetLedgerData("RESET", ctx);
            assert.equal(
              await prisma.transaction.count({ where: { userId: owner } }),
              0,
            );
            assert.equal(
              await prisma.budgetCycle.count({ where: { userId: owner } }),
              0,
            );
            assert.equal(
              await prisma.bankAlert.count({ where: { userId: owner } }),
              0,
            );
            assert.equal(
              await prisma.merchantRule.count({ where: { userId: owner } }),
              0,
            );
            const userAfter = await prisma.user.findUniqueOrThrow({
              where: { id: owner },
            });
            assert.equal(userAfter.currencyLockedAt, null);
            assert.ok(
              (await prisma.category.count({ where: { userId: owner } })) > 0,
            );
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
