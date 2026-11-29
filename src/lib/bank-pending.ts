"use server";

import { z } from "zod";
import { prisma } from "./prisma";
import { ownerId } from "./finance-db";
import { receiveBankMessage } from "./bank-import";
import { decideBankAlert, readBankQueue } from "./bank-db";
import type { BankQueueQuery, BankReview } from "./bank-types";
import type { LedgerContext } from "./types";

const manual = z
  .object({
    text: z.string().min(1).max(4096),
    sender: z.string().trim().max(64).optional(),
    receivedAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

export async function importBankSms(
  input: z.input<typeof manual>,
  operationKey: string,
  expected: LedgerContext,
) {
  const owner = await ownerId(expected.ownerId);
  const message = manual.parse(input);
  return receiveBankMessage(owner, message, {
    source: "manual",
    operationKey,
    context: expected,
  });
}

export async function listPendingBankMessages(
  query: BankQueueQuery,
  expectedOwner: string,
) {
  return readBankQueue(await ownerId(expectedOwner), query);
}

export async function countPendingBankMessages(expectedOwner: string) {
  return prisma.bankAlert.count({
    where: { userId: await ownerId(expectedOwner), status: "pending" },
  });
}

export async function approveBankMessage(
  id: string,
  fields: BankReview,
  operationKey: string,
  expected: LedgerContext,
) {
  const owner = await ownerId(expected.ownerId);
  return decideBankAlert(owner, id, fields, operationKey, expected);
}

export async function denyBankMessage(
  id: string,
  operationKey: string,
  expected: LedgerContext,
) {
  const owner = await ownerId(expected.ownerId);
  return decideBankAlert(owner, id, null, operationKey, expected);
}
