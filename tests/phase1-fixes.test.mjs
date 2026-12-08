import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const {
  openCycleHorizon,
  periodBounds,
  periodStatistics,
  dayDifference,
  cents,
} = load("../src/lib/finance.ts");
const { csvEntry, csvHeader } = load("../src/lib/ledger-csv.ts");
const { CATEGORY_ARABIC, categoryLabel, matchingCategoriesForSearch } = load(
  "../src/lib/i18n/categories.ts",
);
const { localizeError, isConnectionError } = load(
  "../src/lib/i18n/error-messages.ts",
);

const entry = (
  date,
  amount,
  kind = "expense",
  category = "Food",
  additional = {},
) => ({
  id: "fixture",
  description: "Lunch",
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

const baseCycle = {
  id: "c",
  mode: "monthly",
  month: "2026-11",
  income: 1000,
  budget: 1000,
  sadqaGoal: 0,
  isActive: true,
};

test("category breakdown percentages are 0..1 fractions summing to ~1.0 (not 100.0)", () => {
  const stats = periodStatistics(
    baseCycle,
    [
      entry("2026-11-01", 60, "expense", "Food"),
      entry("2026-11-02", 30, "expense", "Transportation"),
      entry("2026-11-03", 10, "expense", "Sadqa"),
    ],
    [],
    "2026-11-05",
    periodBounds(baseCycle),
  );
  const byCategory = Object.fromEntries(
    stats.breakdown.map((b) => [b.category, b.percent]),
  );
  assert.equal(byCategory.Food, 0.6);
  assert.equal(byCategory.Transportation, 0.3);
  assert.equal(byCategory.Sadqa, 0.1);
  const sum = stats.breakdown.reduce((acc, item) => acc + item.percent, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `Expected ~1.0, got ${sum}`);

  const uneven = periodStatistics(
    baseCycle,
    [
      entry("2026-11-01", 33.33, "expense", "Food"),
      entry("2026-11-02", 33.33, "expense", "Transportation"),
      entry("2026-11-03", 33.34, "expense", "Lifestyle"),
    ],
    [],
    "2026-11-05",
    periodBounds(baseCycle),
  );
  const unevenSum = uneven.breakdown.reduce((acc, item) => acc + item.percent, 0);
  assert.ok(Math.abs(unevenSum - 1) < 1e-9, `Expected ~1.0, got ${unevenSum}`);
});

test("openCycleHorizon + periodStatistics(..., horizonEnd) computes daysLeft, safeDaily, pacing, spentToday, and paceDelta", () => {
  const custom = {
    id: "open-payday",
    mode: "custom",
    month: null,
    startDate: "2026-11-25",
    endDate: null,
    income: 3000,
    budget: 3000,
    sadqaGoal: 0,
    isActive: true,
  };
  const asOf = "2026-12-04";
  const horizon = openCycleHorizon("2026-11-25", asOf);
  assert.equal(horizon, "2026-12-24");

  const stats = periodStatistics(
    custom,
    [
      entry("2026-12-04", 200, "expense", "Food"),
      entry("2026-12-04", 50, "expense", "Sadqa"),
    ],
    [],
    asOf,
    { start: "2026-11-25", end: null },
    [],
    horizon,
  );
  assert.equal(stats.totals.daysLeft, 21);
  assert.equal(stats.totals.spentToday, 200);
  assert.equal(stats.totals.available, 2800);
  assert.equal(stats.totals.safeDaily, 133.33);
  assert.equal(stats.pacing.length, 30);

  const duration = dayDifference("2026-11-25", horizon) + 1;
  const expectedIdeal = Math.round(
    cents(3000) * (dayDifference(asOf, horizon) / duration),
  );
  assert.equal(stats.totals.paceDelta, (cents(2800) - expectedIdeal) / 100);

  const zeroBudget = periodStatistics(
    { ...custom, budget: 0 },
    [],
    [],
    asOf,
    { start: "2026-11-25", end: null },
    [],
    horizon,
  );
  assert.equal(zeroBudget.totals.paceDelta, null);

  const outside = periodStatistics(
    custom,
    [],
    [],
    "2026-12-26",
    { start: "2026-11-25", end: null },
    [],
    horizon,
  );
  assert.equal(outside.totals.daysLeft, null);
  assert.equal(outside.totals.paceDelta, null);
});

test("CSV Signed Amount column uses - for outflows and + for receipts, and Arabic categories stay consistent", () => {
  const enHead = csvHeader(false);
  const arHead = csvHeader(true);
  assert.match(enHead, /"Kind","Signed Amount"\r\n$/);
  assert.match(arHead, /"نوع القيد","المبلغ بالإشارة"\r\n$/);

  const expenseRow = csvEntry(
    entry("2026-11-01", 12.5, "expense", "Food"),
    "EGP",
    false,
  );
  const commitmentRow = csvEntry(
    entry("2026-11-01", 300, "commitment", "Bills"),
    "EGP",
    false,
  );
  const transferRow = csvEntry(
    entry("2026-11-01", 50, "transfer", "Savings"),
    "EGP",
    false,
  );
  const receiptRow = csvEntry(
    entry("2026-11-01", 600.25, "receipt", "Bank income"),
    "EGP",
    false,
  );

  assert.match(expenseRow, /,12\.50,"EGP","2026-11","expense",-12\.50\r\n$/);
  assert.match(commitmentRow, /,300\.00,"EGP","2026-11","commitment",-300\.00\r\n$/);
  assert.match(transferRow, /,50\.00,"EGP","2026-11","transfer",-50\.00\r\n$/);
  assert.match(receiptRow, /,600\.25,"EGP","2026-11","receipt",\+600\.25\r\n$/);

  for (const [key, arLabel] of Object.entries(CATEGORY_ARABIC)) {
    assert.equal(categoryLabel(key, true), arLabel);
    assert.equal(categoryLabel(key, false), key);
    const arCsv = csvEntry(entry("2026-11-01", 5, "expense", key), "EGP", true);
    assert.ok(arCsv.includes(`"${arLabel}"`), `Missing Arabic label for ${key}`);
  }
  assert.ok(matchingCategoriesForSearch("اكل").includes("Food"));
  assert.ok(matchingCategoriesForSearch("مواصلات").includes("Transportation"));
  assert.ok(matchingCategoriesForSearch("صدقه").includes("Sadqa"));
});

test("localizeError maps English server and validation errors to Egyptian Arabic when ar === true", () => {
  const samples = [
    "Unauthorized",
    "Confirm your ledger currency in Account before making changes",
    "The currency of an existing ledger cannot be changed",
    "Choose an available category",
    "This month already has a budget",
    "This financial period overlaps",
    "This cycle has insufficient available allowance",
    "The savings balance cannot cover this reversal",
    "This occurrence has already been paid",
    "End date precedes start date",
    "Use at most two decimal places",
    "Enter a positive amount",
    "Failed to fetch",
    "Request timed out",
  ];
  for (const msg of samples) {
    const arMsg = localizeError(new Error(msg), true);
    assert.notEqual(arMsg, msg);
    assert.match(arMsg, /[\u0600-\u06FF]/, `Expected Arabic text for "${msg}", got "${arMsg}"`);
  }

  const zodLike = { issues: [{ message: "Enter a positive amount" }] };
  assert.match(localizeError(zodLike, true), /أكبر من صفر/);

  const leakedSql = new Error("PrismaClientKnownRequestError: SELECT * FROM \"User\"");
  const safeEn = localizeError(leakedSql, false);
  const safeAr = localizeError(leakedSql, true);
  assert.ok(!/prisma|select/i.test(safeEn));
  assert.ok(!/prisma|select/i.test(safeAr));

  // Gate 2 regression: single-line SQL & constraint errors redacted in English mode
  const singleLineSql = new Error("SELECT id, email FROM users WHERE id = 1");
  const constraintErr = new Error(
    'duplicate key value violates unique constraint "Wallet_userId_name_key"',
  );
  assert.equal(localizeError(singleLineSql, false), "Something went wrong. Please try again.");
  assert.equal(localizeError(constraintErr, false), "Something went wrong. Please try again.");

  // Gate 2 regression: "Invalid offline queue entry" is NOT misclassified as a network error
  assert.equal(isConnectionError(new Error("Invalid offline queue entry")), false);
  assert.equal(
    localizeError(new Error("Invalid offline queue entry"), false),
    "Invalid offline queue entry.",
  );
  assert.equal(
    localizeError(new Error("Invalid offline queue entry"), true),
    "بيانات العملية غير مكتملة للحفظ أوفلاين.",
  );

  // Gate 2 regression: Phase 2/3 Arabic error localizations + Transfer category label
  for (const msg of [
    "A wallet with this name already exists",
    "Settlement amount exceeds remaining debt balance",
    "Type RESET to confirm clearing your ledger",
  ]) {
    const arMsg = localizeError(new Error(msg), true);
    assert.notEqual(arMsg, msg);
    assert.match(arMsg, /[\u0600-\u06FF]/, `Expected Arabic text for "${msg}", got "${arMsg}"`);
  }
  assert.equal(categoryLabel("Transfer", true), "تحويل بين المحافظ");
});

test("public/offline-draft.js falls back to masareef:last-owner when masareef:tab-owner is cleared and blocks owner mismatch", async () => {
  const scriptSource = await readFile(
    new URL("../public/offline-draft.js", import.meta.url),
    "utf8",
  );
  const createStorage = (initial = {}) => {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    };
  };
  const runOfflineScript = ({ session, disk }) => {
    const elements = new Map();
    const makeEl = (id) => {
      const listeners = new Map();
      const el = {
        id,
        value: "",
        textContent: "",
        hidden: id === "draft",
        addEventListener: (type, fn) => listeners.set(type, fn),
        trigger: (type) =>
          listeners.get(type)?.({ preventDefault: () => {} }),
      };
      elements.set(id, el);
      return el;
    };
    for (const id of [
      "title",
      "explain",
      "return",
      "language",
      "heading",
      "amount-label",
      "note-label",
      "date-label",
      "save",
      "status",
      "amount",
      "description",
      "date",
      "draft",
    ]) {
      makeEl(id);
    }
    const sandbox = {
      document: {
        cookie: "masareef-language=en",
        documentElement: { lang: "", dir: "" },
        getElementById: (id) => elements.get(id),
      },
      sessionStorage: session,
      localStorage: disk,
      crypto: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
      Intl,
      Date,
      Error,
      JSON,
    };
    vm.runInNewContext(scriptSource, sandbox);
    return { elements };
  };

  // Fallback to masareef:last-owner when masareef:tab-owner is absent
  const draftKey = "masareef:draft:owner-1";
  const disk = createStorage({
    "masareef:last-owner": "owner-1",
    [draftKey]: JSON.stringify({
      mode: "manual",
      amount: "25",
      description: "Tea",
      date: "2026-12-01",
    }),
  });
  const session = createStorage({});
  const { elements } = runOfflineScript({ session, disk });
  assert.equal(elements.get("draft").hidden, false);
  assert.equal(elements.get("amount").value, "25");
  assert.equal(elements.get("description").value, "Tea");

  elements.get("amount").value = "30";
  elements.get("draft").trigger("submit");
  assert.match(elements.get("status").textContent, /Draft saved/);
  assert.equal(JSON.parse(disk.getItem(draftKey)).amount, "30");

  // Owner mismatch blocks save and preserves existing draft
  session.setItem("masareef:tab-owner", "owner-2");
  elements.get("amount").value = "999";
  elements.get("draft").trigger("submit");
  assert.match(
    elements.get("status").textContent,
    /could not save the draft/i,
  );
  assert.equal(JSON.parse(disk.getItem(draftKey)).amount, "30");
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
  "Phase 1 DB fixes: open cycle nextCycleStart, Arabic/numeral search, sorted cursors, bank-SMS lastPaidDate, and filtered CSV export",
  { skip: !testUrl },
  async (t) => {
    process.env.DATABASE_URL = verifiedDbUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const sessionFile = fileURLToPath(
      new URL("support/finance-session.mjs", import.meta.url),
    );
    const dbLoad = createJiti(import.meta.url, {
      alias: { "@/lib/session": sessionFile, "@": src },
      tryNative: false,
    });
    const { asOwner } = dbLoad(sessionFile);
    const { prisma } = dbLoad("../src/lib/prisma.ts");
    const { periodFacts, readLedger } = dbLoad("../src/lib/finance-db.ts");
    const acts = dbLoad("../src/lib/actions.ts");
    const bankPending = dbLoad("../src/lib/bank-pending.ts");
    const exportRoute = dbLoad("../src/app/api/transactions/export/route.ts");

    const owners = await Promise.all([
      prisma.user.create({ data: { email: randomUUID() + "@qa.invalid" } }),
    ]);
    const owner = owners[0].id;
    const ctx = { ownerId: owner, currency: "EGP" };

    try {
      await asOwner(owner, async () => {
        await t.test(
          "open custom cycle does not self-match nextCycleStart in periodFacts",
          async () => {
            const cycleRow = await prisma.budgetCycle.create({
              data: {
                userId: owner,
                mode: "custom",
                startDate: new Date("2026-11-25T12:00:00Z"),
                endDate: null,
                isActive: true,
                income: 3000,
                budget: 2000,
                sadqaGoal: 0,
              },
            });
            const serialized = {
              id: cycleRow.id,
              mode: "custom",
              month: null,
              startDate: "2026-11-25",
              endDate: null,
              isActive: true,
              income: 3000,
              budget: 2000,
              sadqaGoal: 0,
            };
            const emptyPlans = {
              installments: [],
              recurringExpenses: [],
              gameyas: [],
            };
            const facts = await prisma.$transaction((tx) =>
              periodFacts(
                tx,
                owner,
                serialized,
                { start: "2026-11-25", end: null },
                "2026-12-04",
                emptyPlans,
              ),
            );
            // If it self-matched, daysLeft would be null and pacing would be empty/truncated
            assert.equal(facts.totals.daysLeft, 21);
            assert.equal(facts.pacing.length, 30);

            // Adding a later custom cycle bounds the earlier open cycle to day before next start
            await prisma.budgetCycle.create({
              data: {
                userId: owner,
                mode: "custom",
                startDate: new Date("2026-12-10T12:00:00Z"),
                endDate: null,
                isActive: false,
                income: 3000,
                budget: 2000,
                sadqaGoal: 0,
              },
            });
            const bounded = await prisma.$transaction((tx) =>
              periodFacts(
                tx,
                owner,
                serialized,
                { start: "2026-11-25", end: null },
                "2026-12-04",
                emptyPlans,
              ),
            );
            assert.equal(bounded.totals.daysLeft, 6);
            assert.equal(bounded.pacing.length, 15);
          },
        );

        await t.test(
          "ledgerWhere supports Arabic category search, Arabic-Indic numerals, and sorted cursor pagination",
          async () => {
            const rows = [
              { date: "2026-11-01", description: "Bakery item", category: "Food", amount: 50 },
              { date: "2026-11-02", description: "Bus ticket", category: "Transportation", amount: 12.5 },
              { date: "2026-11-03", description: "Cinema pass", category: "Lifestyle", amount: 200 },
              { date: "2026-11-04", description: "Charity box", category: "Sadqa", amount: 25 },
              { date: "2026-11-05", description: "Dinner tie", category: "Food", amount: 200 },
            ];
            for (let i = 0; i < rows.length; i++) {
              await acts.createTransaction(rows[i], "p1-seed-" + i, ctx);
            }

            const foodSearch = await readLedger(owner, { search: "أكل" });
            assert.equal(foodSearch.totalCount, 2);
            assert.ok(foodSearch.items.every((x) => x.category === "Food"));

            const alefNormalized = await readLedger(owner, { search: "اكل" });
            assert.equal(alefNormalized.totalCount, 2);

            const transportSearch = await readLedger(owner, { search: "مواصلات" });
            assert.equal(transportSearch.totalCount, 1);
            assert.equal(transportSearch.items[0].description, "Bus ticket");

            const sadqaNormalized = await readLedger(owner, { search: "صدقه" });
            assert.equal(sadqaNormalized.totalCount, 1);
            assert.equal(sadqaNormalized.items[0].category, "Sadqa");

            const arabicIndicAmount = await readLedger(owner, { search: "٥٠" });
            assert.equal(arabicIndicAmount.totalCount, 1);
            assert.equal(arabicIndicAmount.items[0].amount, 50);

            // Disjoint cursor pagination across all 4 sort modes
            for (const sort of ["newest", "oldest", "highest", "lowest"]) {
              const collected = [];
              let cursor;
              do {
                const page = await readLedger(owner, { sort, limit: 2, cursor });
                collected.push(...page.items);
                cursor = page.nextCursor ?? undefined;
              } while (cursor);
              assert.equal(collected.length, 5);
              assert.equal(new Set(collected.map((x) => x.id)).size, 5);

              if (sort === "newest") {
                for (let i = 1; i < collected.length; i++) {
                  assert.ok(collected[i - 1].date >= collected[i].date);
                }
              } else if (sort === "oldest") {
                for (let i = 1; i < collected.length; i++) {
                  assert.ok(collected[i - 1].date <= collected[i].date);
                }
              } else if (sort === "highest") {
                for (let i = 1; i < collected.length; i++) {
                  assert.ok(collected[i - 1].amount >= collected[i].amount);
                }
              } else if (sort === "lowest") {
                for (let i = 1; i < collected.length; i++) {
                  assert.ok(collected[i - 1].amount <= collected[i].amount);
                }
              }
            }

            // Cursor from one sort mode is rejected for another sort mode
            const newestPage = await readLedger(owner, { sort: "newest", limit: 2 });
            assert.ok(newestPage.nextCursor);
            await assert.rejects(
              readLedger(owner, { sort: "highest", limit: 2, cursor: newestPage.nextCursor }),
              /Invalid cursor/,
            );
          },
        );

        await t.test(
          "bank SMS linking to an older commitment occurrence preserves a newer lastPaidDate",
          async () => {
            const bill = await acts.createRecurringExpense(
              {
                name: "Fiber internet",
                amount: 300,
                billingCycle: "monthly",
                startDate: "2026-01-01",
                dueDay: 1,
              },
              "p1-bill",
              ctx,
            );
            await acts.payOccurrence(
              "recurring",
              bill.id,
              "2026-11-01",
              "p1-pay-nov",
              ctx,
            );
            const afterNov = await prisma.recurringExpense.findUniqueOrThrow({
              where: { id: bill.id },
            });
            const expectedLatestPaidDate = afterNov.lastPaidDate
              .toISOString()
              .slice(0, 10);
            assert.ok(expectedLatestPaidDate > "2026-10-01");

            const queued = await bankPending.importBankSms(
              {
                sender: "ExampleBank",
                text: "Card purchase of EGP 300.00 at Fiber Co on 01/10/2026.",
              },
              "p1-sms-oct",
              ctx,
            );
            assert.equal(queued.status, "queued");
            assert.ok(queued.alert);
            await bankPending.approveBankMessage(
              queued.alert.id,
              {
                direction: "expense",
                amount: 300,
                currency: "EGP",
                postedOn: "2026-10-01",
                description: "Fiber internet",
                category: "Bills",
                commitment: {
                  kind: "recurring",
                  id: bill.id,
                  dueDate: "2026-10-01",
                },
              },
              "p1-sms-approve",
              ctx,
            );

            const afterOctLink =
              await prisma.recurringExpense.findUniqueOrThrow({
                where: { id: bill.id },
              });
            assert.equal(
              afterOctLink.lastPaidDate.toISOString().slice(0, 10),
              expectedLatestPaidDate,
            );
          },
        );

        await t.test(
          "/api/transactions/export honors category, kind, from, to, and search filters",
          async () => {
            await prisma.transaction.create({
              data: {
                userId: owner,
                date: new Date("2026-11-06T12:00:00Z"),
                postedOn: new Date("2026-11-06T00:00:00Z"),
                amount: 750,
                description: "Client refund receipt",
                category: "Bank income",
                kind: "receipt",
              },
            });

            const resFiltered = await exportRoute.GET(
              new Request(
                "http://localhost/api/transactions/export?language=en&ownerId=" +
                  owner +
                  "&category=Food&from=2026-11-02&to=2026-11-06",
              ),
            );
            assert.equal(resFiltered.status, 200);
            const csvFiltered = await resFiltered.text();
            assert.match(csvFiltered, /"Signed Amount"\r\n/);
            assert.ok(csvFiltered.includes("Dinner tie"));
            assert.ok(!csvFiltered.includes("Bakery item"));
            assert.ok(!csvFiltered.includes("Bus ticket"));
            assert.match(csvFiltered, /-200\.00/);

            const resKind = await exportRoute.GET(
              new Request(
                "http://localhost/api/transactions/export?language=en&ownerId=" +
                  owner +
                  "&kind=receipt",
              ),
            );
            assert.equal(resKind.status, 200);
            const csvKind = await resKind.text();
            assert.ok(csvKind.includes("Client refund receipt"));
            assert.ok(!csvKind.includes("Dinner tie"));
            assert.match(csvKind, /\+750\.00/);

            const resSearch = await exportRoute.GET(
              new Request(
                "http://localhost/api/transactions/export?language=en&ownerId=" +
                  owner +
                  "&search=" +
                  encodeURIComponent("٥٠"),
              ),
            );
            assert.equal(resSearch.status, 200);
            const csvSearch = await resSearch.text();
            assert.ok(csvSearch.includes("Bakery item"));
            assert.ok(!csvSearch.includes("Bus ticket"));

            const resBadDates = await exportRoute.GET(
              new Request(
                "http://localhost/api/transactions/export?language=en&ownerId=" +
                  owner +
                  "&from=2026-11-10&to=2026-11-01",
              ),
            );
            assert.equal(resBadDates.status, 400);
          },
        );
      });
    } finally {
      await prisma.user.deleteMany({ where: { id: owner } });
      await prisma.$disconnect();
    }
  },
);
