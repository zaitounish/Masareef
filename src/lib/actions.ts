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
  requireWallet,
  applyWalletBalance,
  fetchAgendaPlans,
  periodFacts,
  readLedger,
  readOverview,
  readReport,
  refreshPaymentState,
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
  bulkTransactionIdsSchema,
  categorySchema,
  civilDate,
  commitmentKind,
  currencySchema,
  cycleSchema,
  gameyaSchema,
  goalSchema,
  installmentSchema,
  monthSchema,
  monthlySettingsSchema,
  nameSchema,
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
  Transaction,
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
async function createExpenses(
  drafts: ExpenseDraft[],
  key: string | undefined,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const inputs = z.array(transactionSchema).min(1).max(100).parse(drafts);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, key, "expenses", inputs, async () => {
      await ensureCategories(tx, userId);
      const names = [
        ...new Set(
          inputs
            .filter(
              (i) =>
                (i.kind ?? "expense") !== "receipt" ||
                i.category !== "Bank income",
            )
            .map((i) => i.category),
        ),
      ];
      if (names.length) {
        const valid = await tx.category.count({
          where: { userId, name: { in: names }, archived: false },
        });
        if (valid !== names.length)
          throw new LedgerError("Choose an available category for each expense");
      }
      const walletIds = [
        ...new Set(inputs.map((i) => i.walletId).filter((w): w is string => Boolean(w))),
      ];
      if (walletIds.length) {
        const validWallets = await tx.wallet.count({
          where: { userId, id: { in: walletIds }, archived: false },
        });
        if (validWallets !== walletIds.length)
          throw new LedgerError("Wallet not found", 404);
      }
      const results = [];
      for (const input of inputs) {
        const kind = input.kind ?? "expense";
        const row = await tx.transaction.create({
          data: {
            userId,
            date: instant(input.date),
            postedOn: sqlDay(input.date),
            amount: input.amount,
            description: input.description,
            category: input.category,
            kind,
            notes: input.notes ?? null,
            walletId: input.walletId ?? null,
            originalAmount: input.originalAmount ?? null,
            originalCurrency: input.originalCurrency ?? null,
          },
        });
        if (input.walletId) {
          await applyWalletBalance(tx, userId, kind, input.amount, input.walletId);
        }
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
    if (
      row.kind === "commitment" ||
      row.kind === "transfer" ||
      (row.kind as string) === "wallet_transfer" ||
      row.sourceType === "gameya" ||
      row.sourceType === "debt" ||
      !["expense", "receipt", "refund"].includes(row.kind)
    )
      throw new LedgerError(
        "A linked entry must be reversed and recorded through its source",
        409,
      );
    const nextKind = patch.kind ?? row.kind;
    const nextCategory = patch.category ?? row.category;
    if (nextKind !== "receipt" || nextCategory !== "Bank income") {
      await requireCategory(tx, userId, nextCategory);
    }
    if (patch.walletId) {
      await requireWallet(tx, userId, patch.walletId);
    }
    const nextWalletId =
      patch.walletId !== undefined ? patch.walletId : row.walletId;
    const nextAmount = patch.amount ?? Number(row.amount);
    if (
      patch.walletId !== undefined ||
      patch.amount !== undefined ||
      patch.kind !== undefined
    ) {
      await applyWalletBalance(
        tx,
        userId,
        row.kind,
        Number(row.amount),
        row.walletId,
        row.toWalletId,
        true,
      );
      await applyWalletBalance(tx, userId, nextKind, nextAmount, nextWalletId);
    }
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
export async function deleteTransaction(
  id: string,
  expected?: LedgerContext,
): Promise<{ success: boolean; deleted?: Transaction }> {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.transaction.findFirst({ where: { id, userId } });
    if (!row) return { success: true };
    const deleted = serializeTransaction(row);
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
    if (row.kind === "receipt" && row.sourceType === "goal" && row.sourceId) {
      await tx.goal.updateMany({
        where: { id: row.sourceId, userId },
        data: { currentAmount: { increment: row.amount } },
      });
    }
    await applyWalletBalance(
      tx,
      userId,
      row.kind,
      Number(row.amount),
      row.walletId,
      row.toWalletId,
      true,
    );
    await tx.transaction.delete({ where: { id } });
    if (row.sourceType === "debt" && row.sourceId) {
      const debt = await tx.debt.findFirst({
        where: { id: row.sourceId, userId },
      });
      if (debt) {
        const nextSettled = Math.max(
          0,
          (cents(Number(debt.settledAmount)) - cents(Number(row.amount))) / 100,
        );
        const nextStatus =
          cents(nextSettled) >= cents(Number(debt.originalAmount))
            ? "settled"
            : "open";
        await tx.debt.update({
          where: { id: debt.id },
          data: { settledAmount: nextSettled, status: nextStatus },
        });
      }
    }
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
    return { success: true, deleted };
  });
}
export async function bulkUpdateTransactions(
  ids: string[],
  patch: { category?: string; kind?: "expense" | "receipt" | "refund" },
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const validIds = bulkTransactionIdsSchema.parse(ids);
  const cleanPatch = z
    .object({
      category: categorySchema.shape.name.optional(),
      kind: z.enum(["expense", "receipt", "refund"]).optional(),
    })
    .strict()
    .parse(patch);
  if (cleanPatch.category === undefined && cleanPatch.kind === undefined)
    throw new LedgerError("No changes supplied");
  return ledgerWrite(userId, expected, async (tx) => {
    const rows = await tx.transaction.findMany({
      where: { id: { in: validIds }, userId },
    });
    if (!rows.length) return { success: true, count: 0 };
    if (
      rows.some(
        (r) =>
          r.sourceType !== null ||
          !["expense", "receipt", "refund"].includes(r.kind),
      )
    ) {
      throw new LedgerError(
        "A linked entry must be reversed and recorded through its source",
        409,
      );
    }
    const categoriesToValidate = new Set<string>();
    for (const r of rows) {
      const nextKind = cleanPatch.kind ?? r.kind;
      const nextCategory = cleanPatch.category ?? r.category;
      if (nextKind !== "receipt" || nextCategory !== "Bank income") {
        categoriesToValidate.add(nextCategory);
      }
    }
    for (const cat of categoriesToValidate) {
      await requireCategory(tx, userId, cat);
    }
    if (cleanPatch.kind !== undefined) {
      for (const row of rows) {
        if (row.walletId && row.kind !== cleanPatch.kind) {
          await applyWalletBalance(
            tx,
            userId,
            row.kind,
            Number(row.amount),
            row.walletId,
            row.toWalletId,
            true,
          );
          await applyWalletBalance(
            tx,
            userId,
            cleanPatch.kind,
            Number(row.amount),
            row.walletId,
          );
        }
      }
    }
    const updated = await tx.transaction.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, userId },
      data: {
        ...(cleanPatch.category !== undefined
          ? { category: cleanPatch.category }
          : {}),
        ...(cleanPatch.kind !== undefined ? { kind: cleanPatch.kind } : {}),
      },
    });
    return { success: true, count: updated.count };
  });
}
export async function bulkDeleteTransactions(
  ids: string[],
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const validIds = bulkTransactionIdsSchema.parse(ids);
  return ledgerWrite(userId, expected, async (tx) => {
    const rows = await tx.transaction.findMany({
      where: { id: { in: validIds }, userId },
    });
    if (!rows.length) return { success: true, count: 0, deleted: [] as Transaction[] };
    for (const row of rows) {
      if (row.kind === "transfer" && row.sourceId) {
        const changed = await tx.goal.updateMany({
          where: {
            id: row.sourceId,
            userId,
            currentAmount: { gte: row.amount },
          },
          data: { currentAmount: { decrement: row.amount } },
        });
        if (!changed.count)
          throw new LedgerError(
            "The savings balance cannot cover this reversal",
            409,
          );
      }
      if (row.kind === "receipt" && row.sourceType === "goal" && row.sourceId) {
        await tx.goal.updateMany({
          where: { id: row.sourceId, userId },
          data: { currentAmount: { increment: row.amount } },
        });
      }
      await applyWalletBalance(
        tx,
        userId,
        row.kind,
        Number(row.amount),
        row.walletId,
        row.toWalletId,
        true,
      );
    }
    await tx.transaction.deleteMany({
      where: { id: { in: rows.map((r) => r.id) }, userId },
    });
    const commitments = new Map<string, { kind: CommitmentKind; id: string }>();
    for (const row of rows) {
      if (row.sourceType === "debt" && row.sourceId) {
        const debt = await tx.debt.findFirst({
          where: { id: row.sourceId, userId },
        });
        if (debt) {
          const nextSettled = Math.max(
            0,
            (cents(Number(debt.settledAmount)) - cents(Number(row.amount))) /
              100,
          );
          const nextStatus =
            cents(nextSettled) >= cents(Number(debt.originalAmount))
              ? "settled"
              : "open";
          await tx.debt.update({
            where: { id: debt.id },
            data: { settledAmount: nextSettled, status: nextStatus },
          });
        }
      }
      if (row.kind === "receipt" && row.sourceType === "gameya" && row.sourceId) {
        await tx.gameya.updateMany({
          where: { id: row.sourceId, userId },
          data: { isReceived: false },
        });
      }
      if (row.kind === "commitment" && row.sourceId && row.sourceType) {
        commitments.set(`${row.sourceType}|${row.sourceId}`, {
          kind: row.sourceType as CommitmentKind,
          id: row.sourceId,
        });
      }
    }
    for (const item of commitments.values()) {
      await refreshPaymentState(tx, userId, item.kind, item.id);
    }
    return {
      success: true,
      count: rows.length,
      deleted: rows.map(serializeTransaction),
    };
  });
}
const restoreSnapshotSchema = z.object({
  date: civilDate,
  amount: positiveMoney,
  description: z.string().trim().min(1).max(500),
  category: categorySchema.shape.name,
  kind: z.enum(["expense", "receipt", "refund", "commitment", "wallet_transfer"]),
  notes: z.string().trim().max(1000).nullable().optional(),
  sourceType: z.string().nullable().optional(),
  sourceId: z.string().nullable().optional(),
  dueDate: civilDate.nullable().optional(),
  walletId: z.string().nullable().optional(),
  toWalletId: z.string().nullable().optional(),
  originalAmount: positiveMoney.nullable().optional(),
  originalCurrency: currencySchema.nullable().optional(),
});
export async function restoreDeletedTransaction(
  snapshot: Transaction,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const item = restoreSnapshotSchema.parse(snapshot);
  return ledgerWrite(userId, expected, async (tx) => {
    const validWalletId = item.walletId
      ? (
          await tx.wallet.findFirst({
            where: { id: item.walletId, userId, archived: false },
            select: { id: true },
          })
        )?.id ?? null
      : null;
    const validToWalletId = item.toWalletId
      ? (
          await tx.wallet.findFirst({
            where: { id: item.toWalletId, userId, archived: false },
            select: { id: true },
          })
        )?.id ?? null
      : null;
    if (item.kind === "wallet_transfer") {
      const row = await tx.transaction.create({
        data: {
          userId,
          date: instant(item.date),
          postedOn: sqlDay(item.date),
          amount: item.amount,
          description: item.description,
          category: item.category,
          kind: "wallet_transfer",
          notes: item.notes ?? null,
          walletId: validWalletId,
          toWalletId: validToWalletId,
          originalAmount: item.originalAmount ?? null,
          originalCurrency: item.originalCurrency ?? null,
        },
      });
      await applyWalletBalance(
        tx,
        userId,
        "wallet_transfer",
        item.amount,
        validWalletId,
        validToWalletId,
      );
      return serializeTransaction(row);
    }
    if (item.kind === "commitment") {
      if (!item.sourceType || !item.sourceId) {
        throw new LedgerError("Commitment snapshot is incomplete");
      }
      const kind = commitmentKind.parse(item.sourceType);
      if (kind === "installment" && !item.dueDate) {
        const inst = await tx.installment.findFirst({
          where: { id: item.sourceId, userId, archived: false },
        });
        if (!inst) missing("Commitment");
        const existing = await tx.transaction.findFirst({
          where: {
            userId,
            kind: "commitment",
            sourceType: "installment",
            sourceId: item.sourceId,
            dueDate: null,
          },
        });
        if (existing) return serializeTransaction(existing);
        if (inst.status === "completed") {
          throw new LedgerError("This installment is already completed", 409);
        }
        const row = await tx.transaction.create({
          data: {
            userId,
            date: instant(item.date),
            postedOn: sqlDay(item.date),
            amount: item.amount,
            description: item.description,
            category: item.category,
            kind: "commitment",
            notes: item.notes ?? null,
            sourceType: "installment",
            sourceId: item.sourceId,
            dueDate: null,
            walletId: validWalletId,
            originalAmount: item.originalAmount ?? null,
            originalCurrency: item.originalCurrency ?? null,
          },
        });
        if (validWalletId) {
          await applyWalletBalance(
            tx,
            userId,
            "commitment",
            item.amount,
            validWalletId,
          );
        }
        await tx.installment.update({
          where: { id: inst.id },
          data: {
            status: "completed",
            paidMonths: inst.totalMonths,
            lastPaidDate: row.date,
          },
        });
        return serializeTransaction(row);
      }
      if (!item.dueDate) {
        throw new LedgerError("Commitment snapshot is incomplete");
      }
      const due = sqlDay(item.dueDate);
      const existing = await tx.transaction.findFirst({
        where: {
          userId,
          kind: "commitment",
          sourceType: kind,
          sourceId: item.sourceId,
          dueDate: due,
        },
      });
      if (existing) return serializeTransaction(existing);
      const row = await tx.transaction.create({
        data: {
          userId,
          date: instant(item.date),
          postedOn: sqlDay(item.date),
          amount: item.amount,
          description: item.description,
          category: item.category,
          kind: "commitment",
          notes: item.notes ?? null,
          sourceType: kind,
          sourceId: item.sourceId,
          dueDate: due,
          walletId: validWalletId,
          originalAmount: item.originalAmount ?? null,
          originalCurrency: item.originalCurrency ?? null,
        },
      });
      if (validWalletId) {
        await applyWalletBalance(
          tx,
          userId,
          "commitment",
          item.amount,
          validWalletId,
        );
      }
      await refreshPaymentState(tx, userId, kind, item.sourceId);
      return serializeTransaction(row);
    }
    if (
      item.kind !== "receipt" ||
      (item.category !== "Bank income" &&
        !(item.sourceType === "goal" && item.category === "Savings"))
    ) {
      await requireCategory(tx, userId, item.category);
    }
    let sourceType: string | null = null;
    let sourceId: string | null = null;
    if (item.sourceType === "bankAlert" && item.sourceId) {
      const alert = await tx.bankAlert.findFirst({
        where: { id: item.sourceId, userId, transactionId: null },
        select: { id: true },
      });
      if (alert) {
        sourceType = "bankAlert";
        sourceId = alert.id;
      }
    } else if (item.sourceType === "debt" && item.sourceId) {
      const debt = await tx.debt.findFirst({
        where: { id: item.sourceId, userId, archived: false },
      });
      if (debt) {
        const nextSettledCents =
          cents(Number(debt.settledAmount)) + cents(item.amount);
        const originalCents = cents(Number(debt.originalAmount));
        if (nextSettledCents > originalCents) {
          throw new LedgerError(
            "Settlement amount exceeds remaining debt balance",
            409,
          );
        }
        await tx.debt.update({
          where: { id: debt.id },
          data: {
            settledAmount: nextSettledCents / 100,
            status: nextSettledCents >= originalCents ? "settled" : "open",
          },
        });
        sourceType = "debt";
        sourceId = debt.id;
      }
    } else if (
      item.kind === "receipt" &&
      item.sourceType === "goal" &&
      item.sourceId
    ) {
      const goal = await tx.goal.findFirst({
        where: { id: item.sourceId, userId, archived: false },
      });
      if (goal) {
        const changed = await tx.goal.updateMany({
          where: {
            id: goal.id,
            userId,
            currentAmount: { gte: item.amount },
          },
          data: { currentAmount: { decrement: item.amount } },
        });
        if (!changed.count) {
          throw new LedgerError(
            "The savings balance cannot cover this reversal",
            409,
          );
        }
        sourceType = "goal";
        sourceId = goal.id;
      }
    } else if (
      item.kind === "receipt" &&
      item.sourceType === "gameya" &&
      item.sourceId
    ) {
      const gameya = await tx.gameya.findFirst({
        where: { id: item.sourceId, userId, archived: false },
      });
      if (gameya) {
        if (gameya.isReceived) {
          throw new LedgerError("This payout was already received", 409);
        }
        await tx.gameya.update({
          where: { id: gameya.id },
          data: { isReceived: true },
        });
        sourceType = "gameya";
        sourceId = gameya.id;
      }
    }
    const row = await tx.transaction.create({
      data: {
        userId,
        date: instant(item.date),
        postedOn: sqlDay(item.date),
        amount: item.amount,
        description: item.description,
        category: item.category,
        kind: item.kind,
        notes: item.notes ?? null,
        sourceType,
        sourceId,
        walletId: validWalletId,
        originalAmount: item.originalAmount ?? null,
        originalCurrency: item.originalCurrency ?? null,
      },
    });
    if (validWalletId) {
      await applyWalletBalance(tx, userId, item.kind, item.amount, validWalletId);
    }
    if (sourceType === "bankAlert" && sourceId) {
      await tx.bankAlert.update({
        where: { id: sourceId },
        data: {
          status: "approved",
          decidedAt: new Date(),
          transactionId: row.id,
        },
      });
    }
    return serializeTransaction(row);
  });
}
export async function getFrequentMerchants(expectedOwner?: string) {
  const userId = await ownerId(expectedOwner);
  const since = sqlDay(addDays(cairoDate(), -90));
  const grouped = await prisma.transaction.groupBy({
    by: ["description", "category"],
    where: {
      userId,
      kind: { in: ["expense", "refund"] },
      postedOn: { gte: since },
    },
    _count: { id: true },
    orderBy: { _count: { id: "desc" } },
    take: 20,
  });
  return grouped.map((g) => ({
    description: g.description,
    category: g.category,
    count: g._count.id,
  }));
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
export async function createCategory(
  data: {
    name: string;
    color?: string;
    monthlyLimit?: number | null;
    icon?: string | null;
  },
  expected?: LedgerContext,
) {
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
  patch: {
    name?: string;
    color?: string;
    order?: number;
    monthlyLimit?: number | null;
    icon?: string | null;
    isDefault?: boolean;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    input = categorySchema
      .extend({ order: z.number().int().min(0).max(10000).optional() })
      .partial()
      .parse(patch);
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
      await Promise.all([
        tx.transaction.updateMany({
          where: { userId, category: old.name },
          data: { category: input.name },
        }),
        tx.installment.updateMany({
          where: { userId, category: old.name },
          data: { category: input.name },
        }),
        tx.recurringExpense.updateMany({
          where: { userId, category: old.name },
          data: { category: input.name },
        }),
        tx.merchantRule.updateMany({
          where: { userId, category: old.name },
          data: { category: input.name },
        }),
        tx.bankMessageFormat.updateMany({
          where: { userId, defaultCategory: old.name },
          data: { defaultCategory: input.name },
        }),
      ]);
    }
    return serializeCategory(
      await tx.category.update({ where: { id }, data: input }),
    );
  });
}
export async function reorderCategories(
  orderedIds: string[],
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const ids = z.array(z.string().min(1).max(190)).min(1).max(200).parse(orderedIds);
  return ledgerWrite(userId, expected, async (tx) => {
    for (let index = 0; index < ids.length; index++) {
      await tx.category.updateMany({
        where: { id: ids[index], userId },
        data: { order: index },
      });
    }
    return { success: true };
  });
}
export async function hardDeleteCategory(
  id: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const cat = await tx.category.findFirst({ where: { id, userId } });
    if (!cat) missing("Category");
    if (cat.isDefault)
      throw new LedgerError("Keep the name of a built-in category", 409);
    const linked = await Promise.all([
      tx.transaction.count({ where: { userId, category: cat.name } }),
      tx.installment.count({ where: { userId, category: cat.name } }),
      tx.recurringExpense.count({ where: { userId, category: cat.name } }),
      tx.merchantRule.count({ where: { userId, category: cat.name } }),
      tx.bankMessageFormat.count({ where: { userId, defaultCategory: cat.name } }),
    ]);
    if (linked.some(Boolean))
      throw new LedgerError(
        "Archive a category that already has entries",
        409,
      );
    if (!cat.archived) {
      const remaining = await tx.category.count({
        where: { userId, archived: false, id: { not: id } },
      });
      if (remaining === 0)
        throw new LedgerError("Keep at least one active category", 409);
    }
    await tx.category.delete({ where: { id } });
    return { success: true };
  });
}
export async function mergeCategories(
  sourceId: string,
  targetId: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  if (sourceId === targetId)
    throw new LedgerError("Choose two different categories");
  return ledgerWrite(userId, expected, async (tx) => {
    const [source, target] = await Promise.all([
      tx.category.findFirst({ where: { id: sourceId, userId } }),
      tx.category.findFirst({ where: { id: targetId, userId } }),
    ]);
    if (!source || !target) missing("Category");
    if (target.archived)
      throw new LedgerError("Choose an available category");
    await Promise.all([
      tx.transaction.updateMany({
        where: { userId, category: source.name },
        data: { category: target.name },
      }),
      tx.installment.updateMany({
        where: { userId, category: source.name },
        data: { category: target.name },
      }),
      tx.recurringExpense.updateMany({
        where: { userId, category: source.name },
        data: { category: target.name },
      }),
      tx.merchantRule.updateMany({
        where: { userId, category: source.name },
        data: { category: target.name },
      }),
      tx.bankMessageFormat.updateMany({
        where: { userId, defaultCategory: source.name },
        data: { defaultCategory: target.name },
      }),
    ]);
    if (source.isDefault) {
      await tx.category.update({
        where: { id: source.id },
        data: { archived: true },
      });
    } else {
      await tx.category.delete({ where: { id: source.id } });
    }
    return { success: true };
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
export async function deleteBudgetCycle(id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const row = await tx.budgetCycle.findFirst({ where: { id, userId } });
    if (!row) missing("Cycle");
    await tx.budgetCycle.delete({ where: { id } });
    if (row.mode === "monthly" && row.month) {
      await tx.monthlySettings.deleteMany({
        where: { userId, month: row.month },
      });
    }
    return { success: true };
  });
}
export async function repeatLastCycle(
  target: {
    mode: "monthly" | "custom";
    month?: string;
    startDate?: string;
    endDate?: string | null;
  },
  options?: { carryOverSurplus?: boolean },
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, (tx) => {
    const work = async () => {
      const targetStart =
        target.mode === "monthly" && target.month
          ? monthSchema.parse(target.month) + "-01"
          : target.startDate
            ? civilDate.parse(target.startDate)
            : null;
      const all = await tx.budgetCycle.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }],
      });
      const sorted = all
        .map(serializeCycle)
        .sort(
          (a, b) =>
            periodBounds(b).start.localeCompare(periodBounds(a).start) ||
            b.id.localeCompare(a.id),
        );
      const prev =
        (targetStart
          ? sorted.find((c) => periodBounds(c).start < targetStart)
          : undefined) ?? sorted[0];
      if (!prev) missing("Cycle");
      let budget = prev.budget;
      if (options?.carryOverSurplus) {
        const prevFacts = await periodFacts(
          tx,
          userId,
          prev,
          periodBounds(prev),
          cairoDate(),
          await fetchAgendaPlans(tx, userId),
        );
        budget = Math.max(
          0,
          (cents(prev.budget) + cents(prevFacts.totals.available)) / 100,
        );
      }
      return saveCycle(tx, userId, {
        mode: target.mode,
        month: target.month,
        startDate: target.startDate,
        endDate: target.endDate,
        income: prev.income,
        budget,
        sadqaGoal: prev.sadqaGoal,
      });
    };
    return operationKey
      ? once(tx, userId, operationKey, "repeatCycle", { target, options }, work)
      : work();
  });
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
export async function withdrawGoal(
  goalId: string,
  amount: number,
  operationKey: string,
  cycleId?: string | null,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const value = positiveMoney.parse(amount);
  return ledgerWrite(userId, expected, (tx) =>
    once(
      tx,
      userId,
      operationKey,
      "withdrawGoal",
      { goalId, amount: value, cycleId: cycleId ?? null },
      async () => {
        const goal = await tx.goal.findFirst({
          where: { id: goalId, userId, archived: false },
        });
        if (!goal) missing("Goal");
        if (cycleId) {
          const cycle = await tx.budgetCycle.findFirst({
            where: { id: cycleId, userId },
            select: { id: true },
          });
          if (!cycle) missing("Cycle");
        }
        const changed = await tx.goal.updateMany({
          where: {
            id: goalId,
            userId,
            archived: false,
            currentAmount: { gte: value },
          },
          data: { currentAmount: { decrement: value } },
        });
        if (!changed.count)
          throw new LedgerError(
            "The savings balance cannot cover this reversal",
            409,
          );
        const updated = await tx.goal.findUniqueOrThrow({
          where: { id: goalId },
        });
        const now = new Date();
        const entry = await tx.transaction.create({
          data: {
            userId,
            amount: value,
            date: now,
            postedOn: sqlDay(cairoDate(now)),
            description: goal.title,
            category: "Savings",
            kind: "receipt",
            sourceType: "goal",
            sourceId: goalId,
            fundingCycleId: cycleId ?? null,
          },
        });
        return {
          goal: serializeGoal(updated),
          transaction: serializeTransaction(entry),
        };
      },
    ),
  );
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
  const openingPaidMonths = d.openingPaidMonths ?? 0;
  if (openingPaidMonths >= d.totalMonths)
    throw new LedgerError("Opening paid months must be less than total months");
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
            openingPaidMonths,
            paidMonths: openingPaidMonths,
            startDate: instant(d.startDate ?? cairoDate()),
            dueDay: d.dueDay ?? Number((d.startDate ?? cairoDate()).slice(8)),
          },
        }),
      );
    }),
  );
}
export async function updateInstallment(
  id: string,
  patch: {
    name?: string;
    totalAmount?: number;
    monthlyAmount?: number;
    totalMonths?: number;
    openingPaidMonths?: number;
    dueDay?: number;
    provider?: string | null;
    category?: string;
    status?: "active" | "paused" | "completed";
    notes?: string | null;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const input = z
    .object({
      name: nameSchema.optional(),
      totalAmount: positiveMoney.optional(),
      monthlyAmount: positiveMoney.optional(),
      totalMonths: z.number().int().min(1).max(600).optional(),
      openingPaidMonths: z.number().int().min(0).max(599).optional(),
      dueDay: z.number().int().min(1).max(31).optional(),
      provider: z.string().trim().max(100).nullable().optional(),
      category: categorySchema.shape.name.optional(),
      status: z.enum(["active", "paused", "completed"]).optional(),
      notes: z.string().trim().max(1000).nullable().optional(),
    })
    .strict()
    .parse(patch);
  if (!Object.keys(input).length) throw new LedgerError("No changes supplied");
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.installment.findFirst({
      where: { id, userId, archived: false },
    });
    if (!existing) missing("Commitment");
    const totalAmount = input.totalAmount ?? Number(existing.totalAmount);
    const monthlyAmount = input.monthlyAmount ?? Number(existing.monthlyAmount);
    const totalMonths = input.totalMonths ?? existing.totalMonths;
    const openingPaidMonths =
      input.openingPaidMonths ?? existing.openingPaidMonths;
    if (
      cents(monthlyAmount) > cents(totalAmount) ||
      (totalMonths - 1) * cents(monthlyAmount) >= cents(totalAmount)
    )
      throw new LedgerError(
        "Monthly payments must not exceed total and must leave a positive final installment",
      );
    if (openingPaidMonths >= totalMonths)
      throw new LedgerError(
        "Opening paid months must be less than total months",
      );
    if (input.category && input.category !== existing.category) {
      await requireCategory(tx, userId, input.category);
    }
    const updated = await tx.installment.update({
      where: { id },
      data: input,
    });
    if (
      input.openingPaidMonths !== undefined ||
      input.totalMonths !== undefined
    ) {
      await refreshPaymentState(tx, userId, "installment", id);
      return serializeInstallment(
        await tx.installment.findUniqueOrThrow({ where: { id } }),
      );
    }
    return serializeInstallment(updated);
  });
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
export async function updateRecurringExpense(
  id: string,
  patch: {
    name?: string;
    amount?: number;
    billingCycle?:
      | "weekly"
      | "biweekly"
      | "monthly"
      | "quarterly"
      | "semiannual"
      | "yearly";
    dueDay?: number;
    category?: string;
    isActive?: boolean;
    notes?: string | null;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const input = z
    .object({
      name: nameSchema.optional(),
      amount: positiveMoney.optional(),
      billingCycle: recurringSchema.shape.billingCycle,
      dueDay: z.number().int().min(1).max(31).optional(),
      category: categorySchema.shape.name.optional(),
      isActive: z.boolean().optional(),
      notes: z.string().trim().max(1000).nullable().optional(),
    })
    .strict()
    .parse(patch);
  if (!Object.keys(input).length) throw new LedgerError("No changes supplied");
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.recurringExpense.findFirst({
      where: { id, userId, archived: false },
    });
    if (!existing) missing("Commitment");
    if (input.category && input.category !== existing.category) {
      await requireCategory(tx, userId, input.category);
    }
    return serializeRecurringExpense(
      await tx.recurringExpense.update({ where: { id }, data: input }),
    );
  });
}
export async function createGameya(
  input: z.input<typeof gameyaSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId(),
    d = gameyaSchema.parse(input);
  const openingPaidMonths = d.openingPaidMonths ?? 0;
  if (openingPaidMonths >= d.totalMonths)
    throw new LedgerError("Opening paid months must be less than total months");
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "gameya", d, async () =>
      serializeGameya(
        await tx.gameya.create({
          data: {
            ...d,
            userId,
            openingPaidMonths,
            paidMonths: openingPaidMonths,
            startDate: instant(d.startDate ?? cairoDate()),
          },
        }),
      ),
    ),
  );
}
export async function updateGameya(
  id: string,
  patch: {
    name?: string;
    monthlyShare?: number;
    totalMonths?: number;
    openingPaidMonths?: number;
    payoutMonth?: number;
    payoutAmount?: number;
    isActive?: boolean;
  },
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const input = z
    .object({
      name: nameSchema.optional(),
      monthlyShare: positiveMoney.optional(),
      totalMonths: z.number().int().min(1).max(600).optional(),
      openingPaidMonths: z.number().int().min(0).max(599).optional(),
      payoutMonth: z.number().int().min(1).max(600).optional(),
      payoutAmount: positiveMoney.optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .parse(patch);
  if (!Object.keys(input).length) throw new LedgerError("No changes supplied");
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.gameya.findFirst({
      where: { id, userId, archived: false },
    });
    if (!existing) missing("Gam'eya");
    const totalMonths = input.totalMonths ?? existing.totalMonths;
    const payoutMonth = input.payoutMonth ?? existing.payoutMonth;
    const openingPaidMonths =
      input.openingPaidMonths ?? existing.openingPaidMonths;
    if (payoutMonth > totalMonths)
      throw new LedgerError("Payout turn must fit within the term");
    if (openingPaidMonths >= totalMonths)
      throw new LedgerError(
        "Opening paid months must be less than total months",
      );
    const updated = await tx.gameya.update({ where: { id }, data: input });
    if (input.openingPaidMonths !== undefined) {
      await refreshPaymentState(tx, userId, "gameya", id);
      return serializeGameya(
        await tx.gameya.findUniqueOrThrow({ where: { id } }),
      );
    }
    return serializeGameya(updated);
  });
}
export async function payOccurrence(
  kind: CommitmentKind,
  id: string,
  dueDate: string,
  operationKey: string,
  expected?: LedgerContext,
  options?: { amount?: number; paidOn?: string; walletId?: string | null },
) {
  const userId = await ownerId(),
    day = civilDate.parse(dueDate);
  commitmentKind.parse(kind);
  const customAmount =
    options?.amount !== undefined
      ? positiveMoney.parse(options.amount)
      : undefined;
  const customPaidOn =
    options?.paidOn !== undefined ? civilDate.parse(options.paidOn) : undefined;
  const customWalletId =
    options?.walletId !== undefined
      ? options.walletId === null
        ? null
        : z.string().min(1).max(190).parse(options.walletId)
      : undefined;
  const payload =
    customAmount !== undefined ||
    customPaidOn !== undefined ||
    customWalletId !== undefined
      ? {
          kind,
          id,
          day,
          ...(customAmount !== undefined ? { amount: customAmount } : {}),
          ...(customPaidOn !== undefined ? { paidOn: customPaidOn } : {}),
          ...(customWalletId !== undefined ? { walletId: customWalletId } : {}),
        }
      : { kind, id, day };
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "payment", payload, async () => {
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
      if (customWalletId) {
        await requireWallet(tx, userId, customWalletId);
      }
      const category =
        kind === "installment"
          ? plans.installments.find((i) => i.id === id)!.category
          : kind === "recurring"
            ? plans.recurringExpenses.find((r) => r.id === id)!.category
            : "Gam'eya";
      const now = new Date();
      const postedDate = customPaidOn ?? cairoDate(now);
      const txAmount = customAmount ?? due.amount;
      const row = await tx.transaction.create({
        data: {
          userId,
          kind: "commitment",
          sourceType: kind,
          sourceId: id,
          dueDate: sqlDay(day),
          postedOn: sqlDay(postedDate),
          date: customPaidOn ? instant(customPaidOn) : now,
          amount: txAmount,
          description: due.name,
          category,
          walletId: customWalletId ?? null,
        },
      });
      if (customWalletId) {
        await applyWalletBalance(
          tx,
          userId,
          "commitment",
          txAmount,
          customWalletId,
        );
      }
      await refreshPaymentState(tx, userId, kind, id);
      return serializeTransaction(row);
    }),
  );
}
export async function payOffInstallment(
  id: string,
  operationKey: string,
  expected?: LedgerContext,
  options?: { amount?: number; paidOn?: string },
) {
  const userId = await ownerId();
  const customAmount =
    options?.amount !== undefined
      ? positiveMoney.parse(options.amount)
      : undefined;
  const customPaidOn =
    options?.paidOn !== undefined ? civilDate.parse(options.paidOn) : undefined;
  return ledgerWrite(userId, expected, (tx) =>
    once(
      tx,
      userId,
      operationKey,
      "payOffInstallment",
      { id, amount: customAmount, paidOn: customPaidOn },
      async () => {
        const inst = await tx.installment.findFirst({
          where: { id, userId, archived: false },
        });
        if (!inst) missing("Commitment");
        if (inst.status === "completed")
          throw new LedgerError("This installment is already completed", 409);
        const paidAgg = await tx.transaction.aggregate({
          where: {
            userId,
            kind: "commitment",
            sourceType: "installment",
            sourceId: id,
          },
          _sum: { amount: true },
        });
        const paidSoFarCents =
          cents(Number(paidAgg._sum.amount ?? 0)) +
          inst.openingPaidMonths * cents(Number(inst.monthlyAmount));
        const remainingCents = cents(Number(inst.totalAmount)) - paidSoFarCents;
        const payoffAmount =
          customAmount ??
          (remainingCents > 0 ? remainingCents / 100 : 0.01);
        const now = new Date();
        const postedDate = customPaidOn ?? cairoDate(now);
        const txDate = customPaidOn ? instant(customPaidOn) : now;
        const txRow = await tx.transaction.create({
          data: {
            userId,
            kind: "commitment",
            sourceType: "installment",
            sourceId: id,
            dueDate: null,
            postedOn: sqlDay(postedDate),
            date: txDate,
            amount: payoffAmount,
            description: inst.name,
            category: inst.category,
          },
        });
        const updated = await tx.installment.update({
          where: { id },
          data: {
            status: "completed",
            paidMonths: inst.totalMonths,
            lastPaidDate: txRow.date,
          },
        });
        return {
          installment: serializeInstallment(updated),
          transaction: serializeTransaction(txRow),
        };
      },
    ),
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
