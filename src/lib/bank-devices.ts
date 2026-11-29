"use server";

import { z } from "zod";
import { ledgerWrite } from "@/lib/finance-db";
import { requireUserId } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { bankTokenHash, newBankToken } from "@/lib/bank-device-auth";
import { parseBankSenderList } from "@/lib/bank-sender";
import type { LedgerContext } from "@/lib/types";

const expectedLedger = z.object({
  ownerId: z.string().min(1).max(190),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const senderList = z.array(z.string()).transform((lines, ctx) => {
  const result = parseBankSenderList(lines);
  if ("allowedSenders" in result) return result.allowedSenders;
  ctx.addIssue({
    code: "custom",
    message: "Enter valid bank sender names or numbers.",
  });
  return z.NEVER;
});
const deviceIdSchema = z.string().min(1).max(190);
const registration = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .refine((name) => !/[\p{Cc}\p{Cf}]/u.test(name)),
    allowedSenders: senderList,
  })
  .strict();
const fields = {
  id: true,
  name: true,
  allowedSenders: true,
  tokenHint: true,
  currency: true,
  createdAt: true,
  lastUsedAt: true,
  revokedAt: true,
} as const;
type DeviceRow = {
  id: string;
  name: string;
  allowedSenders: string[];
  tokenHint: string;
  currency: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};
function deviceView(row: DeviceRow) {
  return {
    id: row.id,
    name: row.name,
    allowedSenders: row.allowedSenders,
    tokenHint: row.tokenHint,
    currency: row.currency,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

export async function listBankDevices(context: LedgerContext) {
  const userId = await requireUserId();
  return ledgerWrite(userId, expectedLedger.parse(context), async (tx) => {
    const rows = await tx.bankDeviceToken.findMany({
      where: { userId },
      select: fields,
      orderBy: [
        { revokedAt: { sort: "desc", nulls: "first" } },
        { createdAt: "desc" },
      ],
      take: 100,
    });
    return rows.map(deviceView);
  });
}

export async function createBankDevice(
  input: { name: string; allowedSenders: string[] },
  context: LedgerContext,
) {
  const userId = await requireUserId();
  const expected = expectedLedger.parse(context);
  const { name, allowedSenders } = registration.parse(input);
  const quota = await rateLimit("bank-device-pair", userId, 24);
  if (!quota.allowed)
    throw new Error("Too many device registrations. Try again later.");
  return ledgerWrite(userId, expected, async (tx) => {
    const active = await tx.bankDeviceToken.count({
      where: { userId, revokedAt: null },
    });
    if (active >= 12)
      throw new Error("Revoke an existing device before pairing another.");
    const token = newBankToken();
    const row = await tx.bankDeviceToken.create({
      data: {
        userId,
        name,
        allowedSenders,
        currency: expected.currency,
        tokenHash: bankTokenHash(token),
        tokenHint: token.slice(-6),
      },
      select: fields,
    });
    return { device: deviceView(row), token };
  });
}

function sameSenders(current: string[], incoming: string[]) {
  if (current.length !== incoming.length) return false;
  const members = new Set(current);
  return incoming.every((sender) => members.has(sender));
}

export async function updateBankDeviceSenders(
  input: { id: string; previousSenders: string[]; allowedSenders: string[] },
  context: LedgerContext,
) {
  const userId = await requireUserId();
  const expected = expectedLedger.parse(context);
  const { id, previousSenders, allowedSenders } = z
    .object({
      id: deviceIdSchema,
      previousSenders: senderList,
      allowedSenders: senderList,
    })
    .strict()
    .parse(input);
  return ledgerWrite(userId, expected, async (tx) => {
    const where = { id, userId, revokedAt: null };
    const current = await tx.bankDeviceToken.findFirst({
      where,
      select: fields,
    });
    if (!current) return { status: "unavailable" } as const;
    if (sameSenders(current.allowedSenders, allowedSenders))
      return { status: "updated", device: deviceView(current) } as const;
    if (!sameSenders(current.allowedSenders, previousSenders))
      return { status: "conflict", device: deviceView(current) } as const;
    const updated = await tx.bankDeviceToken.update({
      where,
      data: { allowedSenders },
      select: fields,
    });
    return { status: "updated", device: deviceView(updated) } as const;
  });
}

export async function revokeBankDevice(id: string, context: LedgerContext) {
  const userId = await requireUserId();
  const deviceId = deviceIdSchema.parse(id);
  await ledgerWrite(userId, expectedLedger.parse(context), async (tx) => {
    await tx.bankDeviceToken.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
}
