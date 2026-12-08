import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { BankAlert, Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { normalizeBankSender } from "./bank-device-auth";
import { addDays, agendaForPeriod, dateColumn, sqlDay } from "./finance";
import {
  applyWalletBalance,
  fetchAgendaPlans,
  ledgerWrite,
  LedgerError,
  once,
  refreshPaymentState,
  requireCategory,
  requireWallet,
} from "./finance-db";
import {
  categorySchema,
  civilDate,
  currencySchema,
  operationKeySchema,
  positiveMoney,
} from "./validation";
import type { LedgerContext } from "./types";
import type {
  BankAlertView,
  BankAlertCandidate,
  BankBulkAction,
  BankBulkOptions,
  BankBulkResult,
  BankDelivery,
  BankIntake,
  BankQueueQuery,
  BankReview,
} from "./bank-types";

const currency = z.string().regex(/^[A-Z]{3}$/);
const direction = z.enum(["expense", "income"]);
const reviewDirection = z.enum([
  "expense",
  "income",
  "refund",
  "wallet_transfer",
]);
const label = z.string().trim().min(1).max(500);
const alertIdSchema = z.string().min(1).max(190);
const bulkAlertIdsSchema = z.array(alertIdSchema).min(1).max(100);
const bulkActionSchema = z.enum(["approve", "deny"]);
const bulkOptionsSchema = z
  .object({
    category: categorySchema.shape.name.optional(),
  })
  .strict();

export function normalizeMerchantKey(description: string): string {
  return description
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase()
    .slice(0, 120)
    .trimEnd();
}
const candidate = z
  .object({
    direction: direction.nullable(),
    amount: positiveMoney.nullable(),
    currency: currency.nullable(),
    postedOn: civilDate.nullable(),
    description: label.nullable(),
    reference: z.string().trim().min(1).max(120).nullish(),
  })
  .strict();
const signature = z
  .string()
  .regex(/^[0-9a-f]{64}$/i)
  .transform((value) => value.toLowerCase());
const delivery = z
  .object({
    source: z.enum(["device", "manual"]),
    sender: z.string().trim().min(1).max(100).nullish(),
    receivedAt: z.iso.datetime({ offset: true }).optional(),
    eventKey: operationKeySchema.optional(),
    contentSignature: signature.optional(),
  })
  .strict();
const intake = delivery.extend({
  candidate,
  legacyCandidate: candidate.optional(),
});
const review = z
  .object({
    direction: reviewDirection,
    amount: positiveMoney,
    currency,
    postedOn: civilDate,
    description: label,
    category: categorySchema.shape.name.optional(),
    confirmedSettlement: z.boolean().optional(),
    walletId: z.string().min(1).max(190).nullable().optional(),
    fromWalletId: z.string().min(1).max(190).nullable().optional(),
    toWalletId: z.string().min(1).max(190).nullable().optional(),
    originalAmount: positiveMoney.nullable().optional(),
    originalCurrency: currencySchema.nullable().optional(),
    commitment: z
      .object({
        kind: z.enum(["installment", "recurring", "gameya"]),
        id: z.string().min(1).max(190),
        dueDate: civilDate,
      })
      .strict()
      .optional(),
  })
  .strict();
const queueQuery = z.object({
  search: z.string().trim().max(160).optional(),
  limit: z.number().int().min(1).max(100).default(30),
  cursor: z.string().max(512).optional(),
});
const cursorSchema = z.tuple([z.iso.datetime(), z.string().min(1).max(160)]);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function view(
  row: BankAlert,
  suggestedCategory?: string | null,
): BankAlertView {
  return {
    id: row.id,
    source: row.source as BankAlertView["source"],
    sender: row.sender,
    status:
      row.status === "approved" && !row.transactionId
        ? "reversed"
        : (row.status as BankAlertView["status"]),
    direction: row.direction as BankAlertView["direction"],
    amount: row.amount === null ? null : Number(row.amount),
    currency: row.currency,
    description: row.description,
    postedOn: row.postedOn ? dateColumn(row.postedOn) : null,
    reference: row.reference,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    transactionId: row.transactionId,
    possibleDuplicate: row.possibleDuplicate,
    ...(suggestedCategory !== undefined ? { suggestedCategory } : {}),
  };
}

function deliveryIdentity(input: BankDelivery, deviceId?: string) {
  const sender = input.sender ? normalizeBankSender(input.sender) : null;
  if (input.sender && !sender)
    throw new LedgerError("Enter the bank sender name or phone number");
  if ((input.source === "device") !== Boolean(deviceId))
    throw new LedgerError("Invalid bank alert source", 401);
  if (input.source === "manual" && !input.eventKey)
    throw new LedgerError("Missing import identifier");
  const eventHash = input.eventKey
    ? digest([input.source, deviceId ?? null, input.eventKey])
    : null;
  return { sender, eventHash };
}

function parsedFingerprint(
  sender: string | null,
  timestamp: string | undefined,
  data: BankAlertCandidate,
) {
  return digest([
    sender,
    timestamp ?? null,
    data.direction,
    data.amount,
    data.currency,
    data.postedOn,
    data.description,
    data.reference ?? null,
  ]);
}

async function checkDevice(
  tx: Prisma.TransactionClient,
  owner: string,
  sender: string | null,
  deviceId?: string,
) {
  if (!deviceId) return;
  const device = await tx.bankDeviceToken.findFirst({
    where: { id: deviceId, userId: owner, revokedAt: null },
    select: {
      allowedSenders: true,
      currency: true,
      user: { select: { currency: true } },
    },
  });
  if (!device) throw new LedgerError("Device unavailable", 401);
  if (!sender || !device.allowedSenders.includes(sender))
    throw new LedgerError("Sender unavailable", 403);
  if (device.currency !== device.user.currency)
    throw new LedgerError("Device currency changed", 409);
}

async function touchDevice(tx: Prisma.TransactionClient, deviceId?: string) {
  if (deviceId)
    await tx.bankDeviceToken.update({
      where: { id: deviceId },
      data: { lastUsedAt: new Date() },
    });
}

function signedFingerprint(
  contentSignature: string | undefined,
  parsedHash: string,
) {
  return contentSignature
    ? "sms2:" + contentSignature + ":" + parsedHash
    : parsedHash;
}

// Older receipts retained only parsed fields. Verify those once before adopting the content signature.
async function replay(
  tx: Prisma.TransactionClient,
  owner: string,
  eventHash: string | null,
  contentSignature: string | undefined,
  hashes: string[],
) {
  if (!eventHash) return null;
  const row = await tx.bankAlert.findUnique({
    where: { userId_eventHash: { userId: owner, eventHash } },
  });
  if (!row) return null;
  const [version, storedSignature, oldHash] = row.fingerprint.split(":");
  const conflict = () =>
    new LedgerError(
      "Delivery identifier already used for different details",
      409,
    );
  if (version === "sms2") {
    if (
      contentSignature
        ? storedSignature !== contentSignature
        : !hashes.includes(oldHash)
    )
      throw conflict();
  } else {
    if (!hashes.length) return null;
    if (!hashes.includes(row.fingerprint)) throw conflict();
    if (contentSignature)
      await tx.bankAlert.update({
        where: { id: row.id },
        data: {
          fingerprint: signedFingerprint(contentSignature, row.fingerprint),
        },
      });
  }
  return view(row);
}

export async function findBankDelivery(
  owner: string,
  request: BankDelivery & { contentSignature: string },
  deviceId?: string,
  expected?: LedgerContext,
  legacyCandidate?: BankAlertCandidate,
): Promise<BankAlertView | null> {
  const input = delivery.extend({ contentSignature: signature }).parse(request);
  const { sender, eventHash } = deliveryIdentity(input, deviceId);
  const hashes = legacyCandidate
    ? [
        parsedFingerprint(
          sender,
          input.receivedAt,
          candidate.parse(legacyCandidate),
        ),
      ]
    : [];
  return ledgerWrite(
    owner,
    expected,
    async (tx) => {
      await checkDevice(tx, owner, sender, deviceId);
      const previous = await replay(
        tx,
        owner,
        eventHash,
        input.contentSignature,
        hashes,
      );
      if (previous) await touchDevice(tx, deviceId);
      return previous;
    },
    { allowUnconfirmed: true },
  );
}

export async function intakeBankAlert(
  owner: string,
  event: BankIntake,
  deviceId?: string,
  expected?: LedgerContext,
): Promise<BankAlertView> {
  const input = intake.parse(event);
  const data = input.candidate;
  const { sender, eventHash } = deliveryIdentity(input, deviceId);
  const parsedHash = parsedFingerprint(sender, input.receivedAt, data);
  const fingerprint = signedFingerprint(input.contentSignature, parsedHash);
  const hashes = [parsedHash];
  if (input.legacyCandidate)
    hashes.push(
      parsedFingerprint(sender, input.receivedAt, input.legacyCandidate),
    );

  return ledgerWrite(
    owner,
    expected,
    async (tx) => {
      await checkDevice(tx, owner, sender, deviceId);
      const existing = await replay(
        tx,
        owner,
        eventHash,
        input.contentSignature,
        hashes,
      );
      await touchDevice(tx, deviceId);
      if (existing) return existing;

      const postedOn = data.postedOn ? sqlDay(data.postedOn) : null;
      const matches: Prisma.BankAlertWhereInput[] = [];
      if (data.reference) matches.push({ reference: data.reference });
      if (data.amount && data.direction && data.currency) {
        matches.push({
          amount: data.amount,
          direction: data.direction,
          currency: data.currency,
          ...(postedOn
            ? { postedOn }
            : { createdAt: { gte: new Date(Date.now() - 48 * 3600_000) } }),
        });
      }
      if (!matches.length) {
        matches.push({
          OR: [
            { fingerprint: parsedHash },
            { fingerprint: { endsWith: ":" + parsedHash } },
          ],
          createdAt: { gte: new Date(Date.now() - 48 * 3600_000) },
        });
      }
      // Pasted alerts can omit the sender. A matching candidate is shown for review only.
      const similar: Prisma.BankAlertWhereInput = {
        userId: owner,
        ...(sender ? { AND: [{ OR: [{ sender }, { sender: null }] }] } : {}),
        OR: matches,
      };
      const alertDuplicate =
        matches.length > 0 &&
        Boolean(
          await tx.bankAlert.findFirst({ where: similar, select: { id: true } }),
        );
      const txDuplicate = Boolean(
        data.amount &&
          data.postedOn &&
          (await tx.transaction.findFirst({
            where: {
              userId: owner,
              amount: data.amount,
              postedOn: {
                gte: sqlDay(addDays(data.postedOn, -1)),
                lte: sqlDay(addDays(data.postedOn, 1)),
              },
            },
            select: { id: true },
          })),
      );
      const possibleDuplicate = alertDuplicate || txDuplicate;
      if (alertDuplicate) {
        await tx.bankAlert.updateMany({
          where: { ...similar, status: "pending", possibleDuplicate: false },
          data: { possibleDuplicate: true },
        });
      }
      return view(
        await tx.bankAlert.create({
          data: {
            userId: owner,
            source: input.source,
            eventHash:
              eventHash ?? digest([input.source, deviceId ?? null, randomUUID()]),
            fingerprint,
            sender,
            possibleDuplicate,
            receivedAt: input.receivedAt ? new Date(input.receivedAt) : null,
            direction: data.direction,
            amount: data.amount,
            currency: data.currency,
            description: data.description,
            reference: data.reference,
            postedOn,
          },
        }),
      );
    },
    { allowUnconfirmed: true },
  );
}

export async function readBankQueue(owner: string, input: BankQueueQuery) {
  const { search, limit, cursor } = queueQuery.parse(input);
  const where: Prisma.BankAlertWhereInput = {
    userId: owner,
    status: "pending",
  };
  if (search)
    where.OR = ["sender", "description", "reference"].map((key) => ({
      [key]: { contains: search, mode: "insensitive" },
    }));
  let pageWhere = where;
  if (cursor) {
    try {
      const [timestamp, id] = cursorSchema.parse(
        JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")),
      );
      const createdAt = new Date(timestamp);
      pageWhere = {
        AND: [
          where,
          {
            OR: [
              { createdAt: { lt: createdAt } },
              { createdAt, id: { lt: id } },
            ],
          },
        ],
      };
    } catch {
      throw new LedgerError("Invalid pending queue cursor");
    }
  }
  const { rows, totalCount, ruleMap, formatMap } = await prisma.$transaction(
    async (tx) => {
      const [foundRows, count] = await Promise.all([
        tx.bankAlert.findMany({
          where: pageWhere,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
        }),
        tx.bankAlert.count({ where }),
      ]);
      const page = foundRows.slice(0, limit);
      const merchantKeys = [
        ...new Set(
          page
            .map((r) => (r.description ? normalizeMerchantKey(r.description) : ""))
            .filter(Boolean),
        ),
      ];
      const senders = [
        ...new Set(
          page
            .map((r) => (r.sender ? normalizeBankSender(r.sender) : null))
            .filter((s): s is string => Boolean(s)),
        ),
      ];
      const [rules, formats] = await Promise.all([
        merchantKeys.length
          ? tx.merchantRule.findMany({
              where: { userId: owner, merchantKey: { in: merchantKeys } },
              select: { merchantKey: true, category: true },
            })
          : [],
        senders.length
          ? tx.bankMessageFormat.findMany({
              where: {
                userId: owner,
                senderNormalized: { in: senders },
                defaultCategory: { not: null },
              },
              orderBy: [
                { senderNormalized: "asc" },
                { nameKey: "asc" },
                { id: "asc" },
              ],
              select: { senderNormalized: true, defaultCategory: true },
            })
          : [],
      ]);
      const nextRuleMap = new Map(
        rules.map((r) => [r.merchantKey, r.category]),
      );
      const nextFormatMap = new Map<string, string>();
      for (const fmt of formats) {
        if (fmt.defaultCategory && !nextFormatMap.has(fmt.senderNormalized)) {
          nextFormatMap.set(fmt.senderNormalized, fmt.defaultCategory);
        }
      }
      return {
        rows: foundRows,
        totalCount: count,
        ruleMap: nextRuleMap,
        formatMap: nextFormatMap,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
  const items = rows.slice(0, limit).map((row) => {
    const key = row.description ? normalizeMerchantKey(row.description) : "";
    const senderKey = row.sender ? normalizeBankSender(row.sender) : null;
    const suggested =
      (key ? ruleMap.get(key) : undefined) ??
      (senderKey ? formatMap.get(senderKey) : undefined) ??
      null;
    return view(row, suggested);
  });
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
          "base64url",
        )
      : null;
  return { items, totalCount, nextCursor };
}

export async function readReviewedBankAlerts(
  owner: string,
  input: BankQueueQuery,
) {
  const { search, limit, cursor } = queueQuery.parse(input);
  const where: Prisma.BankAlertWhereInput = {
    userId: owner,
    status: { in: ["approved", "denied"] },
  };
  if (search)
    where.OR = ["sender", "description", "reference"].map((key) => ({
      [key]: { contains: search, mode: "insensitive" },
    }));
  let pageWhere = where;
  if (cursor) {
    try {
      const [timestamp, id] = cursorSchema.parse(
        JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")),
      );
      const decidedAt = new Date(timestamp);
      pageWhere = {
        AND: [
          where,
          {
            OR: [
              { decidedAt: { lt: decidedAt } },
              { decidedAt, id: { lt: id } },
            ],
          },
        ],
      };
    } catch {
      throw new LedgerError("Invalid pending queue cursor");
    }
  }
  const [rows, totalCount] = await prisma.$transaction(
    [
      prisma.bankAlert.findMany({
        where: pageWhere,
        orderBy: [{ decidedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
      }),
      prisma.bankAlert.count({ where }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const items = rows.slice(0, limit).map((row) => view(row));
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(
          JSON.stringify([last.decidedAt ?? last.createdAt, last.id]),
        ).toString("base64url")
      : null;
  return { items, totalCount, nextCursor };
}

export async function decideBankAlert(
  owner: string,
  id: string,
  fields: BankReview | null,
  operationKey: string,
  expected: LedgerContext,
) {
  operationKeySchema.parse(operationKey);
  return ledgerWrite(owner, expected, async (tx) => {
    const row = await tx.bankAlert.findFirst({ where: { id, userId: owner } });
    if (!row) throw new LedgerError("Bank alert not found", 404);
    // The alert itself is the permanent decision key, including after its posting is reversed.
    if (row.status !== "pending") return view(row);
    if (fields === null)
      return view(
        await tx.bankAlert.update({
          where: { id },
          data: { status: "denied", decidedAt: new Date() },
        }),
      );

    const entry = review.parse(fields);
    if (entry.currency !== expected.currency)
      throw new LedgerError("Enter the amount in your ledger currency", 409);
    if (
      row.currency &&
      row.currency !== entry.currency &&
      !entry.confirmedSettlement
    )
      throw new LedgerError(
        "Confirm the bank's settled amount in your ledger currency",
        409,
      );
    if (entry.direction === "expense" || entry.direction === "refund") {
      if (!entry.category)
        throw new LedgerError(
          entry.direction === "refund"
            ? "Choose an available category"
            : "Choose an expense category",
        );
      await requireCategory(tx, owner, entry.category);
    }
    if (entry.direction !== "expense" && entry.commitment)
      throw new LedgerError("Scheduled payments can only be linked to expenses");
    if (entry.direction === "wallet_transfer") {
      if (
        !entry.fromWalletId ||
        !entry.toWalletId ||
        entry.fromWalletId === entry.toWalletId
      ) {
        throw new LedgerError("Choose two different wallets");
      }
      await Promise.all([
        requireWallet(tx, owner, entry.fromWalletId),
        requireWallet(tx, owner, entry.toWalletId),
      ]);
      const transaction = await tx.transaction.create({
        data: {
          userId: owner,
          amount: entry.amount,
          postedOn: sqlDay(entry.postedOn),
          date: new Date(entry.postedOn + "T12:00:00Z"),
          description: entry.description,
          category: "Transfer",
          kind: "wallet_transfer",
          sourceType: "bankAlert",
          sourceId: id,
          walletId: entry.fromWalletId,
          toWalletId: entry.toWalletId,
          originalAmount: entry.originalAmount ?? null,
          originalCurrency: entry.originalCurrency ?? null,
        },
        select: { id: true },
      });
      await applyWalletBalance(
        tx,
        owner,
        "wallet_transfer",
        entry.amount,
        entry.fromWalletId,
        entry.toWalletId,
      );
      return view(
        await tx.bankAlert.update({
          where: { id },
          data: {
            status: "approved",
            decidedAt: new Date(),
            transactionId: transaction.id,
          },
        }),
      );
    }
    if (entry.walletId) {
      await requireWallet(tx, owner, entry.walletId);
    }
    let linkedCommitment: {
      kind: "installment" | "recurring" | "gameya";
      id: string;
      dueDate: string;
    } | null = null;
    if (entry.direction === "expense" && entry.commitment) {
      const c = entry.commitment;
      const existingPayment = await tx.transaction.findFirst({
        where: {
          userId: owner,
          kind: "commitment",
          sourceType: c.kind,
          sourceId: c.id,
          dueDate: sqlDay(c.dueDate),
        },
        select: { id: true },
      });
      if (existingPayment)
        throw new LedgerError(
          "This scheduled payment has already been paid",
          409,
        );
      const plans = await fetchAgendaPlans(tx, owner);
      const due = agendaForPeriod(plans, c.dueDate, c.dueDate, []).find(
        (o) => o.kind === c.kind && o.commitmentId === c.id,
      );
      if (!due || due.paid)
        throw new LedgerError(
          "This scheduled payment is no longer open",
          409,
        );
      linkedCommitment = c;
    }
    const txKind =
      entry.direction === "income"
        ? "receipt"
        : entry.direction === "refund"
          ? "refund"
          : linkedCommitment
            ? "commitment"
            : "expense";
    const transaction = await tx.transaction.create({
      data: {
        userId: owner,
        amount: entry.amount,
        postedOn: sqlDay(entry.postedOn),
        date: new Date(entry.postedOn + "T12:00:00Z"),
        description: entry.description,
        category:
          entry.direction === "income" ? "Bank income" : entry.category!,
        kind: txKind,
        sourceType: linkedCommitment ? linkedCommitment.kind : "bankAlert",
        sourceId: linkedCommitment ? linkedCommitment.id : id,
        walletId: entry.walletId ?? null,
        originalAmount: entry.originalAmount ?? null,
        originalCurrency: entry.originalCurrency ?? null,
        ...(linkedCommitment ? { dueDate: sqlDay(linkedCommitment.dueDate) } : {}),
      },
      select: { id: true, date: true },
    });
    if (entry.walletId) {
      await applyWalletBalance(tx, owner, txKind, entry.amount, entry.walletId);
    }
    if (linkedCommitment) {
      await refreshPaymentState(
        tx,
        owner,
        linkedCommitment.kind,
        linkedCommitment.id,
      );
    }
    if (
      (entry.direction === "expense" || entry.direction === "refund") &&
      entry.category
    ) {
      const merchantKey = normalizeMerchantKey(entry.description);
      if (merchantKey) {
        await tx.merchantRule.upsert({
          where: { userId_merchantKey: { userId: owner, merchantKey } },
          create: {
            userId: owner,
            merchantKey,
            category: entry.category,
            hitCount: 1,
          },
          update: {
            category: entry.category,
            hitCount: { increment: 1 },
          },
        });
      }
    }
    return view(
      await tx.bankAlert.update({
        where: { id },
        data: {
          status: "approved",
          decidedAt: new Date(),
          transactionId: transaction.id,
        },
      }),
    );
  });
}

export async function reopenDeniedBankAlert(
  owner: string,
  id: string,
  expected: LedgerContext,
): Promise<BankAlertView> {
  const alertId = alertIdSchema.parse(id);
  return ledgerWrite(owner, expected, async (tx) => {
    const row = await tx.bankAlert.findFirst({
      where: { id: alertId, userId: owner },
    });
    if (!row) throw new LedgerError("Bank alert not found", 404);
    if (row.status !== "denied")
      throw new LedgerError("Only denied alerts can be reopened", 409);
    const updated = await tx.bankAlert.update({
      where: { id: alertId },
      data: { status: "pending", decidedAt: null },
    });
    return view(updated);
  });
}

export async function bulkDecideBankAlerts(
  owner: string,
  ids: string[],
  action: BankBulkAction,
  options: BankBulkOptions,
  operationKey: string,
  expected: LedgerContext,
): Promise<BankBulkResult> {
  const uniqueIds = [...new Set(bulkAlertIdsSchema.parse(ids))];
  const parsedAction = bulkActionSchema.parse(action);
  const parsedOptions = bulkOptionsSchema.parse(options ?? {});
  operationKeySchema.parse(operationKey);
  return ledgerWrite(owner, expected, async (tx) =>
    once(
      tx,
      owner,
      operationKey,
      "bulkDecideBankAlerts",
      { ids: uniqueIds, action: parsedAction, options: parsedOptions },
      async () => {
        const rows = await tx.bankAlert.findMany({
          where: { userId: owner, id: { in: uniqueIds }, status: "pending" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        if (parsedAction === "deny") {
          const now = new Date();
          if (rows.length > 0) {
            await tx.bankAlert.updateMany({
              where: {
                userId: owner,
                id: { in: rows.map((r) => r.id) },
                status: "pending",
              },
              data: { status: "denied", decidedAt: now },
            });
          }
          const items = rows.map((row) =>
            view({ ...row, status: "denied", decidedAt: now }),
          );
          return { count: items.length, items };
        }
        if (!parsedOptions.category)
          throw new LedgerError("Choose an expense category");
        await requireCategory(tx, owner, parsedOptions.category);
        for (const row of rows) {
          if (
            row.amount === null ||
            row.postedOn === null ||
            row.direction === null
          ) {
            throw new LedgerError(
              "Complete missing details individually before bulk approving",
              409,
            );
          }
          if (row.currency !== null && row.currency !== expected.currency) {
            throw new LedgerError(
              "Foreign-currency alerts must be reviewed individually",
              409,
            );
          }
        }
        const now = new Date();
        const items: BankAlertView[] = [];
        for (const row of rows) {
          const postedOnStr = dateColumn(row.postedOn!);
          const description =
            row.description?.trim() || row.sender || "Bank transaction";
          const isIncome = row.direction === "income";
          const category = isIncome ? "Bank income" : parsedOptions.category;
          const kind = isIncome ? "receipt" : "expense";
          const transaction = await tx.transaction.create({
            data: {
              userId: owner,
              amount: row.amount!,
              postedOn: sqlDay(postedOnStr),
              date: new Date(postedOnStr + "T12:00:00Z"),
              description,
              category,
              kind,
              sourceType: "bankAlert",
              sourceId: row.id,
            },
            select: { id: true },
          });
          if (!isIncome && row.description) {
            const merchantKey = normalizeMerchantKey(row.description);
            if (merchantKey) {
              await tx.merchantRule.upsert({
                where: { userId_merchantKey: { userId: owner, merchantKey } },
                create: {
                  userId: owner,
                  merchantKey,
                  category,
                  hitCount: 1,
                },
                update: {
                  category,
                  hitCount: { increment: 1 },
                },
              });
            }
          }
          const updated = await tx.bankAlert.update({
            where: { id: row.id },
            data: {
              status: "approved",
              decidedAt: now,
              transactionId: transaction.id,
            },
          });
          items.push(view(updated));
        }
        return { count: items.length, items };
      },
    ),
  );
}
