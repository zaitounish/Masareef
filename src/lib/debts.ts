"use server";

import { z } from "zod";
import { prisma } from "./prisma";
import { cairoDate, cents, sqlDay } from "./finance";
import {
  applyWalletBalance,
  ensureCategories,
  LedgerError,
  ledgerWrite,
  once,
  ownerId,
  requireCategory,
  requireWallet,
} from "./finance-db";
import { serializeDebt, serializeTransaction } from "./serializers";
import type { LedgerContext } from "./types";
import { debtSchema, debtSettleSchema } from "./validation";

export async function listDebts(expectedOwner?: string) {
  const userId = await ownerId(expectedOwner);
  const rows = await prisma.debt.findMany({
    where: { userId, archived: false },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  return rows.map(serializeDebt);
}

export async function createDebt(
  input: z.input<typeof debtSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const d = debtSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "createDebt", d, async () => {
      const row = await tx.debt.create({
        data: {
          userId,
          personName: d.personName,
          direction: d.direction,
          originalAmount: d.originalAmount,
          settledAmount: 0,
          dueDate: d.dueDate ? sqlDay(d.dueDate) : null,
          notes: d.notes ?? null,
          status: "open",
        },
      });
      return serializeDebt(row);
    }),
  );
}

export async function updateDebt(
  id: string,
  patch: Partial<z.input<typeof debtSchema>>,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const input = debtSchema.partial().parse(patch);
  if (!Object.keys(input).length) {
    throw new LedgerError("No changes supplied");
  }
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.debt.findFirst({
      where: { id, userId, archived: false },
    });
    if (!existing) throw new LedgerError("Debt not found", 404);
    const nextOriginal =
      input.originalAmount ?? Number(existing.originalAmount);
    if (cents(nextOriginal) < cents(Number(existing.settledAmount))) {
      throw new LedgerError(
        "Original amount cannot be less than settled amount",
        409,
      );
    }
    const nextStatus =
      cents(Number(existing.settledAmount)) >= cents(nextOriginal)
        ? "settled"
        : "open";
    const updated = await tx.debt.update({
      where: { id },
      data: {
        ...(input.personName !== undefined
          ? { personName: input.personName }
          : {}),
        ...(input.direction !== undefined
          ? { direction: input.direction }
          : {}),
        ...(input.originalAmount !== undefined
          ? { originalAmount: input.originalAmount }
          : {}),
        ...(input.dueDate !== undefined
          ? { dueDate: input.dueDate ? sqlDay(input.dueDate) : null }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        status: nextStatus,
      },
    });
    return serializeDebt(updated);
  });
}

export async function settleDebt(
  id: string,
  input: z.input<typeof debtSettleSchema>,
  operationKey: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const d = debtSettleSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "settleDebt", { id, ...d }, async () => {
      const debt = await tx.debt.findFirst({
        where: { id, userId, archived: false },
      });
      if (!debt) throw new LedgerError("Debt not found", 404);
      const nextSettledCents =
        cents(Number(debt.settledAmount)) + cents(d.amount);
      const originalCents = cents(Number(debt.originalAmount));
      if (nextSettledCents > originalCents) {
        throw new LedgerError(
          "Settlement amount exceeds remaining debt balance",
          409,
        );
      }
      const nextSettled = nextSettledCents / 100;
      const nextStatus = nextSettledCents >= originalCents ? "settled" : "open";
      const updatedDebt = await tx.debt.update({
        where: { id },
        data: { settledAmount: nextSettled, status: nextStatus },
      });
      let createdTx = null;
      if (d.createTransaction) {
        const txKind =
          d.transactionKind ??
          (debt.direction === "lent" ? "receipt" : "expense");
        if (d.walletId) {
          await requireWallet(tx, userId, d.walletId);
        }
        let txCategory = d.category;
        if (txCategory) {
          if (txKind !== "receipt" || txCategory !== "Bank income") {
            await requireCategory(tx, userId, txCategory);
          }
        } else if (txKind === "receipt") {
          txCategory = "Bank income";
        } else {
          await ensureCategories(tx, userId);
          const fallback = await tx.category.findFirst({
            where: { userId, archived: false },
            orderBy: [{ order: "asc" }, { name: "asc" }],
          });
          txCategory = fallback?.name ?? "Not Settled";
        }
        const day = d.date ?? cairoDate();
        createdTx = await tx.transaction.create({
          data: {
            userId,
            date: new Date(day + "T12:00:00Z"),
            postedOn: sqlDay(day),
            amount: d.amount,
            description: debt.personName,
            category: txCategory,
            kind: txKind,
            sourceType: "debt",
            sourceId: debt.id,
            walletId: d.walletId ?? null,
          },
        });
        if (d.walletId) {
          await applyWalletBalance(tx, userId, txKind, d.amount, d.walletId);
        }
      }
      return {
        debt: serializeDebt(updatedDebt),
        transaction: createdTx ? serializeTransaction(createdTx) : null,
      };
    }),
  );
}

export async function deleteDebt(id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.debt.findFirst({
      where: { id, userId, archived: false },
      select: { id: true },
    });
    if (!existing) throw new LedgerError("Debt not found", 404);
    await tx.debt.update({
      where: { id },
      data: { archived: true },
    });
    return { success: true };
  });
}
