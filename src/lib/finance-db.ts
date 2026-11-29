import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/session";
import {
  DEFAULT_CATEGORIES,
  SYSTEM_CATEGORIES,
  CATEGORY_COLORS,
  type BudgetCycle,
  type Transaction,
  type FinanceOverview,
  type LedgerQuery,
  type LedgerPage,
  type LedgerContext,
} from "./types";
import {
  cairoDate,
  periodBounds,
  openCycleHorizon,
  agendaForPeriod,
  periodStatistics,
  calendarReport,
  sqlDay,
  dateColumn,
  validDay,
} from "./finance";
import {
  serializeCycle,
  serializeGoal,
  serializeCategory,
  serializeTransaction,
  serializeInstallment,
  serializeRecurringExpense,
  serializeGameya,
} from "./serializers";
import {
  monthSchema,
  operationKeySchema,
  ledgerQuerySchema,
  currencySchema,
} from "./validation";

type Db = Prisma.TransactionClient;
export class LedgerError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function ownerId(expected?: string) {
  const id = (await auth())?.user?.id;
  if (!id) throw new LedgerError("Unauthorized", 401);
  if (expected !== undefined && expected !== id)
    throw new LedgerError("Your signed-in account changed. Refresh the ledger.", 409);
  return id;
}
export async function lockLedger(
  tx: Db,
  userId: string,
  expected?: LedgerContext,
) {
  const found = await tx.$queryRaw<
    { id: string; currency: string }[]
  >`SELECT id, currency FROM "User" WHERE id = ${userId} FOR UPDATE`;
  if (!found.length) throw new LedgerError("Account unavailable", 404);
  if (expected !== undefined && (expected?.ownerId !== userId || expected.currency !== found[0].currency)) {
    throw new LedgerError(
      "Your ledger account or currency changed. Review the entry before saving.",
      409,
    );
  }
}
export async function ledgerWrite<T>(
  userId: string,
  expected: LedgerContext | undefined,
  work: (tx: Db) => Promise<T>,
  options?: { allowUnconfirmed?: boolean },
) {
  return prisma.$transaction(
    async (tx) => {
      await lockLedger(tx, userId, expected);
      if (!options?.allowUnconfirmed)
        await requireConfirmedCurrency(tx, userId);
      return work(tx);
    },
    { timeout: 15000 },
  );
}
export async function requireConfirmedCurrency(tx: Db, userId: string) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { currencyConfirmedAt: true },
  });
  if (!user.currencyConfirmedAt)
    throw new LedgerError(
      "Confirm your ledger currency in Account before making changes",
      409,
    );
}
export async function hasFinancialRecords(tx: Db, userId: string) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { currencyLockedAt: true },
  });
  return user.currencyLockedAt !== null;
}
export async function setLedgerCurrency(
  tx: Db,
  userId: string,
  currency: string,
) {
  await lockLedger(tx, userId);
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { currency: true },
  });
  if (currency === user.currency) return;
  await requireConfirmedCurrency(tx, userId);
  currencySchema.parse(currency);
  if (await hasFinancialRecords(tx, userId))
    throw new LedgerError(
      "The currency of an existing ledger cannot be changed",
      409,
    );
  await tx.user.update({ where: { id: userId }, data: { currency } });
  await tx.bankDeviceToken.updateMany({
    where: { userId, revokedAt: null },
    data: { currency },
  });
}
function stablePayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stablePayload);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stablePayload(v)]),
    );
  return value;
}
export async function once<T>(
  tx: Db,
  userId: string,
  key: string | undefined,
  action: string,
  payload: unknown,
  work: () => Promise<T>,
): Promise<T> {
  if (key === undefined) return work();
  const requestKey = operationKeySchema.parse(key);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([action, stablePayload(payload)]))
    .digest("hex");
  const prior = await tx.ledgerOperation.findUnique({
    where: { userId_key: { userId, key: requestKey } },
  });
  if (prior) {
    if (prior.fingerprint !== fingerprint)
      throw new LedgerError(
        "This operation has already been used for another change",
        409,
      );
    return prior.result as T;
  }
  const result = await work();
  await tx.ledgerOperation.create({
    data: {
      userId,
      key: requestKey,
      fingerprint,
      result: JSON.parse(JSON.stringify(result)),
    },
  });
  return result;
}
export async function ensureCategories(tx: Db, userId: string) {
  const names = [...DEFAULT_CATEGORIES, ...SYSTEM_CATEGORIES];
  const existing = await tx.category.count({
    where: { userId, name: { in: names } },
  });
  if (existing !== names.length)
    await tx.category.createMany({
      data: names.map((name, order) => ({
        userId,
        name,
        order,
        isDefault: true,
        color: CATEGORY_COLORS[name],
      })),
      skipDuplicates: true,
    });
}
export async function requireCategory(tx: Db, userId: string, name: string) {
  await ensureCategories(tx, userId);
  const category = await tx.category.findUnique({
    where: { userId_name: { userId, name } },
  });
  if (!category || category.archived)
    throw new LedgerError("Choose an available category");
}
export async function fetchAgendaPlans(tx: Db, userId: string) {
  const [i, r, g] = await Promise.all([
    tx.installment.findMany({ where: { userId, archived: false } }),
    tx.recurringExpense.findMany({ where: { userId, archived: false } }),
    tx.gameya.findMany({ where: { userId, archived: false } }),
  ]);
  return {
    installments: i.map(serializeInstallment),
    recurringExpenses: r.map(serializeRecurringExpense),
    gameyas: g.map(serializeGameya),
  };
}
export function pickPeriod(
  cycles: BudgetCycle[],
  id: string | undefined,
  today: string,
) {
  const inRange = (c: BudgetCycle) => {
    const b = periodBounds(c);
    return b.start <= today && (!b.end || b.end >= today);
  };
  const custom = cycles
    .filter((c) => c.mode === "custom" && inRange(c))
    .sort(
      (a, b) =>
        Number(b.isActive) - Number(a.isActive) ||
        (b.startDate ?? "").localeCompare(a.startDate ?? ""),
    )[0];
  const active =
    custom ??
    cycles.find((c) => c.mode === "monthly" && c.month === today.slice(0, 7)) ??
    null;
  let selected: BudgetCycle | null = active;
  let month = today.slice(0, 7);
  if (id?.startsWith("month:")) {
    month = monthSchema.parse(id.slice(6));
    selected =
      cycles.find((c) => c.mode === "monthly" && c.month === month) ?? null;
  } else if (id) {
    selected = cycles.find((c) => c.id === id) ?? null;
    if (!selected) throw new LedgerError("Cycle not found", 404);
  }
  const bounds = periodBounds(selected ?? { mode: "monthly", month });
  return { active, selected, bounds };
}
export function entryDateRange(start: string, end: string | null) {
  return { gte: sqlDay(start), ...(end ? { lte: sqlDay(end) } : {}) };
}
async function rollupEntries(
  tx: Db,
  userId: string,
  where: Prisma.TransactionWhereInput = {},
  byDueDate = false,
) {
  if (byDueDate) {
    const grouped = await tx.transaction.groupBy({
      by: ["dueDate", "postedOn", "category", "kind", "sourceType"],
      where: { userId, ...where },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return grouped.map((g) => ({
      id: "",
      date: dateColumn(g.dueDate ?? g.postedOn),
      kind: g.kind as Transaction["kind"],
      category: g.category,
      amount: Number(g._sum.amount),
      count: g._count._all,
      description: "",
      createdAt: "",
      sourceId: null,
      sourceType: g.sourceType,
      dueDate: g.dueDate ? dateColumn(g.dueDate) : null,
      fundingCycleId: null,
    }));
  }
  const grouped = await tx.transaction.groupBy({
    by: ["postedOn", "category", "kind", "sourceType"],
    where: { userId, ...where },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return grouped.map((g) => ({
    id: "",
    date: dateColumn(g.postedOn),
    kind: g.kind as Transaction["kind"],
    category: g.category,
    amount: Number(g._sum.amount),
    count: g._count._all,
    description: "",
    createdAt: "",
    sourceId: null,
    sourceType: g.sourceType,
    dueDate: null,
    fundingCycleId: null,
  }));
}
export async function periodFacts(
  tx: Db,
  userId: string,
  cycle: BudgetCycle | null,
  bounds: { start: string; end: string | null },
  today: string,
  plans: Awaited<ReturnType<typeof fetchAgendaPlans>>,
  nextCycleStart?: string | null,
) {
  let resolvedNextStart = nextCycleStart;
  if (!bounds.end && resolvedNextStart === undefined) {
    const next = await tx.budgetCycle.findFirst({
      where: {
        userId,
        mode: "custom",
        startDate: { gt: sqlDay(bounds.start) },
      },
      orderBy: { startDate: "asc" },
      select: { startDate: true },
    });
    resolvedNextStart = next?.startDate ? dateColumn(next.startDate) : null;
  }
  const agendaUntil =
    bounds.end ?? openCycleHorizon(bounds.start, today, resolvedNextStart);
  const postedWindow = entryDateRange(bounds.start, bounds.end);
  const dueWindow = entryDateRange(bounds.start, agendaUntil);
  const [regularEntries, commitmentEntries, applied, funded] =
    await Promise.all([
      rollupEntries(tx, userId, {
        kind: { not: "commitment" },
        postedOn: postedWindow,
      }),
      rollupEntries(
        tx,
        userId,
        {
          kind: "commitment",
          OR: [
            { dueDate: dueWindow },
            { dueDate: null, postedOn: postedWindow },
          ],
        },
        true,
      ),
      tx.transaction.findMany({
        where: { userId, kind: "commitment", dueDate: dueWindow },
        select: { sourceType: true, sourceId: true, dueDate: true, kind: true },
      }),
      cycle
        ? tx.transaction.aggregate({
            where: { userId, kind: "transfer", fundingCycleId: cycle.id },
            _sum: { amount: true },
          })
        : null,
    ]);
  const entries = [...regularEntries, ...commitmentEntries];
  const occurrences = agendaForPeriod(
    plans,
    bounds.start,
    agendaUntil,
    applied.map((p) => ({
      ...p,
      kind: "commitment",
      dueDate: p.dueDate ? dateColumn(p.dueDate) : null,
    })),
  );
  const allocations: Transaction[] = cycle
    ? [
        {
          id: "",
          date: "",
          amount: Number(funded?._sum.amount ?? 0),
          kind: "transfer",
          fundingCycleId: cycle.id,
          category: "",
          description: "",
          createdAt: "",
          sourceId: null,
          sourceType: null,
          dueDate: null,
        },
      ]
    : [];
  return {
    occurrences,
    ...periodStatistics(
      cycle,
      entries,
      occurrences,
      today,
      bounds,
      allocations,
    ),
  };
}
export async function overviewFor(
  tx: Db,
  userId: string,
  id?: string,
): Promise<FinanceOverview> {
  const today = cairoDate();
  const [dbCycles, dbGoals, dbCats, plans, user] = await Promise.all([
    tx.budgetCycle.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    }),
    tx.goal.findMany({
      where: { userId, archived: false },
      orderBy: { createdAt: "desc" },
    }),
    tx.category.findMany({
      where: { userId },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    }),
    fetchAgendaPlans(tx, userId),
    tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        currency: true,
        currencyConfirmedAt: true,
        currencyLockedAt: true,
      },
    }),
  ]);
  const cycles = dbCycles.map(serializeCycle);
  const { active, selected, bounds } = pickPeriod(cycles, id, today);
  const nextCycleStart = !bounds.end
    ? cycles
        .filter((c) => c.mode === "custom" && c.startDate && c.startDate > bounds.start)
        .map((c) => c.startDate!)
        .sort()[0] ?? null
    : null;
  const [facts, recent] = await Promise.all([
    periodFacts(tx, userId, selected, bounds, today, plans, nextCycleStart),
    tx.transaction.findMany({
      where: {
        userId,
        postedOn: entryDateRange(bounds.start, bounds.end),
      },
      orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: 8,
    }),
  ]);
  return {
    ownerId: userId,
    currency: user.currency,
    currencyLocked: !!user.currencyLockedAt,
    currencyConfirmed: Boolean(user.currencyConfirmedAt),
    cycles,
    activeCycle: active,
    selectedCycle: selected,
    categories: dbCats.map(serializeCategory),
    goals: dbGoals.map(serializeGoal),
    ...plans,
    ...facts,
    recent: recent.map(serializeTransaction),
  };
}
export async function readOverview(userId: string, id?: string) {
  await ensureCategories(prisma, userId);
  return prisma.$transaction((tx) => overviewFor(tx, userId, id), {
    isolationLevel: "RepeatableRead",
    timeout: 15000,
  });
}
export async function readReport(userId: string) {
  return prisma.$transaction(
    async (tx) => {
      const [cycles, entries] = await Promise.all([
        tx.budgetCycle.findMany({ where: { userId } }),
        rollupEntries(tx, userId),
      ]);
      return calendarReport(cycles.map(serializeCycle), entries, cairoDate());
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
}
function cursorAfter(cursor: string): Prisma.TransactionWhereInput {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new LedgerError("Invalid cursor");
  }
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    typeof value[0] !== "string" ||
    !validDay(value[0]) ||
    typeof value[2] !== "string" ||
    typeof value[1] !== "string" ||
    isNaN(Date.parse(value[1]))
  )
    throw new LedgerError("Invalid cursor");
  const day = sqlDay(value[0]),
    stamp = new Date(value[1]),
    id = value[2];
  return {
    OR: [
      { postedOn: { lt: day } },
      { postedOn: day, createdAt: { lt: stamp } },
      { postedOn: day, createdAt: stamp, id: { lt: id } },
    ],
  };
}
export async function ledgerWhere(
  tx: Db,
  userId: string,
  query: LedgerQuery,
): Promise<Prisma.TransactionWhereInput> {
  let from = query.from,
    to = query.to;
  if (query.cycleId || query.month) {
    const cycles = (await tx.budgetCycle.findMany({ where: { userId } })).map(
      serializeCycle,
    );
    const { bounds } = pickPeriod(
      cycles,
      query.cycleId ?? "month:" + query.month,
      cairoDate(),
    );
    from = bounds.start;
    to = bounds.end ?? undefined;
  }
  if (from && to && from > to)
    throw new LedgerError("End date precedes start date");
  return {
    userId,
    ...(from || to
      ? {
          postedOn: {
            ...(from ? { gte: sqlDay(from) } : {}),
            ...(to ? { lte: sqlDay(to) } : {}),
          },
        }
      : {}),
    ...(query.kind ? { kind: query.kind } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.search
      ? {
          OR: [
            { description: { contains: query.search, mode: "insensitive" } },
            { category: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}
export async function readLedger(
  userId: string,
  input: LedgerQuery,
): Promise<LedgerPage> {
  const q = ledgerQuerySchema.parse(input);
  return prisma.$transaction(
    async (tx) => {
      const where = await ledgerWhere(tx, userId, q);
      const limit = q.limit ?? 40;
      const [rows, grouped] = await Promise.all([
        tx.transaction.findMany({
          where: { AND: [where, ...(q.cursor ? [cursorAfter(q.cursor)] : [])] },
          orderBy: [
            { postedOn: "desc" },
            { createdAt: "desc" },
            { id: "desc" },
          ],
          take: limit + 1,
        }),
        tx.transaction.groupBy({
          by: ["kind"],
          where,
          _count: { id: true },
          _sum: { amount: true },
        }),
      ]);
      let totalCount = 0;
      let spentCents = 0;
      let receiptsCents = 0;
      let transfersCents = 0;
      for (const g of grouped) {
        totalCount += g._count.id;
        const sumCents = Math.round(Number(g._sum.amount ?? 0) * 100);
        if (g.kind === "receipt") receiptsCents += sumCents;
        else if (g.kind === "transfer") transfersCents += sumCents;
        else spentCents += sumCents;
      }
      const totalsByKind = {
        spent: spentCents / 100,
        receipts: receiptsCents / 100,
        transfers: transfersCents / 100,
      };
      const totalAmount =
        q.kind === "receipt"
          ? totalsByKind.receipts
          : q.kind === "transfer"
            ? totalsByKind.transfers
            : totalsByKind.spent;
      const items = rows.slice(0, limit).map(serializeTransaction);
      const last = items[items.length - 1];
      return {
        items,
        nextCursor:
          rows.length > limit
            ? Buffer.from(
                JSON.stringify([last.date, last.createdAt, last.id]),
              ).toString("base64url")
            : null,
        totalCount,
        totalAmount,
        totalsByKind,
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
}
