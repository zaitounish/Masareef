"use server";

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import {
  ownerId,
  LedgerError,
  ledgerWrite,
  once,
  ensureCategories,
  requireCategory,
  fetchAgendaPlans,
  periodFacts,
  readLedger,
  readOverview,
  readReport,
  setLedgerCurrency,
} from "./finance-db";
import {
  cairoDate,
  sqlDay,
  addDays,
  periodBounds,
  agendaForPeriod,
  cents,
  dayDifference,
} from "./finance";
import {
  serializeCategory,
  serializeCycle,
  serializeGoal,
  serializeTransaction,
  serializeInstallment,
  serializeRecurringExpense,
  serializeGameya,
} from "./serializers";
import {
  categorySchema,
  civilDate,
  commitmentKind,
  cycleSchema,
  gameyaSchema,
  goalSchema,
  installmentSchema,
  monthSchema,
  monthlySettingsSchema,
  positiveMoney,
  recurringSchema,
  transactionSchema,
} from "./validation";
import type {
  ExpenseDraft,
  CycleInput,
  LedgerContext,
  LedgerQuery,
  CommitmentKind,
} from "./types";
export type { MasterSheetSummary, MonthlyRecord } from "./types";

type Db = Prisma.TransactionClient;
function missing(what: string): never {
  throw new LedgerError(what + " not found", 404);
}
function instant(date: string) {
  return new Date(cairoDate(date) + "T12:00:00Z");
}
export async function getFinanceOverview(cycleId?: string) {
  return readOverview(await ownerId(), cycleId);
}
export async function listLedger(query: LedgerQuery = {}, expectedOwner?: string) {
  return readLedger(await ownerId(expectedOwner), query);
}
export async function getAllTimeMonthlySummary(expectedOwner?: string) {
  return readReport(await ownerId(expectedOwner));
}

export async function getTransactions(month?: string) {
  const userId = await ownerId();
  const bounds = month
    ? periodBounds({ mode: "monthly", month: monthSchema.parse(month) })
    : null;
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      ...(bounds
        ? { postedOn: { gte: sqlDay(bounds.start), lte: sqlDay(bounds.end!) } }
        : {}),
    },
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: 500,
  });
  return rows.map(serializeTransaction);
}
async function createExpenses(drafts: ExpenseDraft[], key: string | undefined, expected?: LedgerContext) {
  const userId = await ownerId();
  const inputs = z.array(transactionSchema).min(1).max(100).parse(drafts);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, key, "expenses", inputs, async () => {
      await ensureCategories(tx, userId);
      const names = [...new Set(inputs.map((i) => i.category))];
      const valid = await tx.category.count({
        where: { userId, name: { in: names }, archived: false },
      });
      if (valid !== names.length)
        throw new LedgerError("Choose an available category for each expense");
      const results = [];
      for (const input of inputs) {
        const row = await tx.transaction.create({
          data: {
            userId,
            ...input,
            date: instant(input.date),
            postedOn: sqlDay(input.date),
          },
        });
        results.push(serializeTransaction(row));
      }
      return results;
    }),
  );
}
export async function createTransaction(
  data: ExpenseDraft,
  operationKey?: string,
  expected?: LedgerContext,
) {
  return (await createExpenses([data], operationKey, expected))[0];
}
export async function bulkCreateTransactions(
  items: ExpenseDraft[],
  operationKey?: string,
  expected?: LedgerContext,
) {
  return createExpenses(items, operationKey, expected);
}
export async function updateTransaction(
  id: string,
  data: Partial<ExpenseDraft>,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    patch = transactionSchema.partial().parse(data);
  if (!Object.keys(patch).length) throw new LedgerError("No changes supplied");
  return ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.transaction.findFirst({ where: { id, userId } });
    if (!row) missing("Entry");
    if (row.kind !== "expense")
      throw new LedgerError(
        "A linked entry must be reversed and recorded through its source",
        409,
      );
    if (patch.category && patch.category !== row.category)
      await requireCategory(tx, userId, patch.category);
    return serializeTransaction(
      await tx.transaction.update({
        where: { id },
        data: {
          ...patch,
          ...(patch.date
            ? { date: instant(patch.date), postedOn: sqlDay(patch.date) }
            : {}),
        },
      }),
    );
  });
}
export async function deleteTransaction(id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.transaction.findFirst({ where: { id, userId } });
    if (!row) return { success: true };
    if (row.kind === "transfer" && row.sourceId) {
      const changed = await tx.goal.updateMany({
        where: { id: row.sourceId, userId, currentAmount: { gte: row.amount } },
        data: { currentAmount: { decrement: row.amount } },
      });
      if (!changed.count)
        throw new LedgerError(
          "The savings balance cannot cover this reversal",
          409,
        );
    }
    await tx.transaction.delete({ where: { id } });
    if (row.kind === "receipt" && row.sourceType === "gameya" && row.sourceId)
      await tx.gameya.updateMany({
        where: { id: row.sourceId, userId },
        data: { isReceived: false },
      });
    if (row.kind === "commitment" && row.sourceId)
      await refreshPaymentState(
        tx,
        userId,
        row.sourceType as CommitmentKind,
        row.sourceId,
      );
    return { success: true };
  });
}

export async function getCategories() {
  const userId = await ownerId();
  await ensureCategories(prisma, userId);
  return (
    await prisma.category.findMany({
      where: { userId },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    })
  ).map(serializeCategory);
}
export async function createCategory(data: { name: string; color?: string }, expected?: LedgerContext) {
  const userId = await ownerId(),
    entry = categorySchema.parse(data);
  return ledgerWrite(userId, expected, async (tx) => {
    await ensureCategories(tx, userId);
    if (
      await tx.category.findFirst({
        where: { userId, name: { equals: entry.name, mode: "insensitive" } },
      })
    )
      throw new LedgerError("This category already exists", 409);
    return serializeCategory(
      await tx.category.create({ data: { userId, ...entry, order: 100 } }),
    );
  });
}
export async function updateCategory(
  id: string,
  patch: { name?: string; color?: string; isDefault?: boolean },
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    input = categorySchema.partial().parse(patch);
  return ledgerWrite(userId, expected, async (tx) => {
    const old = await tx.category.findFirst({ where: { userId, id } });
    if (!old) missing("Category");
    if (patch.isDefault !== undefined && patch.isDefault !== old.isDefault)
      throw new LedgerError("Default category status is fixed");
    if (input.name && input.name !== old.name) {
      if (old.isDefault)
        throw new LedgerError("Keep the name of a built-in category", 409);
      if (
        await tx.category.findFirst({
          where: {
            userId,
            id: { not: id },
            name: { equals: input.name, mode: "insensitive" },
          },
        })
      )
        throw new LedgerError("This category already exists", 409);
      const linked = await Promise.all([
        tx.transaction.count({ where: { userId, category: old.name } }),
        tx.installment.count({ where: { userId, category: old.name } }),
        tx.recurringExpense.count({ where: { userId, category: old.name } }),
      ]);
      if (linked.some(Boolean))
        throw new LedgerError(
          "Archive a category that already has entries",
          409,
        );
    }
    return serializeCategory(
      await tx.category.update({ where: { id }, data: input }),
    );
  });
}
export async function archiveCategory(id: string, archived = true, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const item = await tx.category.findFirst({ where: { id, userId } });
    if (!item) missing("Category");
    const nextArchived = z.boolean().parse(archived);
    if (nextArchived) {
      const remaining = await tx.category.count({
        where: { userId, archived: false, id: { not: id } },
      });
      if (remaining === 0)
        throw new LedgerError("Keep at least one active category", 409);
    }
    return serializeCategory(
      await tx.category.update({
        where: { id },
        data: { archived: nextArchived },
      }),
    );
  });
}
export async function deleteCategory(id: string, expected?: LedgerContext) {
  await archiveCategory(id, true, expected);
  return { success: true };
}

export async function getBudgetCycles() {
  return (
    await prisma.budgetCycle.findMany({
      where: { userId: await ownerId() },
      orderBy: { createdAt: "desc" },
    })
  ).map(serializeCycle);
}
async function saveCycle(
  tx: Db,
  userId: string,
  input: CycleInput,
  id?: string,
  allowMonthlyUpsert = false,
) {
  const d = cycleSchema.parse(input);
  if (d.mode === "monthly" && !d.month) throw new LedgerError("Select a month");
  if (d.mode === "custom" && !d.startDate)
    throw new LedgerError("Select a start date");
  const bounds = periodBounds({ ...d, endDate: d.endDate ?? undefined });
  if (
    bounds.end &&
    (bounds.end < bounds.start ||
      dayDifference(bounds.start, bounds.end) > 3660)
  )
    throw new LedgerError("Choose a valid period of up to ten years");
  const previous = id
    ? await tx.budgetCycle.findFirst({ where: { id, userId } })
    : d.mode === "monthly"
      ? await tx.budgetCycle.findUnique({
          where: { userId_month: { userId, month: d.month! } },
        })
      : null;
  if (id && !previous) missing("Cycle");
  if (previous && !id && !allowMonthlyUpsert)
    throw new LedgerError("This month already has a budget. Edit the existing period.", 409);
  if (
    previous &&
    (previous.mode !== d.mode || (previous.month && previous.month !== d.month))
  )
    throw new LedgerError("Create a new period to change its type or month");
  if (
    previous &&
    d.mode === "custom" &&
    previous.startDate &&
    cairoDate(previous.startDate) !== d.startDate
  )
    throw new LedgerError("The start of a saved cycle is fixed");
  const cycles = await tx.budgetCycle.findMany({
    where: { userId, ...(previous ? { id: { not: previous.id } } : {}) },
  });
  for (const item of cycles) {
    const other = periodBounds(serializeCycle(item));
    if (
      (other.end && other.end < bounds.start) ||
      (bounds.end && bounds.end < other.start)
    )
      continue;
    if (
      !previous &&
      d.mode === "custom" &&
      item.mode === "custom" &&
      !other.end &&
      other.start < bounds.start
    ) {
      await tx.budgetCycle.update({
        where: { id: item.id },
        data: { isActive: false, endDate: instant(addDays(bounds.start, -1)) },
      });
    } else if (
      (d.mode === "custom" && item.mode === "custom") ||
      (d.income > 0 && Number(item.income) > 0)
    ) {
      throw new LedgerError(
        "This financial period overlaps an existing income or custom cycle",
        409,
      );
    }
  }
  const data = {
    mode: d.mode,
    month: d.mode === "monthly" ? d.month : null,
    startDate: d.mode === "custom" ? instant(bounds.start) : null,
    endDate: d.mode === "custom" && bounds.end ? instant(bounds.end) : null,
    income: d.income,
    budget: d.budget,
    sadqaGoal: d.sadqaGoal,
    isActive:
      d.mode === "custom" &&
      bounds.start <= cairoDate() &&
      (!bounds.end || bounds.end >= cairoDate()),
  };
  const row = previous
    ? await tx.budgetCycle.update({ where: { id: previous.id }, data })
    : await tx.budgetCycle.create({ data: { userId, ...data } });
  if (row.month) {
    const money = {
      income: d.income,
      budget: d.budget,
      sadqaGoal: d.sadqaGoal,
    };
    await tx.monthlySettings.upsert({
      where: { userId_month: { userId, month: row.month } },
      create: { userId, month: row.month, ...money },
      update: money,
    });
  }
  return serializeCycle(row);
}
export async function saveBudgetCycle(
  data: CycleInput,
  id?: string,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, (tx) =>
    operationKey
      ? once(tx, userId, operationKey, "cycle", { id, data }, () =>
          saveCycle(tx, userId, data, id),
        )
      : saveCycle(tx, userId, data, id),
  );
}
export async function createBudgetCycle(data: CycleInput, expected?: LedgerContext) {
  return saveBudgetCycle(data, undefined, undefined, expected);
}
export async function updateBudgetCycle(
  id: string,
  patch: {
    income?: number;
    budget?: number;
    sadqaGoal?: number;
    endDate?: string | null;
    isActive?: boolean;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.budgetCycle.findFirst({ where: { id, userId } });
    if (!row) missing("Cycle");
    const c = serializeCycle(row);
    return saveCycle(
      tx,
      userId,
      {
        mode: c.mode,
        month: c.month ?? undefined,
        startDate: c.startDate,
        endDate: patch.endDate === undefined ? c.endDate : patch.endDate,
        income: patch.income ?? c.income,
        budget: patch.budget ?? c.budget,
        sadqaGoal: patch.sadqaGoal ?? c.sadqaGoal,
      },
      id,
    );
  });
}
export async function setActiveCycle(id: string) {
  const c = await prisma.budgetCycle.findFirst({
    where: { id, userId: await ownerId() },
  });
  if (!c) missing("Cycle");
  return serializeCycle(c);
}
export async function getMonthlySettings(month?: string) {
  const all = await getBudgetCycles();
  if (month) {
    const key = monthSchema.parse(month);
    return all.find((c) => c.mode === "monthly" && c.month === key) ?? null;
  }
  return all.filter((c) => c.mode === "monthly");
}
export async function upsertMonthlySettings(input: {
  month: string;
  income: number;
  budget?: number;
  sadqaGoal?: number;
}) {
  const userId = await ownerId();
  const d = monthlySettingsSchema.parse(input);
  return ledgerWrite(userId, undefined, async (tx) => {
    const existing = await tx.budgetCycle.findFirst({
      where: { userId, mode: "monthly", month: d.month },
    });
    const period: CycleInput = {
      mode: "monthly",
      month: d.month,
      income: d.income,
      budget: d.budget ?? (existing ? Number(existing.budget) : d.income),
      sadqaGoal: d.sadqaGoal ?? (existing ? Number(existing.sadqaGoal) : 0),
    };
    return saveCycle(tx, userId, period, undefined, true);
  });
}
export async function getCurrency() {
  return (
    await prisma.user.findUniqueOrThrow({
      where: { id: await ownerId() },
      select: { currency: true },
    })
  ).currency;
}
export async function updateCurrency(currency: string) {
  const id = await ownerId();
  await prisma.$transaction((tx) => setLedgerCurrency(tx, id, currency));
  return { success: true };
}
export async function getGoals() {
  return (
    await prisma.goal.findMany({
      where: { userId: await ownerId(), archived: false },
      orderBy: { createdAt: "desc" },
    })
  ).map(serializeGoal);
}
export async function createGoal(
  input: {
    title: string;
    targetAmount: number;
    currentAmount?: number;
    targetDate?: string | null;
  },
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    g = goalSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "goal", g, async () =>
      serializeGoal(
        await tx.goal.create({
          data: {
            userId,
            title: g.title,
            targetAmount: g.targetAmount,
            currentAmount: g.currentAmount ?? 0,
            targetDate: g.targetDate ? instant(g.targetDate) : null,
          },
        }),
      ),
    ),
  );
}
export async function updateGoal(
  id: string,
  input: {
    title?: string;
    targetAmount?: number;
    currentAmount?: number;
    targetDate?: string | null;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    g = goalSchema.partial().parse(input);
  return ledgerWrite(userId, expected, async (tx) => {
    const goal = await tx.goal.findFirst({
      where: { id, userId, archived: false },
    });
    if (!goal) missing("Goal");
    return serializeGoal(
      await tx.goal.update({
        where: { id },
        data: {
          title: g.title,
          targetAmount: g.targetAmount,
          ...(g.currentAmount === undefined
            ? {}
            : { currentAmount: g.currentAmount }),
          ...(g.targetDate === undefined
            ? {}
            : { targetDate: g.targetDate ? instant(g.targetDate) : null }),
        },
      }),
    );
  });
}
export async function deleteGoal(id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  await ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.goal.findFirst({ where: { id, userId } });
    if (!row) missing("Goal");
    await tx.goal.update({ where: { id }, data: { archived: true } });
  });
  return { success: true };
}
async function transfer(
  goalId: string,
  sourceCycle: string | null,
  amount: number | null,
  key: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, (tx) =>
    once(
      tx,
      userId,
      key,
      amount === null ? "sweep" : "deposit",
      { goalId, sourceCycle, amount },
      async () => {
        const goal = await tx.goal.findFirst({
          where: { id: goalId, userId, archived: false },
        });
        if (!goal) missing("Goal");
        let value = amount;
        let fundingEnd: string | null = null;
        if (sourceCycle) {
          const row = await tx.budgetCycle.findFirst({
            where: { id: sourceCycle, userId },
          });
          if (!row) missing("Cycle");
          const cycle = serializeCycle(row),
            bounds = periodBounds(cycle),
            today = cairoDate();
          if (bounds.start > today)
            throw new LedgerError("This cycle has not started");
          fundingEnd = bounds.end && bounds.end < today ? bounds.end : null;
          const info = await periodFacts(
            tx,
            userId,
            cycle,
            bounds,
            today,
            await fetchAgendaPlans(tx, userId),
          );
          value = amount ?? info.totals.available;
          if (value <= 0 || cents(value) > cents(info.totals.available))
            throw new LedgerError(
              "This cycle has insufficient available allowance",
              409,
            );
        }
        const deposit = positiveMoney.parse(value);
        const goalRow = await tx.goal.update({
          where: { id: goalId },
          data: { currentAmount: { increment: deposit } },
        });
        const now = new Date();
        const postedDay = fundingEnd ?? cairoDate(now);
        const entry = await tx.transaction.create({
          data: {
            userId,
            amount: deposit,
            date: now,
            postedOn: sqlDay(postedDay),
            description: goal.title,
            category: "Savings",
            kind: "transfer",
            sourceType: "goal",
            sourceId: goalId,
            fundingCycleId: sourceCycle,
          },
        });
        return {
          goal: serializeGoal(goalRow),
          transaction: serializeTransaction(entry),
        };
      },
    ),
  );
}
export async function depositGoal(
  goalId: string,
  amount: number,
  operationKey: string,
  cycleId?: string | null,
  expected?: LedgerContext,
) {
  return transfer(
    goalId,
    cycleId ?? null,
    positiveMoney.parse(amount),
    operationKey,
    expected,
  );
}
export async function sweepGoal(
  cycleId: string,
  goalId: string,
  operationKey: string,
  expected?: LedgerContext,
) {
  if (!cycleId) throw new LedgerError("Choose a funding cycle");
  return transfer(goalId, cycleId, null, operationKey, expected);
}

export async function getInstallments() {
  return (
    await prisma.installment.findMany({
      where: { userId: await ownerId(), archived: false },
    })
  ).map(serializeInstallment);
}
export async function getRecurringExpenses() {
  return (
    await prisma.recurringExpense.findMany({
      where: { userId: await ownerId(), archived: false },
    })
  ).map(serializeRecurringExpense);
}
export async function getGameyas() {
  return (
    await prisma.gameya.findMany({
      where: { userId: await ownerId(), archived: false },
    })
  ).map(serializeGameya);
}
export async function createInstallment(
  input: z.input<typeof installmentSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    d = installmentSchema.parse(input);
  if (
    cents(d.monthlyAmount) > cents(d.totalAmount) ||
    (d.totalMonths - 1) * cents(d.monthlyAmount) >= cents(d.totalAmount)
  )
    throw new LedgerError(
      "Monthly payments must not exceed total and must leave a positive final installment",
    );
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "installment", d, async () => {
      const category = d.category ?? "Instalments";
      if (d.category) await requireCategory(tx, userId, d.category);
      else await ensureCategories(tx, userId);
      return serializeInstallment(
        await tx.installment.create({
          data: {
            ...d,
            userId,
            category,
            startDate: instant(d.startDate ?? cairoDate()),
            dueDay: d.dueDay ?? Number((d.startDate ?? cairoDate()).slice(8)),
          },
        }),
      );
    }),
  );
}
export async function createRecurringExpense(
  input: z.input<typeof recurringSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    d = recurringSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "recurring", d, async () => {
      const category = d.category ?? "Bills";
      if (d.category) await requireCategory(tx, userId, d.category);
      else await ensureCategories(tx, userId);
      return serializeRecurringExpense(
        await tx.recurringExpense.create({
          data: {
            ...d,
            userId,
            category,
            startDate: sqlDay(d.startDate ?? cairoDate()),
            dueDay: d.dueDay ?? Number((d.startDate ?? cairoDate()).slice(8)),
            billingCycle: d.billingCycle ?? "monthly",
          },
        }),
      );
    }),
  );
}
export async function createGameya(
  input: z.input<typeof gameyaSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    d = gameyaSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "gameya", d, async () =>
      serializeGameya(
        await tx.gameya.create({
          data: {
            ...d,
            userId,
            startDate: instant(d.startDate ?? cairoDate()),
          },
        }),
      ),
    ),
  );
}
async function refreshPaymentState(
  tx: Db,
  userId: string,
  kind: CommitmentKind,
  id: string,
) {
  const paid = await tx.transaction.aggregate({
    where: { userId, kind: "commitment", sourceType: kind, sourceId: id },
    _count: { id: true },
    _max: { date: true },
  });
  if (kind === "recurring") {
    const r = await tx.recurringExpense.findFirst({ where: { id, userId } });
    if (r)
      await tx.recurringExpense.update({
        where: { id },
        data: { lastPaidDate: paid._max.date ?? r.legacyPaidThrough },
      });
    return;
  }
  if (kind === "installment") {
    const i = await tx.installment.findFirst({ where: { id, userId } });
    if (!i) return;
    const count = i.openingPaidMonths + paid._count.id;
    await tx.installment.update({
      where: { id },
      data: {
        paidMonths: count,
        status:
          count >= i.totalMonths
            ? "completed"
            : i.status === "paused"
              ? "paused"
              : "active",
        lastPaidDate:
          paid._max.date ??
          (i.openingPaidMonths > 0 ? i.lastPaidDate : null),
      },
    });
    return;
  }
  const g = await tx.gameya.findFirst({ where: { id, userId } });
  if (g)
    await tx.gameya.update({
      where: { id },
      data: {
        paidMonths: g.openingPaidMonths + paid._count.id,
        lastPaidDate:
          paid._max.date ??
          (g.openingPaidMonths > 0 ? g.lastPaidDate : null),
      },
    });
}
export async function payOccurrence(
  kind: CommitmentKind,
  id: string,
  dueDate: string,
  operationKey: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    day = civilDate.parse(dueDate);
  commitmentKind.parse(kind);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "payment", { kind, id, day }, async () => {
      const previous = await tx.transaction.findFirst({
        where: {
          userId,
          kind: "commitment",
          sourceType: kind,
          sourceId: id,
          dueDate: sqlDay(day),
        },
      });
      if (previous) return serializeTransaction(previous);
      const plans = await fetchAgendaPlans(tx, userId);
      const due = agendaForPeriod(plans, day, day, []).find(
        (o) => o.kind === kind && o.commitmentId === id,
      );
      if (!due || due.paid)
        throw new LedgerError(
          "This occurrence has already been paid or is unavailable",
          409,
        );
      const category =
        kind === "installment"
          ? plans.installments.find((i) => i.id === id)!.category
          : kind === "recurring"
            ? plans.recurringExpenses.find((r) => r.id === id)!.category
            : "Gam'eya";
      const now = new Date();
      const row = await tx.transaction.create({
        data: {
          userId,
          kind: "commitment",
          sourceType: kind,
          sourceId: id,
          dueDate: sqlDay(day),
          postedOn: sqlDay(cairoDate(now)),
          date: now,
          amount: due.amount,
          description: due.name,
          category,
        },
      });
      await refreshPaymentState(tx, userId, kind, id);
      return serializeTransaction(row);
    }),
  );
}
export async function receiveGameya(id: string, operationKey: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "receipt", { id }, async () => {
      const g = await tx.gameya.findFirst({
        where: { id, userId, archived: false },
      });
      if (!g) missing("Gam'eya");
      const prior = await tx.transaction.findFirst({
        where: { userId, sourceType: "gameya", sourceId: id, kind: "receipt" },
      });
      if (prior) return serializeTransaction(prior);
      if (g.isReceived)
        throw new LedgerError("This payout was already received", 409);
      const now = new Date();
      const row = await tx.transaction.create({
        data: {
          userId,
          date: now,
          postedOn: sqlDay(cairoDate(now)),
          amount: g.payoutAmount,
          category: "Gam'eya",
          description: g.name,
          kind: "receipt",
          sourceType: "gameya",
          sourceId: id,
        },
      });
      await tx.gameya.update({ where: { id }, data: { isReceived: true } });
      return serializeTransaction(row);
    }),
  );
}
async function archiveCommitment(kind: CommitmentKind, id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const where = { id, userId },
      data = { archived: true };
    const result =
      kind === "installment"
        ? await tx.installment.updateMany({ where, data })
        : kind === "recurring"
          ? await tx.recurringExpense.updateMany({ where, data })
          : await tx.gameya.updateMany({ where, data });
    if (!result.count) missing("Commitment");
    return { success: true };
  });
}
export async function deleteInstallment(id: string, expected?: LedgerContext) {
  return archiveCommitment("installment", id, expected);
}
export async function deleteRecurringExpense(id: string, expected?: LedgerContext) {
  return archiveCommitment("recurring", id, expected);
}
export async function deleteGameya(id: string, expected?: LedgerContext) {
  return archiveCommitment("gameya", id, expected);
}
