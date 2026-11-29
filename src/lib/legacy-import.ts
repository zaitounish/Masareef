"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/session";
import { ensureCategories, lockLedger } from "@/lib/finance-db";
import {
  cairoDate,
  cents,
  dayDifference,
  monthDay,
  periodBounds,
  sqlDay,
} from "@/lib/finance";
import { serializeCycle } from "@/lib/serializers";
import {
  CATEGORY_COLORS,
  DEFAULT_CATEGORIES,
  SYSTEM_CATEGORIES,
} from "@/lib/types";
import { legacyItem, type LegacyItem } from "@/lib/legacy-records";
import type { Prisma } from "@/generated/prisma/client";

type Candidate = { id: string; label: string };
type Reason = "priorImport" | "currency" | "conflict" | "firstDate";
class NeedsReview extends Error {
  constructor(
    readonly reason: Reason = "conflict",
    readonly candidates: Candidate[] = [],
  ) {
    super(reason);
  }
}
const requestSchema = z.object({
  owner: z.string().min(1),
  sourceNamespace: z.uuid().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  items: z.array(legacyItem).min(1).max(40),
});
type Db = Prisma.TransactionClient;

function dateOnly(value: string) {
  return sqlDay(value);
}
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function sourceIdentity(owner: string, item: LegacyItem, namespace?: string) {
  const { row, ordinal, sourceIndex } = item;
  if ("id" in row.data && row.data.id) return row.data.id;
  if (namespace && row.type !== "month") {
    if (sourceIndex === undefined) throw new NeedsReview();
    return "legacy_device_" + hash([owner, namespace, row.type, sourceIndex]);
  }
  // Clients and device claims from the first recovery release used this ID.
  return "legacy_" + hash([owner, row, ordinal]);
}
function sourceMarker({ row }: LegacyItem, identity: string) {
  return (
    "legacy:source:v1:" +
    hash([row.type, row.type === "month" ? row.data.month : identity])
  );
}
function sourceFingerprint({ row }: LegacyItem) {
  const contents = Object.entries(row.data)
    .filter(([key, value]) => key !== "id" && value != null)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => [
      key,
      typeof value === "string" &&
      [
        "date",
        "startDate",
        "endDate",
        "targetDate",
        "lastPaidDate",
        "createdAt",
      ].includes(key)
        ? new Date(value).toISOString()
        : value,
    ]);
  return hash(["legacy-source-v1", row.type, contents]);
}
function targetMarker(type: "goal" | "transaction", id: string) {
  return "legacy:target:v1:" + hash([type, id]);
}
async function marker(tx: Db, owner: string, key: string) {
  return tx.ledgerOperation.findUnique({
    where: { userId_key: { userId: owner, key } },
  });
}
function resultString(result: Prisma.JsonValue, key: string) {
  if (!result || typeof result !== "object" || Array.isArray(result))
    return null;
  const value = result[key];
  return typeof value === "string" ? value : null;
}
type EarlierSource = {
  id: string;
  key: string;
  targetId: string | null;
};
async function recordMarker(
  tx: Db,
  owner: string,
  key: string,
  fingerprint: string,
  result: Prisma.InputJsonObject,
) {
  await tx.ledgerOperation.create({
    data: { userId: owner, key, fingerprint, result },
  });
}
async function unclaimed(
  tx: Db,
  owner: string,
  type: "goal" | "transaction",
  rows: Candidate[],
) {
  if (!rows.length) return [];
  const reserved = await tx.ledgerOperation.findMany({
    where: {
      userId: owner,
      key: { in: rows.map((row) => targetMarker(type, row.id)) },
    },
    select: { key: true },
  });
  const taken = new Set(reserved.map((row) => row.key));
  return rows.filter((row) => !taken.has(targetMarker(type, row.id)));
}

async function restoreMoneyRow(
  tx: Db,
  owner: string,
  item: LegacyItem,
  identity: string,
  source: string,
  earlier?: EarlierSource,
) {
  const { row, priorImport, resolution } = item;
  if (row.type !== "transaction" && row.type !== "goal")
    throw new NeedsReview();
  const type = row.type;
  const existing =
    type === "transaction"
      ? await tx.transaction.findUnique({
          where: { id: identity },
          select: { userId: true },
        })
      : await tx.goal.findUnique({
          where: { id: identity },
          select: { userId: true },
        });
  if (existing && existing.userId !== owner) throw new NeedsReview();

  let earlierCandidate: Candidate | null = null;
  let legacyRecordExists = false;
  if (earlier?.targetId) {
    const reservation = await marker(
      tx,
      owner,
      targetMarker(type, earlier.targetId),
    );
    if (
      reservation &&
      resultString(reservation.result, "source") === earlier.key
    ) {
      earlierCandidate = {
        id: earlier.targetId,
        label: [
          row.type === "goal" ? row.data.title : row.data.description,
          row.type === "goal"
            ? row.data.targetAmount.toFixed(2)
            : row.data.amount.toFixed(2),
          earlier.targetId.slice(-8),
        ].join(" · "),
      };
      if (
        typeof resolution === "object" &&
        resolution.targetId === earlier.targetId
      ) {
        // An already bound source may have been edited or removed from the ledger.
        // Adopt its old claim without reapplying that snapshot to the live target.
        await tx.ledgerOperation.update({
          where: { userId_key: { userId: owner, key: reservation.key } },
          data: { result: { source } },
        });
        return { added: false, targetId: earlier.targetId };
      }
    }
  } else if (earlier) {
    const where = { id: earlier.id, userId: owner };
    legacyRecordExists = Boolean(
      type === "transaction"
        ? await tx.transaction.findFirst({ where, select: { id: true } })
        : await tx.goal.findFirst({ where, select: { id: true } }),
    );
  }

  let candidates: Candidate[] = [];
  if (
    existing ||
    priorImport ||
    resolution ||
    earlierCandidate ||
    legacyRecordExists
  ) {
    if (row.type === "transaction") {
      const d = row.data;
      const records = await tx.transaction.findMany({
        where: {
          userId: owner,
          kind: "expense",
          amount: d.amount,
          description: d.description,
          category: d.category,
          postedOn: sqlDay(d.date),
        },
        select: { id: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      candidates = records.map((record) => ({
        id: record.id,
        label: [
          cairoDate(d.date),
          d.amount.toFixed(2),
          d.description,
          record.createdAt.toISOString().slice(11, 19),
          record.id.slice(-8),
        ].join(" · "),
      }));
    } else {
      const d = row.data;
      const records = await tx.goal.findMany({
        where: { userId: owner, title: d.title, targetAmount: d.targetAmount },
        select: { id: true, currentAmount: true, targetDate: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      candidates = records.map((record) => ({
        id: record.id,
        label: [
          d.title,
          Number(record.currentAmount).toFixed(2) +
            " / " +
            d.targetAmount.toFixed(2),
          ...(record.targetDate ? [cairoDate(record.targetDate)] : []),
          record.id.slice(-8),
        ].join(" · "),
      }));
    }
    candidates = await unclaimed(tx, owner, type, candidates);
    if (earlierCandidate) candidates.push(earlierCandidate);
  }

  let linked = typeof resolution === "object" ? resolution.targetId : null;
  const exact = candidates.find((record) => record.id === identity);
  if (linked && !candidates.some((record) => record.id === linked))
    throw new NeedsReview();
  if (
    !resolution &&
    (legacyRecordExists ||
      ((priorImport || earlierCandidate) && candidates.length))
  )
    throw new NeedsReview("priorImport", candidates);
  if (!resolution && existing) {
    if (!exact) throw new NeedsReview();
    linked = exact.id;
  }
  let targetId: string;
  if (linked) {
    targetId = linked;
    if (row.type === "goal") {
      const d = row.data;
      const target = await tx.goal.findFirstOrThrow({
        where: { id: linked, userId: owner },
      });
      if (
        (target.targetDate ? cairoDate(target.targetDate) : null) !==
        (d.targetDate ? cairoDate(d.targetDate) : null)
      )
        throw new NeedsReview();
      if (Number(target.currentAmount) !== d.currentAmount) {
        if (
          Number(target.currentAmount) !== 0 ||
          d.currentAmount <= 0 ||
          target.archived
        )
          throw new NeedsReview();
        if (!resolution) throw new NeedsReview("priorImport", candidates);
        const hasTransfer = await tx.transaction.findFirst({
          where: {
            userId: owner,
            kind: "transfer",
            sourceType: "goal",
            sourceId: linked,
          },
          select: { id: true },
        });
        const hasDepositHistory = await tx.ledgerOperation.findFirst({
          where: {
            userId: owner,
            AND: [
              { result: { path: ["transaction", "sourceId"], equals: linked } },
              { result: { path: ["transaction", "kind"], equals: "transfer" } },
            ],
          },
          select: { key: true },
        });
        if (hasTransfer || hasDepositHistory) throw new NeedsReview();
        await tx.goal.update({
          where: { id: linked },
          data: { currentAmount: d.currentAmount },
        });
      }
    }
  } else {
    // An explicit separate row receives a fresh ID if the source's old ID already exists.
    const base = { userId: owner, ...(existing ? {} : { id: identity }) };
    if (row.type === "transaction") {
      const d = row.data;
      targetId = (
        await tx.transaction.create({
          data: {
            ...base,
            amount: d.amount,
            date: new Date(d.date),
            postedOn: sqlDay(d.date),
            description: d.description,
            category: d.category,
          },
          select: { id: true },
        })
      ).id;
    } else {
      const d = row.data;
      targetId = (
        await tx.goal.create({
          data: {
            ...base,
            title: d.title,
            targetAmount: d.targetAmount,
            currentAmount: d.currentAmount,
            targetDate: d.targetDate ? sqlDay(d.targetDate) : null,
          },
          select: { id: true },
        })
      ).id;
    }
  }
  await recordMarker(
    tx,
    owner,
    targetMarker(type, targetId),
    "legacy-target-v1",
    { source },
  );
  if (earlier && !earlier.targetId && linked === earlier.id) {
    await recordMarker(tx, owner, earlier.key, sourceFingerprint(item), {
      type,
      targetId,
    });
  }
  return { added: !linked, targetId };
}

type RestoredPeriod = {
  mode: "monthly" | "custom";
  month: string | null;
  startDate?: string;
  endDate?: string;
  income: number;
  budget: number;
  sadqaGoal: number;
};
async function ensurePeriod(
  tx: Db,
  owner: string,
  period: RestoredPeriod,
  sourceId?: string,
) {
  if (period.mode === "monthly" ? !period.month : !period.startDate)
    throw new NeedsReview();
  const bounds = periodBounds(period);
  if (
    bounds.end &&
    (bounds.end < bounds.start ||
      dayDifference(bounds.start, bounds.end) > 3660)
  )
    throw new NeedsReview();
  const sameId = sourceId
    ? await tx.budgetCycle.findUnique({ where: { id: sourceId } })
    : null;
  if (sameId && sameId.userId !== owner) throw new NeedsReview();
  const sameMonth = period.month
    ? await tx.budgetCycle.findUnique({
        where: { userId_month: { userId: owner, month: period.month } },
      })
    : null;
  if (sameId && sameMonth && sameId.id !== sameMonth.id)
    throw new NeedsReview();
  const previous = sameId ?? sameMonth;
  const values = {
    mode: period.mode,
    month: period.month,
    income: period.income,
    budget: period.budget,
    sadqaGoal: period.sadqaGoal,
  };
  if (previous) {
    checkExisting(previous, owner, values);
    if (
      (previous.startDate ? cairoDate(previous.startDate) : undefined) !==
        period.startDate ||
      (previous.endDate ? cairoDate(previous.endDate) : undefined) !==
        period.endDate
    )
      throw new NeedsReview();
    return false;
  }
  const cycles = await tx.budgetCycle.findMany({ where: { userId: owner } });
  for (const cycle of cycles) {
    const other = periodBounds(serializeCycle(cycle));
    const overlaps =
      (!other.end || other.end >= bounds.start) &&
      (!bounds.end || bounds.end >= other.start);
    if (
      overlaps &&
      ((cycle.mode === "custom" && period.mode === "custom") ||
        (Number(cycle.income) > 0 && period.income > 0))
    )
      throw new NeedsReview();
  }
  await tx.budgetCycle.create({
    data: {
      ...values,
      id: sourceId,
      userId: owner,
      isActive: false,
      startDate: period.startDate ? sqlDay(period.startDate) : null,
      endDate: period.endDate ? sqlDay(period.endDate) : null,
    },
  });
  return true;
}
function checkExisting(
  existing: Record<string, unknown>,
  owner: string,
  expected: Record<string, unknown>,
) {
  if (existing.userId !== owner) throw new NeedsReview();
  for (const [key, wanted] of Object.entries(expected)) {
    if (wanted === undefined) continue;
    const old = existing[key];
    if (wanted instanceof Date) {
      if (!(old instanceof Date) || old.getTime() !== wanted.getTime())
        throw new NeedsReview();
    } else if (typeof wanted === "number") {
      if (old == null || Number(old) !== wanted) throw new NeedsReview();
    } else if (old !== wanted) throw new NeedsReview();
  }
}
function checkScheduleDate(
  current: Date | null,
  recorded: string | null | undefined,
) {
  if (
    (current ? cairoDate(current) : null) !==
    (recorded ? cairoDate(recorded) : null)
  )
    throw new NeedsReview();
}
async function restoreOther(
  tx: Db,
  owner: string,
  { row, firstDate }: LegacyItem,
  identity: string,
): Promise<boolean> {
  const key = { id: identity };
  const base = { id: identity, userId: owner };
  switch (row.type) {
    case "category": {
      const d = row.data;
      const old = await tx.category.findFirst({
        where: {
          userId: owner,
          name: { equals: d.name, mode: "insensitive" },
        },
      });
      if (old) {
        checkExisting(old, owner, { name: old.name, color: d.color });
        return false;
      }
      const byId = await tx.category.findUnique({ where: key });
      if (byId) throw new NeedsReview();
      await tx.category.create({
        data: {
          ...base,
          name: d.name,
          color: d.color ?? CATEGORY_COLORS[d.name] ?? "#586976",
          isDefault:
            DEFAULT_CATEGORIES.some((name) => name === d.name) ||
            SYSTEM_CATEGORIES.some((name) => name === d.name),
        },
      });
      break;
    }
    case "month": {
      const d = row.data;
      const values = {
        income: d.income,
        budget: d.budget,
        sadqaGoal: d.sadqaGoal,
      };
      const old = await tx.monthlySettings.findUnique({
        where: { userId_month: { userId: owner, month: d.month } },
      });
      if (old) checkExisting(old, owner, values);
      const created = await ensurePeriod(tx, owner, {
        ...values,
        mode: "monthly",
        month: d.month,
      });
      if (!old)
        await tx.monthlySettings.create({
          data: { ...base, month: d.month, ...values },
        });
      return created || !old;
    }
    case "cycle": {
      const d = row.data;
      if (
        (d.mode === "custom" && d.month) ||
        (d.mode === "monthly" && (d.startDate || d.endDate))
      )
        throw new NeedsReview();
      const created = await ensurePeriod(
        tx,
        owner,
        {
          mode: d.mode,
          month: d.month ?? null,
          startDate: d.startDate ? cairoDate(d.startDate) : undefined,
          endDate: d.endDate ? cairoDate(d.endDate) : undefined,
          income: d.income,
          budget: d.budget,
          sadqaGoal: d.sadqaGoal,
        },
        identity,
      );
      if (d.mode === "monthly" && d.month) {
        const legacy = await tx.monthlySettings.findUnique({
          where: { userId_month: { userId: owner, month: d.month } },
        });
        const values = {
          income: d.income,
          budget: d.budget,
          sadqaGoal: d.sadqaGoal,
        };
        if (legacy) checkExisting(legacy, owner, values);
        else
          await tx.monthlySettings.create({
            data: { ...values, userId: owner, month: d.month },
          });
        return created || !legacy;
      }
      return created;
    }
    case "installment": {
      const d = row.data;
      if (
        d.paidMonths > d.totalMonths ||
        (d.status === "completed" && d.paidMonths !== d.totalMonths) ||
        cents(d.monthlyAmount) > cents(d.totalAmount) ||
        (d.totalMonths - 1) * cents(d.monthlyAmount) >= cents(d.totalAmount)
      )
        throw new NeedsReview();
      const values = {
        name: d.name,
        totalAmount: d.totalAmount,
        monthlyAmount: d.monthlyAmount,
        totalMonths: d.totalMonths,
        paidMonths: d.paidMonths,
        dueDay: d.dueDay,
        category: d.category,
        status: d.status,
      };
      const old = await tx.installment.findUnique({ where: key });
      if (old) {
        checkExisting(old, owner, {
          ...values,
          provider: d.provider,
          notes: d.notes,
        });
        checkScheduleDate(old.startDate, d.startDate);
        checkScheduleDate(old.lastPaidDate, d.lastPaidDate);
        return false;
      }
      await tx.installment.create({
        data: {
          ...base,
          ...values,
          openingPaidMonths: d.paidMonths,
          startDate: new Date(d.startDate),
          lastPaidDate: d.lastPaidDate ? new Date(d.lastPaidDate) : null,
          notes: d.notes,
          provider: d.provider,
        },
      });
      break;
    }
    case "recurring": {
      const d = row.data;
      const values = {
        name: d.name,
        amount: d.amount,
        billingCycle: d.billingCycle,
        dueDay: d.dueDay,
        category: d.category,
        isActive: d.isActive,
      };
      const old = await tx.recurringExpense.findUnique({ where: key });
      if (
        !d.createdAt &&
        !d.lastPaidDate &&
        firstDate &&
        d.billingCycle !== "weekly" &&
        monthDay(firstDate.slice(0, 7), d.dueDay) !== firstDate
      )
        throw new NeedsReview("firstDate");
      if (old) {
        checkExisting(old, owner, { ...values, notes: d.notes });
        checkScheduleDate(old.lastPaidDate, d.lastPaidDate);
        checkScheduleDate(old.legacyPaidThrough, d.lastPaidDate);
        const knownStart =
          d.createdAt ?? (!d.lastPaidDate ? firstDate : undefined);
        if (old.startDate && knownStart)
          checkScheduleDate(old.startDate, knownStart);
        if (!old.startDate) {
          const anchor = d.createdAt ?? d.lastPaidDate ?? firstDate;
          if (!anchor) throw new NeedsReview("firstDate");
          await tx.recurringExpense.update({
            where: key,
            data: { startDate: dateOnly(anchor) },
          });
          return true;
        }
        return false;
      }
      const anchor = d.createdAt ?? d.lastPaidDate ?? firstDate;
      if (!anchor) throw new NeedsReview("firstDate");
      await tx.recurringExpense.create({
        data: {
          ...base,
          ...values,
          notes: d.notes,
          startDate: dateOnly(anchor),
          lastPaidDate: d.lastPaidDate ? new Date(d.lastPaidDate) : null,
          legacyPaidThrough: d.lastPaidDate ? dateOnly(d.lastPaidDate) : null,
        },
      });
      break;
    }
    case "gameya": {
      const d = row.data;
      if (d.paidMonths > d.totalMonths || d.payoutMonth > d.totalMonths)
        throw new NeedsReview();
      const values = {
        name: d.name,
        monthlyShare: d.monthlyShare,
        totalMonths: d.totalMonths,
        paidMonths: d.paidMonths,
        payoutMonth: d.payoutMonth,
        payoutAmount: d.payoutAmount,
        isReceived: d.isReceived,
      };
      const old = await tx.gameya.findUnique({ where: key });
      if (old) {
        checkExisting(old, owner, values);
        checkScheduleDate(old.startDate, d.startDate);
        checkScheduleDate(old.lastPaidDate, d.lastPaidDate);
        return false;
      }
      await tx.gameya.create({
        data: {
          ...base,
          ...values,
          openingPaidMonths: d.paidMonths,
          startDate: new Date(d.startDate),
          lastPaidDate: d.lastPaidDate ? new Date(d.lastPaidDate) : null,
        },
      });
      break;
    }
  }
  return true;
}

async function earlierPlanExists(
  tx: Db,
  owner: string,
  type: LegacyItem["row"]["type"],
  id: string,
) {
  const query = { where: { userId: owner, id }, select: { id: true } };
  switch (type) {
    case "category":
      return Boolean(await tx.category.findFirst(query));
    case "cycle":
      return Boolean(await tx.budgetCycle.findFirst(query));
    case "installment":
      return Boolean(await tx.installment.findFirst(query));
    case "recurring":
      return Boolean(await tx.recurringExpense.findFirst(query));
    case "gameya":
      return Boolean(await tx.gameya.findFirst(query));
    default:
      return false;
  }
}
async function restorePlan(
  tx: Db,
  owner: string,
  item: LegacyItem,
  identity: string,
  source: string,
  earlier?: EarlierSource,
) {
  if (earlier) {
    const adoption = "legacy:adopt:v1:" + hash(earlier.key);
    if (
      !(await marker(tx, owner, adoption)) &&
      (earlier.targetId ||
        (await earlierPlanExists(tx, owner, item.row.type, earlier.id)))
    ) {
      const targetId = earlier.targetId ?? earlier.id;
      // A previous receipt proves that an edited or subsequently deleted plan was restored.
      const added = earlier.targetId
        ? false
        : await restoreOther(tx, owner, item, targetId);
      if (!earlier.targetId) {
        await recordMarker(tx, owner, earlier.key, sourceFingerprint(item), {
          type: item.row.type,
          targetId,
        });
      }
      await recordMarker(tx, owner, adoption, "legacy-adoption-v1", { source });
      return { added, targetId };
    }
  }
  return {
    added: await restoreOther(tx, owner, item, identity),
    targetId: identity,
  };
}
async function restore(
  tx: Db,
  owner: string,
  item: LegacyItem,
  namespace?: string,
) {
  const identity = sourceIdentity(owner, item, namespace);
  const source = sourceMarker(item, identity);
  const fingerprint = sourceFingerprint(item);
  const prior = await marker(tx, owner, source);
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw new NeedsReview();
    return false;
  }
  const oldId = sourceIdentity(owner, item);
  let earlier: EarlierSource | undefined;
  if (identity !== oldId) {
    const key = sourceMarker(item, oldId);
    const receipt = await marker(tx, owner, key);
    const targetId = receipt && resultString(receipt.result, "targetId");
    if (receipt && (receipt.fingerprint !== fingerprint || !targetId))
      throw new NeedsReview();
    earlier = { id: oldId, key, targetId };
  }
  const result =
    item.row.type === "goal" || item.row.type === "transaction"
      ? await restoreMoneyRow(tx, owner, item, identity, source, earlier)
      : await restorePlan(tx, owner, item, identity, source, earlier);
  await recordMarker(tx, owner, source, fingerprint, {
    type: item.row.type,
    targetId: result.targetId,
  });
  return result.added;
}

export async function importLegacyBatch(
  request: z.input<typeof requestSchema>,
) {
  const owner = await requireUserId();
  const input = requestSchema.parse(request);
  if (input.owner !== owner) throw new Error("Account changed");
  let reviewing = 0;
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await lockLedger(tx, owner);
        const account = await tx.user.findUniqueOrThrow({
          where: { id: owner },
          select: { currency: true },
        });
        if (
          input.currency
            ? input.currency !== account.currency
            : input.items.some((item) => item.row.type !== "category")
        )
          throw new NeedsReview("currency");
        await ensureCategories(tx, owner);
        let added = 0,
          expenses = 0,
          saved = 0;
        for (const [index, item] of input.items.entries()) {
          reviewing = index;
          if (await restore(tx, owner, item, input.sourceNamespace)) added++;
          if (item.row.type === "transaction")
            expenses += Math.round(item.row.data.amount * 100);
          if (item.row.type === "goal")
            saved += Math.round(item.row.data.currentAmount * 100);
        }
        return {
          count: input.items.length,
          added,
          expenseMinor: expenses,
          savedMinor: saved,
        };
      },
      { timeout: 25000 },
    );
    return { ok: true as const, ...result };
  } catch (e) {
    if (e instanceof NeedsReview)
      return {
        ok: false as const,
        index: reviewing,
        reason: e.reason,
        candidates: e.candidates,
      };
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      e.code === "P2002"
    )
      return {
        ok: false as const,
        index: reviewing,
        reason: "conflict" as const,
        candidates: [] as Candidate[],
      };
    throw e;
  }
}
