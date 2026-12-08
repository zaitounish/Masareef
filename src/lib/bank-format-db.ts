import { z } from "zod";
import type { BankMessageFormat, Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { normalizeBankSender } from "./bank-device-auth";
import { isBankCurrency, validateBankPattern } from "./bank-format-parser";
import { LedgerError, ledgerWrite } from "./finance-db";
import { categorySchema } from "./validation";
import type { BankFormatInput, BankFormatView } from "./bank-format-types";
import type { LedgerContext } from "./types";

export const bankFormatId = z.string().min(1).max(190);
const format = z
  .object({
    name: z
      .string()
      .min(1)
      .max(80)
      .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value))
      .transform((value) =>
        value.normalize("NFKC").trim().replace(/\s+/gu, " "),
      )
      .pipe(z.string().min(1).max(80)),
    sender: z.string().transform(normalizeBankSender).pipe(z.string().min(1)),
    pattern: z.string().trim(),
    direction: z.enum(["expense", "income"]),
    currency: z
      .string()
      .nullish()
      .transform((value) => value?.trim().toUpperCase() || null)
      .refine(
        (value) => value === null || isBankCurrency(value),
        "Enter a valid currency code",
      ),
    defaultCategory: categorySchema.shape.name
      .nullish()
      .transform((value) => value ?? null),
    dateOrder: z.enum(["auto", "dmy", "mdy", "ymd"]).default("auto"),
  })
  .strict();

const order: Prisma.BankMessageFormatOrderByWithRelationInput[] = [
  { senderNormalized: "asc" },
  { nameKey: "asc" },
  { id: "asc" },
];

function view(row: BankMessageFormat): BankFormatView {
  return {
    id: row.id,
    name: row.name,
    sender: row.senderNormalized,
    pattern: row.pattern,
    direction: row.direction as BankFormatView["direction"],
    dateOrder: row.dateOrder as BankFormatView["dateOrder"],
    currency: row.currency,
    defaultCategory: row.defaultCategory ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function readBankFormats(
  userId: string,
): Promise<BankFormatView[]> {
  return (
    await prisma.bankMessageFormat.findMany({
      where: { userId: bankFormatId.parse(userId) },
      orderBy: order,
    })
  ).map(view);
}

export async function readBankFormatSenders(userId: string) {
  const groups = await prisma.bankMessageFormat.groupBy({
    by: ["senderNormalized"],
    where: { userId: bankFormatId.parse(userId) },
    orderBy: { senderNormalized: "asc" },
  });
  return groups.map((group) => group.senderNormalized);
}

export async function findBankFormatsForSender(
  userId: string,
  sender?: string | null,
): Promise<BankFormatView[]> {
  const senderNormalized = sender && normalizeBankSender(sender);
  if (!senderNormalized) return [];
  return (
    await prisma.bankMessageFormat.findMany({
      where: { userId: bankFormatId.parse(userId), senderNormalized },
      orderBy: order,
    })
  ).map(view);
}

export async function saveBankFormat(
  userId: string,
  input: BankFormatInput,
  context: LedgerContext,
  id?: string,
  expectedUpdatedAt?: string,
) {
  const parsed = format.parse(input);
  const validation = validateBankPattern(parsed.pattern);
  if (!validation.ok)
    throw new LedgerError(
      "Invalid bank message pattern (" +
        validation.reason.replaceAll("_", " ") +
        ")",
    );
  const { sender: senderNormalized, ...fields } = parsed;
  const data = {
    ...fields,
    senderNormalized,
    nameKey: fields.name.toLowerCase(),
  };
  return ledgerWrite(userId, context, async (tx) => {
    const previous = id
      ? await tx.bankMessageFormat.findFirst({ where: { id, userId } })
      : null;
    if (id && !previous) throw new LedgerError("Message format not found", 404);
    const matchingName = await tx.bankMessageFormat.findUnique({
      where: {
        userId_senderNormalized_nameKey: {
          userId,
          senderNormalized,
          nameKey: data.nameKey,
        },
      },
    });
    const same =
      matchingName &&
      matchingName.name === data.name &&
      matchingName.pattern === data.pattern &&
      matchingName.currency === data.currency &&
      matchingName.defaultCategory === data.defaultCategory &&
      matchingName.direction === data.direction &&
      matchingName.dateOrder === data.dateOrder;
    if (matchingName && (!previous || matchingName.id === previous.id) && same)
      return view(matchingName);
    if (matchingName && matchingName.id !== previous?.id)
      throw new LedgerError(
        "This bank already has a format with this name",
        409,
      );
    if (!previous) {
      const existingCount = await tx.bankMessageFormat.count({
        where: { userId },
      });
      if (existingCount >= 50)
        throw new LedgerError(
          "You can save up to 50 bank message formats.",
          409,
        );
      return view(
        await tx.bankMessageFormat.create({ data: { ...data, userId } }),
      );
    }
    if (
      expectedUpdatedAt !== undefined &&
      expectedUpdatedAt !== previous.updatedAt.toISOString()
    )
      throw new LedgerError(
        "This format changed. Reopen it before editing.",
        409,
      );
    const updatedAt = new Date(
      Math.max(Date.now(), previous.updatedAt.getTime() + 1),
    );
    return view(
      await tx.bankMessageFormat.update({
        where: { id: previous.id },
        data: { ...data, updatedAt },
      }),
    );
  });
}

export async function removeBankFormat(
  userId: string,
  id: string,
  context: LedgerContext,
  expectedUpdatedAt?: string,
) {
  return ledgerWrite(userId, context, async (tx) => {
    const current = await tx.bankMessageFormat.findFirst({
      where: { id, userId },
      select: { id: true, updatedAt: true },
    });
    if (!current) return { deleted: false };
    if (
      expectedUpdatedAt !== undefined &&
      current.updatedAt.toISOString() !== expectedUpdatedAt
    )
      throw new LedgerError(
        "This format changed. Reopen it before deleting.",
        409,
      );
    await tx.bankMessageFormat.delete({ where: { id: current.id } });
    return { deleted: true };
  });
}
