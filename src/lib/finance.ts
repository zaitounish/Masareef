import type {
  AgendaInput,
  BudgetCycle,
  CommitmentKind,
  MonthlyRecord,
  MasterSheetSummary,
  Occurrence,
  PeriodTotals,
  Transaction,
} from "./types";

const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const DAY_MS = 86400000;
export function cairoDate(value: Date | string = new Date()): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (!validDay(value)) throw new Error("Invalid date");
    return value;
  }
  return dayFormat.format(new Date(value));
}
export function validDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}
export function sqlDay(value: string) {
  return new Date(cairoDate(value) + "T00:00:00Z");
}
export function dateColumn(value: Date) {
  return value.toISOString().slice(0, 10);
}
export function addDays(day: string, count: number) {
  return new Date(sqlDay(day).getTime() + count * DAY_MS)
    .toISOString()
    .slice(0, 10);
}
export function dayDifference(from: string, to: string) {
  return (sqlDay(to).getTime() - sqlDay(from).getTime()) / DAY_MS;
}
export function monthDay(month: string, day: number, offset = 0) {
  const ref = sqlDay(month + "-01");
  ref.setUTCMonth(ref.getUTCMonth() + offset + 1, 0);
  ref.setUTCDate(Math.min(day, ref.getUTCDate()));
  return dateColumn(ref);
}
export function periodBounds(
  cycle: Pick<BudgetCycle, "mode" | "month" | "startDate" | "endDate">,
): { start: string; end: string | null } {
  if (cycle.mode === "monthly" && cycle.month)
    return { start: cycle.month + "-01", end: monthDay(cycle.month, 31) };
  if (!cycle.startDate) throw Error("Missing cycle start");
  return {
    start: cairoDate(cycle.startDate),
    end: cycle.endDate ? cairoDate(cycle.endDate) : null,
  };
}
export function openCycleHorizon(
  start: string,
  today: string,
  nextCycleStart?: string | null,
): string {
  if (nextCycleStart && nextCycleStart > start) {
    const beforeNext = addDays(nextCycleStart, -1);
    if (beforeNext >= start) {
      return dayDifference(start, beforeNext) > 3660
        ? addDays(start, 3660)
        : beforeNext;
    }
  }
  const nextBoundary = monthDay(start.slice(0, 7), Number(start.slice(8, 10)), 1);
  const naturalEnd = addDays(nextBoundary, -1);
  if (naturalEnd >= start && naturalEnd >= today) return naturalEnd;
  return today >= start ? today : naturalEnd;
}
export function formatMoney(value: number, currency: string, language = "en") {
  return new Intl.NumberFormat(language === "ar-eg" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}
export function cents(value: number) {
  return Math.round(value * 100);
}
export function sumMoney<T>(items: T[], select: (item: T) => number) {
  return items.reduce((sum, item) => sum + cents(select(item)), 0) / 100;
}
export function isCashOut(t: Pick<Transaction, "kind">) {
  return t.kind === "expense" || t.kind === "commitment";
}
export function occurrenceKey(kind: string, id: string, day: string) {
  return [kind, id, day].join("|");
}
function monthIndex(day: string) {
  return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}
function firstMonthly(start: string, dueDay: number) {
  const month = start.slice(0, 7);
  const proposed = monthDay(month, dueDay);
  return proposed >= start ? proposed : monthDay(month, dueDay, 1);
}
export function agendaForPeriod(
  plans: AgendaInput,
  from: string,
  to: string,
  payments: Pick<Transaction, "kind" | "sourceType" | "sourceId" | "dueDate">[],
): Occurrence[] {
  if (to < from) return [];
  const paid = new Set(
    payments
      .filter((p) => p.kind === "commitment")
      .map((p) => occurrenceKey(p.sourceType!, p.sourceId!, p.dueDate!)),
  );
  const agenda: Occurrence[] = [];
  function add(
    kind: CommitmentKind,
    id: string,
    name: string,
    day: string,
    amount: number,
    legacyPaid: boolean,
    category: string,
  ) {
    agenda.push({
      kind,
      commitmentId: id,
      name,
      category,
      dueDate: day,
      amount,
      paid: legacyPaid || paid.has(occurrenceKey(kind, id, day)),
    });
  }
  function monthly(
    start: string,
    dueDay: number,
    months: number,
    visit: (day: string, index: number) => void,
    interval = 1,
  ) {
    let first = firstMonthly(start, dueDay);
    if (interval === 12 && first.slice(5, 7) !== start.slice(5, 7))
      first = monthDay(start.slice(0, 7), dueDay, 12);
    const firstMonth = first.slice(0, 7);
    let index = Math.max(
      0,
      Math.floor((monthIndex(from) - monthIndex(first)) / interval),
    );
    for (; index < months; index++) {
      const due = monthDay(firstMonth, dueDay, index * interval);
      if (due > to) break;
      if (due >= from) visit(due, index);
    }
  }
  for (const i of plans.installments) {
    if (i.archived || i.status === "paused" || i.status === "completed")
      continue;
    monthly(i.startDate, i.dueDay, i.totalMonths, (day, index) => {
      const left = Math.max(
        0,
        cents(i.totalAmount) - index * cents(i.monthlyAmount),
      );
      const due =
        index === i.totalMonths - 1
          ? left
          : Math.min(left, cents(i.monthlyAmount));
      if (due > 0)
        add(
          "installment",
          i.id,
          i.name,
          day,
          due / 100,
          index < i.openingPaidMonths,
          i.category,
        );
    });
  }
  for (const r of plans.recurringExpenses) {
    if (r.archived || !r.isActive) continue;
    const legacy = (day: string) => {
      if (!r.legacyPaidThrough) return false;
      return day <= r.legacyPaidThrough;
    };
    const visit = (day: string) =>
      add("recurring", r.id, r.name, day, r.amount, legacy(day), r.category);
    if (r.billingCycle === "weekly") {
      const begin = Math.max(
        0,
        Math.ceil(dayDifference(r.startDate, from) / 7),
      );
      for (
        let day = addDays(r.startDate, begin * 7);
        day <= to;
        day = addDays(day, 7)
      )
        visit(day);
    } else if (r.billingCycle === "biweekly") {
      const begin = Math.max(
        0,
        Math.ceil(dayDifference(r.startDate, from) / 14),
      );
      for (
        let day = addDays(r.startDate, begin * 14);
        day <= to;
        day = addDays(day, 14)
      )
        visit(day);
    } else {
      const interval =
        r.billingCycle === "yearly"
          ? 12
          : r.billingCycle === "semiannual"
            ? 6
            : r.billingCycle === "quarterly"
              ? 3
              : 1;
      monthly(r.startDate, r.dueDay, Infinity, visit, interval);
    }
  }
  for (const g of plans.gameyas) {
    if (g.archived || g.isActive === false) continue;
    monthly(
      g.startDate,
      Number(g.startDate.slice(8)),
      g.totalMonths,
      (day, index) =>
        add(
          "gameya",
          g.id,
          g.name,
          day,
          g.monthlyShare,
          index < g.openingPaidMonths,
          "Gam'eya",
        ),
    );
  }
  return agenda.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.name.localeCompare(b.name) ||
      a.commitmentId.localeCompare(b.commitmentId),
  );
}
export function periodStatistics(
  cycle: BudgetCycle | null,
  entries: Transaction[],
  occurrences: Occurrence[],
  asOf: string,
  bounds: { start: string; end: string | null },
  funded: Transaction[] = entries,
  horizonEnd?: string | null,
) {
  const { start, end } = bounds;
  const effectiveEnd = end ?? horizonEnd ?? null;
  const sumCents = <T,>(items: T[], select: (item: T) => number) =>
    items.reduce((sum, item) => sum + cents(select(item)), 0);
  const spending = entries.filter(isCashOut);
  const refunds = entries.filter((e) => e.kind === "refund");
  const refundsNonSadqaCents = sumCents(
    refunds.filter((e) => e.category !== "Sadqa"),
    (e) => e.amount,
  );
  const refundsSadqaCents = sumCents(
    refunds.filter((e) => e.category === "Sadqa"),
    (e) => e.amount,
  );
  const spent =
    (sumCents(
      spending.filter((e) => e.category !== "Sadqa"),
      (e) => e.amount,
    ) -
      refundsNonSadqaCents) /
    100;
  const sadqaSpent =
    (sumCents(
      spending.filter((e) => e.category === "Sadqa"),
      (e) => e.amount,
    ) -
      refundsSadqaCents) /
    100;
  const spentToday =
    (sumCents(
      spending.filter((e) => e.category !== "Sadqa" && e.date === asOf),
      (e) => e.amount,
    ) -
      sumCents(
        refunds.filter((e) => e.category !== "Sadqa" && e.date === asOf),
        (e) => e.amount,
      )) /
    100;
  const reserved = sumMoney(
    occurrences.filter((o) => !o.paid && o.category !== "Sadqa"),
    (o) => o.amount,
  );
  const savingsTransfers = sumMoney(
    funded.filter(
      (e) => e.kind === "transfer" && !!cycle && e.fundingCycleId === cycle.id,
    ),
    (e) => e.amount,
  );
  const budget = cycle?.budget ?? 0;
  const remaining = (cents(budget) - cents(spent)) / 100;
  const available =
    (cents(remaining) - cents(reserved) - cents(savingsTransfers)) / 100;
  const daysLeft =
    effectiveEnd && asOf >= start && asOf <= effectiveEnd
      ? dayDifference(asOf, effectiveEnd) + 1
      : null;
  const safeDaily =
    cycle && daysLeft
      ? Math.floor(Math.max(0, cents(available)) / daysLeft) / 100
      : null;
  let paceDelta: number | null = null;
  if (
    cycle &&
    effectiveEnd &&
    asOf >= start &&
    asOf <= effectiveEnd &&
    budget > 0
  ) {
    const duration = dayDifference(start, effectiveEnd) + 1;
    const idealAtAsOfCents = Math.round(
      cents(budget) * (dayDifference(asOf, effectiveEnd) / duration),
    );
    paceDelta = (cents(available) - idealAtAsOfCents) / 100;
  }
  const cashOut =
    (sumCents(spending, (e) => e.amount) -
      refundsNonSadqaCents -
      refundsSadqaCents) /
    100;
  const totals: PeriodTotals = {
    income: cycle?.income ?? 0,
    budget,
    sadqaGoal: cycle?.sadqaGoal ?? 0,
    spent,
    sadqaSpent,
    remaining,
    reserved,
    savingsTransfers,
    available,
    cashOut,
    receipts: sumMoney(
      entries.filter((e) => e.kind === "receipt"),
      (e) => e.amount,
    ),
    spentToday,
    paceDelta,
    safeDaily,
    daysLeft,
  };
  const categories = new Map<string, number>();
  const daily = new Map<string, number>();
  for (const tx of spending) {
    categories.set(
      tx.category,
      (categories.get(tx.category) ?? 0) + cents(tx.amount),
    );
    if (tx.category !== "Sadqa")
      daily.set(tx.date, (daily.get(tx.date) ?? 0) + cents(tx.amount));
  }
  for (const tx of refunds) {
    categories.set(
      tx.category,
      (categories.get(tx.category) ?? 0) - cents(tx.amount),
    );
    if (tx.category !== "Sadqa")
      daily.set(tx.date, (daily.get(tx.date) ?? 0) - cents(tx.amount));
  }
  const positiveCategories = Array.from(categories).filter(
    ([, value]) => value > 0,
  );
  const positiveSumCents = positiveCategories.reduce(
    (sum, [, value]) => sum + value,
    0,
  );
  const breakdown = positiveCategories
    .map(([category, value]) => ({
      category,
      total: value / 100,
      percent: positiveSumCents ? value / positiveSumCents : 0,
    }))
    .sort((a, b) => b.total - a.total);
  const pacing: { day: string; remaining: number | null; ideal: number }[] = [];
  if (cycle && effectiveEnd) {
    const duration = dayDifference(start, effectiveEnd) + 1;
    let cumulative = 0;
    for (let day = start; day <= effectiveEnd; day = addDays(day, 1)) {
      cumulative += daily.get(day) ?? 0;
      pacing.push({
        day,
        remaining: day <= asOf ? (cents(budget) - cumulative) / 100 : null,
        ideal:
          Math.round(
            cents(budget) * (dayDifference(day, effectiveEnd) / duration),
          ) / 100,
      });
    }
  }
  return { totals, breakdown, pacing };
}
export function calendarReport(
  cycles: BudgetCycle[],
  entries: (Transaction & { count?: number })[],
  today: string,
): MasterSheetSummary {
  const months = new Map<string, MonthlyRecord>();
  const allCats = new Map<string, number>();
  const mk = (month: string) => {
    let record = months.get(month);
    if (!record) {
      const dt = sqlDay(month + "-01");
      const label = (locale: string) =>
        dt.toLocaleDateString(locale, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        });
      record = {
        month,
        monthNameAr: label("ar-EG"),
        monthNameEn: label("en"),
        income: 0,
        budget: 0,
        sadqaGoal: 0,
        totalSpent: 0,
        cashOut: 0,
        receipts: 0,
        transfers: 0,
        gameyaPaid: 0,
        gameyaReceived: 0,
        netBalance: 0,
        savingsRate: 0,
        transactionCount: 0,
        topCategory: null,
        categoryBreakdown: Object.create(null),
        commitmentsTotal: 0,
      };
      months.set(month, record);
    }
    return record;
  };
  const add = (a: number, b: number) => (cents(a) + cents(b)) / 100;
  mk(today.slice(0, 7));
  for (const c of cycles) {
    const payDate = periodBounds(c).start;
    const month = payDate.slice(0, 7);
    const r = mk(month);
    if (payDate <= today) r.income = add(r.income, c.income);
    r.budget = add(r.budget, c.budget);
    r.sadqaGoal = add(r.sadqaGoal, c.sadqaGoal);
  }
  let sadqa = 0;
  for (const e of entries) {
    if (e.kind === "wallet_transfer") continue;
    const r = mk(e.date.slice(0, 7));
    r.transactionCount += e.count ?? 1;
    if (e.sourceType === "gameya") {
      if (e.kind === "receipt") {
        r.gameyaReceived = add(r.gameyaReceived ?? 0, e.amount);
        continue;
      }
      if (e.kind === "commitment") {
        r.gameyaPaid = add(r.gameyaPaid ?? 0, e.amount);
        continue;
      }
    }
    if (e.kind === "receipt") {
      r.receipts = add(r.receipts, e.amount);
      continue;
    }
    if (e.kind === "transfer") {
      r.transfers = add(r.transfers, e.amount);
      continue;
    }
    if (e.kind === "refund") {
      r.cashOut = add(r.cashOut, -e.amount);
      r.totalSpent = r.cashOut;
      r.categoryBreakdown[e.category] = add(
        r.categoryBreakdown[e.category] ?? 0,
        -e.amount,
      );
      allCats.set(e.category, add(allCats.get(e.category) ?? 0, -e.amount));
      if (e.category === "Sadqa") sadqa = add(sadqa, -e.amount);
      continue;
    }
    r.cashOut = add(r.cashOut, e.amount);
    r.totalSpent = r.cashOut;
    r.categoryBreakdown[e.category] = add(
      r.categoryBreakdown[e.category] ?? 0,
      e.amount,
    );
    allCats.set(e.category, add(allCats.get(e.category) ?? 0, e.amount));
    if (e.category === "Sadqa") sadqa = add(sadqa, e.amount);
    if (e.kind === "commitment")
      r.commitmentsTotal = add(r.commitmentsTotal, e.amount);
  }
  const rows = [...months.values()].sort((a, b) =>
    b.month.localeCompare(a.month),
  );
  for (const r of rows) {
    const cashIn = add(r.income, r.receipts);
    r.netBalance = add(cashIn, -r.cashOut);
    r.savingsRate = cashIn ? Math.round((100 * r.netBalance) / cashIn) : 0;
    const cleanedCategories = Object.entries(r.categoryBreakdown).filter(
      ([, amount]) => amount > 0,
    );
    const top = [...cleanedCategories].sort((a, b) => b[1] - a[1])[0];
    r.topCategory = top ? { name: top[0], amount: top[1] } : null;
    r.categoryBreakdown = Object.fromEntries(cleanedCategories);
  }
  const currentMonth = today.slice(0, 7);
  const elapsedRows = rows.filter((r) => r.month <= currentMonth);
  const avgMonths = Math.max(1, elapsedRows.length);
  const allTimeSpent = sumMoney(rows, (r) => r.cashOut),
    allTimeIncome = sumMoney(rows, (r) => add(r.income, r.receipts)),
    allTimeGameyaPaid = sumMoney(rows, (r) => r.gameyaPaid ?? 0),
    allTimeGameyaReceived = sumMoney(rows, (r) => r.gameyaReceived ?? 0);
  return {
    months: rows,
    allCategories: Object.fromEntries(
      [...allCats.entries()].filter(([, amount]) => amount > 0),
    ),
    lifetime: {
      allTimeIncome,
      allTimeSpent,
      allTimeNet: add(allTimeIncome, -allTimeSpent),
      allTimeSadqa: sadqa,
      allTimeGameyaPaid,
      allTimeGameyaReceived,
      allTimeGameyaNet: add(allTimeGameyaReceived, -allTimeGameyaPaid),
      totalTransactions: rows.reduce((n, r) => n + r.transactionCount, 0),
      totalMonthsCount: elapsedRows.length || rows.length,
      avgMonthlySpend: Math.round(cents(allTimeSpent) / avgMonths) / 100,
    },
  };
}
