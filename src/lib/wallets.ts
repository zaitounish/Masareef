"use server";

import { z } from "zod";
import { prisma } from "./prisma";
import { cairoDate, sqlDay } from "./finance";
import {
  applyWalletBalance,
  LedgerError,
  ledgerWrite,
  once,
  ownerId,
  requireWallet,
} from "./finance-db";
import { serializeTransaction, serializeWallet } from "./serializers";
import type { LedgerContext } from "./types";
import { walletSchema, walletTransferSchema } from "./validation";

export async function listWallets(expectedOwner?: string) {
  const userId = await ownerId(expectedOwner);
  const rows = await prisma.wallet.findMany({
    where: { userId, archived: false },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return rows.map(serializeWallet);
}

export async function createWallet(
  input: z.input<typeof walletSchema>,
  operationKey?: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const d = walletSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "createWallet", d, async () => {
      const existing = await tx.wallet.findFirst({
        where: { userId, name: { equals: d.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing) {
        throw new LedgerError("A wallet with this name already exists", 409);
      }
      if (d.isDefault) {
        await tx.wallet.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }
      const row = await tx.wallet.create({
        data: {
          userId,
          name: d.name,
          type: d.type,
          balance: d.balance ?? 0,
          creditLimit: d.creditLimit ?? null,
          statementBalance: d.statementBalance ?? null,
          dueDay: d.dueDay ?? null,
          isDefault: d.isDefault ?? false,
        },
      });
      return serializeWallet(row);
    }),
  );
}

export async function updateWallet(
  id: string,
  patch: Partial<z.input<typeof walletSchema>>,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const input = walletSchema.partial().parse(patch);
  if (!Object.keys(input).length) {
    throw new LedgerError("No changes supplied");
  }
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.wallet.findFirst({
      where: { id, userId, archived: false },
    });
    if (!existing) throw new LedgerError("Wallet not found", 404);
    if (input.name && input.name !== existing.name) {
      const dup = await tx.wallet.findFirst({
        where: {
          userId,
          id: { not: id },
          name: { equals: input.name, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (dup) {
        throw new LedgerError("A wallet with this name already exists", 409);
      }
    }
    if (input.isDefault === true) {
      await tx.wallet.updateMany({
        where: { userId, id: { not: id }, isDefault: true },
        data: { isDefault: false },
      });
    }
    const updated = await tx.wallet.update({
      where: { id },
      data: input,
    });
    return serializeWallet(updated);
  });
}

export async function deleteWallet(id: string, expected?: LedgerContext) {
  const userId = await ownerId();
  return ledgerWrite(userId, expected, async (tx) => {
    const existing = await tx.wallet.findFirst({
      where: { id, userId, archived: false },
      select: { id: true },
    });
    if (!existing) throw new LedgerError("Wallet not found", 404);
    await tx.wallet.update({
      where: { id },
      data: { archived: true, isDefault: false },
    });
    return { success: true };
  });
}

export async function recordWalletTransfer(
  input: z.input<typeof walletTransferSchema>,
  operationKey: string,
  expected?: LedgerContext,
) {
  const userId = await ownerId();
  const d = walletTransferSchema.parse(input);
  return ledgerWrite(userId, expected, (tx) =>
    once(tx, userId, operationKey, "walletTransfer", d, async () => {
      const [fromWallet, toWallet] = await Promise.all([
        requireWallet(tx, userId, d.fromWalletId),
        requireWallet(tx, userId, d.toWalletId),
      ]);
      await applyWalletBalance(
        tx,
        userId,
        "wallet_transfer",
        d.amount,
        d.fromWalletId,
        d.toWalletId,
      );
      const day = d.date ?? cairoDate();
      const entry = await tx.transaction.create({
        data: {
          userId,
          date: new Date(day + "T12:00:00Z"),
          postedOn: sqlDay(day),
          amount: d.amount,
          description: d.description ?? `${fromWallet.name} → ${toWallet.name}`,
          category: "Transfer",
          kind: "wallet_transfer",
          walletId: d.fromWalletId,
          toWalletId: d.toWalletId,
          notes: d.notes ?? null,
        },
      });
      const [updatedFrom, updatedTo] = await Promise.all([
        tx.wallet.findUniqueOrThrow({ where: { id: d.fromWalletId } }),
        tx.wallet.findUniqueOrThrow({ where: { id: d.toWalletId } }),
      ]);
      return {
        transaction: serializeTransaction(entry),
        fromWallet: serializeWallet(updatedFrom),
        toWallet: serializeWallet(updatedTo),
      };
    }),
  );
}
