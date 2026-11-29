import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { BankAlert, Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { normalizeBankSender } from "./bank-device-auth";
import { agendaForPeriod, dateColumn, sqlDay } from "./finance";
import {
  fetchAgendaPlans,
  ledgerWrite,
  LedgerError,
  requireCategory,
} from "./finance-db";
import {
  categorySchema,
  civilDate,
  operationKeySchema,
  positiveMoney,
} from "./validation";
import type { LedgerContext } from "./types";
import type {
  BankAlertView,
  BankAlertCandidate,
  BankDelivery,
  BankIntake,
  BankQueueQuery,
  BankReview,
} from "./bank-types";

const currency = z.string().regex(/^[A-Z]{3}$/);
const direction = z.enum(["expense", "income"]);
const label = z.string().trim().min(1).max(500);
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
    direction,
    amount: positiveMoney,
    currency,
    postedOn: civilDate,
    description: label,
    category: categorySchema.shape.name.optional(),
    confirmedSettlement: z.boolean().optional(),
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

function view(row: BankAlert): BankAlertView {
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
      const possibleDuplicate =
        matches.length > 0 &&
        Boolean(
          await tx.bankAlert.findFirst({ where: similar, select: { id: true } }),
        );
      if (possibleDuplicate) {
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
  const [rows, totalCount] = await prisma.$transaction(
    [
      prisma.bankAlert.findMany({
        where: pageWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
      }),
      prisma.bankAlert.count({ where }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const items = rows.slice(0, limit).map(view);
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
          "base64url",
        )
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
    if (entry.direction === "expense") {
      if (!entry.category) throw new LedgerError("Choose an expense category");
      await requireCategory(tx, owner, entry.category);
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
    const transaction = await tx.transaction.create({
      data: {
        userId: owner,
        amount: entry.amount,
        postedOn: sqlDay(entry.postedOn),
        date: new Date(entry.postedOn + "T12:00:00Z"),
        description: entry.description,
        category:
          entry.direction === "income" ? "Bank income" : entry.category!,
        kind:
          entry.direction === "income"
            ? "receipt"
            : linkedCommitment
              ? "commitment"
              : "expense",
        sourceType: linkedCommitment ? linkedCommitment.kind : "bankAlert",
        sourceId: linkedCommitment ? linkedCommitment.id : id,
        ...(linkedCommitment ? { dueDate: sqlDay(linkedCommitment.dueDate) } : {}),
      },
      select: { id: true, date: true },
    });
    if (linkedCommitment) {
      const { kind, id: commitmentId } = linkedCommitment;
      if (kind === "recurring") {
        await tx.recurringExpense.update({
          where: { id: commitmentId },
          data: { lastPaidDate: transaction.date },
        });
      } else if (kind === "installment") {
        const inst = await tx.installment.findFirst({
          where: { id: commitmentId, userId: owner },
        });
        if (inst) {
          const nextCount = inst.paidMonths + 1;
          await tx.installment.update({
            where: { id: commitmentId },
            data: {
              paidMonths: nextCount,
              status:
                nextCount >= inst.totalMonths
                  ? "completed"
                  : inst.status === "paused"
                    ? "paused"
                    : "active",
              lastPaidDate: transaction.date,
            },
          });
        }
      } else {
        await tx.gameya.update({
          where: { id: commitmentId },
          data: { paidMonths: { increment: 1 }, lastPaidDate: transaction.date },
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
