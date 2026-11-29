"use server";

import { ownerId } from "./finance-db";
import {
  bankFormatId,
  readBankFormats,
  readBankFormatSenders,
  removeBankFormat,
  saveBankFormat,
} from "./bank-format-db";
import type { BankFormatInput } from "./bank-format-types";
import type { LedgerContext } from "./types";

export async function listBankFormats(expectedOwner: string) {
  return readBankFormats(await ownerId(expectedOwner));
}

export async function listBankFormatSenders(expectedOwner: string) {
  return readBankFormatSenders(await ownerId(expectedOwner));
}

export async function createBankFormat(
  input: BankFormatInput,
  context: LedgerContext,
) {
  return saveBankFormat(await ownerId(context.ownerId), input, context);
}

export async function updateBankFormat(
  id: string,
  input: BankFormatInput,
  context: LedgerContext,
  expectedUpdatedAt?: string,
) {
  return saveBankFormat(
    await ownerId(context.ownerId),
    input,
    context,
    bankFormatId.parse(id),
    expectedUpdatedAt,
  );
}

export async function deleteBankFormat(
  id: string,
  context: LedgerContext,
  expectedUpdatedAt?: string,
) {
  return removeBankFormat(
    await ownerId(context.ownerId),
    bankFormatId.parse(id),
    context,
    expectedUpdatedAt,
  );
}
