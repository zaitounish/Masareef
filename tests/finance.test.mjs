import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const {
  cairoDate,
  monthDay,
  periodBounds,
  openCycleHorizon,
  agendaForPeriod,
  periodStatistics,
  calendarReport,
} = load("../src/lib/finance.ts");
const { transactionSchema, goalSchema } = load("../src/lib/validation.ts");
const { csvEntry, csvHeader } = load("../src/lib/ledger-csv.ts");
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
const cycle = {
  id: "c",
  mode: "monthly",
  month: "2026-11",
  income: 100,
  budget: 80,
  sadqaGoal: 0,
  isActive: false,
};
const plans = { installments: [], recurringExpenses: [], gameyas: [] };

test("Cairo civil boundaries include daylight saving and exact calendar dates", () => {
  assert.equal(cairoDate("2026-10-31T22:30:00Z"), "2026-11-01");
  assert.equal(cairoDate("2026-07-31T21:30:00Z"), "2026-08-01");
  assert.equal(monthDay("2024-02", 31), "2024-02-29");
  assert.throws(() => cairoDate("2026-02-30"));
  assert.equal(
    transactionSchema.safeParse(entry("2026-11-01", 0.49)).success,
    true,
  );
  assert.equal(
    transactionSchema.safeParse(entry("2026-11-01", 0.499)).success,
    false,
  );
  assert.equal(
    goalSchema.safeParse({
      title: "Concert",
      targetAmount: 40,
      targetDate: "2027-01-02",
    }).success,
    true,
  );
});

test("daily pacing, cash out, Sadqa, reserves and savings use their own amounts", () => {
  const balances = periodStatistics(
    cycle,
    [
      entry("2026-11-01", 10.75),
      entry("2026-11-01", 2.25, "expense", "Sadqa"),
      entry("2026-11-01", 3, "receipt"),
      entry("2026-11-01", 5, "transfer", "Savings", { fundingCycleId: "c" }),
      entry("2026-11-01", 20, "transfer", "Savings"),
    ],
    [{ amount: 15, paid: false }],
    "2026-11-01",
    periodBounds(cycle),
  );
  assert.equal(balances.totals.spent, 10.75);
  assert.equal(balances.totals.cashOut, 13);
  assert.equal(balances.totals.receipts, 3);
  assert.equal(balances.totals.available, 49.25);
  assert.equal(balances.totals.daysLeft, 30);
  assert.equal(balances.pacing[0].remaining, 69.25);
  assert.equal(balances.pacing[1].remaining, null);
  assert.equal(
    balances.breakdown.reduce((n, c) => n + c.total, 0),
    13,
  );
  assert.equal(
    periodStatistics(
      { ...cycle, budget: 0 },
      [],
      [],
      "2026-11-01",
      periodBounds(cycle),
    ).totals.budget,
    0,
  );
  assert.equal(
    periodStatistics({ ...cycle, mode: "custom" }, [], [], "2026-11-01", {
      start: "2026-10-29",
      end: null,
    }).totals.safeDaily,
    null,
  );
});

test("weekly and annual occurrences use their anchors and final installments reconcile", () => {
  const schedule = {
    ...plans,
    installments: [
      {
        id: "i",
        name: "Bike",
        startDate: "2026-01-01",
        dueDay: 31,
        totalMonths: 3,
        monthlyAmount: 33.33,
        totalAmount: 100,
        openingPaidMonths: 0,
        status: "active",
      },
    ],
    recurringExpenses: [
      {
        id: "weekly",
        name: "Train",
        amount: 10,
        billingCycle: "weekly",
        startDate: "2026-01-01",
        dueDay: 1,
        isActive: true,
      },
      {
        id: "year",
        name: "License",
        amount: 120,
        billingCycle: "yearly",
        startDate: "2026-02-11",
        dueDay: 11,
        isActive: true,
      },
    ],
  };
  const events = agendaForPeriod(schedule, "2026-01-01", "2026-03-31", [
    {
      kind: "commitment",
      sourceType: "recurring",
      sourceId: "weekly",
      dueDate: "2026-01-08",
    },
  ]);
  assert.deepEqual(
    events
      .filter((x) => x.kind === "installment")
      .map((x) => [x.dueDate, x.amount]),
    [
      ["2026-01-31", 33.33],
      ["2026-02-28", 33.33],
      ["2026-03-31", 33.34],
    ],
  );
  assert.equal(
    events.filter(
      (x) => x.commitmentId === "weekly" && x.dueDate.startsWith("2026-01"),
    ).length,
    5,
  );
  assert.equal(events.filter((x) => x.paid).length, 1);
  assert.deepEqual(
    events.filter((x) => x.commitmentId === "year").map((x) => x.dueDate),
    ["2026-02-11"],
  );
});

test("calendar reports book a custom salary once and count aggregated source rows", () => {
  const custom = {
    ...cycle,
    mode: "custom",
    month: null,
    startDate: "2026-10-26",
    endDate: "2026-11-25",
  };
  const report = calendarReport(
    [custom],
    [
      { ...entry("2026-11-02", 7.35), count: 2 },
      entry("2026-11-03", 20, "receipt"),
      entry("2026-11-04", 5, "transfer"),
    ],
    "2026-11-04",
  );
  assert.equal(report.months.find((x) => x.month === "2026-10").income, 100);
  assert.equal(report.months.find((x) => x.month === "2026-11").income, 0);
  assert.equal(report.lifetime.allTimeIncome, 120);
  assert.equal(report.lifetime.allTimeNet, 112.65);
  assert.equal(report.lifetime.totalTransactions, 4);
  assert.equal(report.months[0].transfers, 5);
  const beforePayday = calendarReport([custom], [], "2026-10-25");
  assert.equal(beforePayday.lifetime.allTimeIncome, 0);
  assert.equal(beforePayday.months[0].budget, 80);
});

test("a scheduled Sadqa payment counts only toward its separate charity allocation", () => {
  const due = {
    kind: "recurring",
    commitmentId: "charity",
    name: "Food bank",
    category: "Sadqa",
    dueDate: "2026-11-01",
    amount: 20,
    paid: false,
  };
  const before = periodStatistics(
    cycle,
    [],
    [due],
    "2026-11-01",
    periodBounds(cycle),
  );
  const after = periodStatistics(
    cycle,
    [entry("2026-11-01", 20, "commitment", "Sadqa")],
    [{ ...due, paid: true }],
    "2026-11-01",
    periodBounds(cycle),
  );
  assert.equal(before.totals.available, 80);
  assert.equal(after.totals.available, 80);
  assert.equal(after.totals.cashOut, 20);
  assert.equal(after.totals.sadqaSpent, 20);
});

test("CSV preserves fractional pounds and quotes text, including spreadsheet formula prefixes", () => {
  const row = csvEntry(
    entry("2026-11-01", 0.49, "expense", 'He said "coffee"', {
      description: '=a,"b"',
    }),
    "EGP",
  );
  assert.match(row, /0\.49/);
  assert.match(row, /"'=a,""b"""/);
  assert.match(row, /"He said ""coffee"""/);
  assert.equal(csvHeader(true).charCodeAt(0), 0xfeff);
  const hardened = csvEntry(
    entry("2026-11-01", 10, "transfer", "Savings", {
      description: "\u00A0=CMD|calc",
    }),
    "EGP",
    true,
  );
  assert.match(hardened, /"'\u00A0=CMD\|calc"/);
  assert.match(hardened, /"ادخار"/);
  assert.match(hardened, /"تحويل"/);
  assert.match(
    csvEntry(entry("2026-11-01", 5, "expense", "Food", { description: "|calc" }), "EGP"),
    /"'\|calc"/,
  );
});

test("open-ended cycle horizon, full-date legacyPaidThrough, and Gam'eya separation stay accurate", () => {
  assert.equal(openCycleHorizon("2026-11-25", "2026-11-26"), "2026-12-24");
  assert.equal(
    openCycleHorizon("2026-11-25", "2026-11-26", "2026-12-20"),
    "2026-12-19",
  );
  const lateLegacy = agendaForPeriod(
    {
      installments: [],
      gameyas: [],
      recurringExpenses: [
        {
          id: "rent",
          name: "Rent",
          amount: 1000,
          billingCycle: "monthly",
          dueDay: 25,
          category: "Bills",
          isActive: true,
          startDate: "2026-01-01",
          legacyPaidThrough: "2026-02-02",
          archived: false,
        },
      ],
    },
    "2026-02-01",
    "2026-02-28",
    [],
  );
  assert.equal(lateLegacy.length, 1);
  assert.equal(lateLegacy[0].paid, false);

  const futureCycle = { ...cycle, id: "future", month: "2026-12" };
  const report = calendarReport(
    [cycle, futureCycle],
    [
      entry("2026-11-05", 100, "expense", "Food"),
      entry("2026-11-10", 500, "commitment", "Gam'eya", { sourceType: "gameya" }),
      entry("2026-11-20", 1500, "receipt", "Gam'eya", { sourceType: "gameya" }),
    ],
    "2026-11-29",
  );
  assert.equal(report.lifetime.allTimeIncome, 100);
  assert.equal(report.lifetime.allTimeSpent, 100);
  assert.equal(report.lifetime.allTimeGameyaPaid, 500);
  assert.equal(report.lifetime.allTimeGameyaReceived, 1500);
  assert.equal(report.lifetime.allTimeGameyaNet, 1000);
  assert.equal(report.lifetime.totalMonthsCount, 1);
  assert.equal(report.lifetime.avgMonthlySpend, 100);
});
