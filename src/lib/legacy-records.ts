import { z } from "zod";
import { validDay } from "./finance";

const id = z.string().min(1).max(190);
const text = z.string().trim().min(1).max(500);
const cash = z
  .number()
  .finite()
  .nonnegative()
  .max(999999999999.99)
  .refine((n) => Number(n.toFixed(2)) === n, "Unsupported precision");
const positive = cash.refine((n) => n > 0);
const day = z
  .string()
  .min(10)
  .max(40)
  .refine(
    (s) =>
      validDay(s.slice(0, 10)) &&
      (s.length === 10 ||
        (s[10] === "T" &&
          /(?:Z|[+-]\d{2}:?\d{2})$/.test(s) &&
          Number.isFinite(Date.parse(s)))),
  );
const months = z.number().int().min(1).max(1200);
const targets = z.object({
  income: cash,
  budget: cash,
  sadqaGoal: cash.default(0),
});
const base = z.object({ id: id.optional() });
const transaction = base.extend({
  date: day,
  amount: positive,
  description: text,
  category: text,
});
const goal = base.extend({
  title: text,
  targetAmount: positive,
  currentAmount: cash.default(0),
  targetDate: day.nullish(),
});
const month = targets.extend({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
const cycle = targets.extend({
  id: id.optional(),
  mode: z.enum(["monthly", "custom"]),
  month: month.shape.month.nullish(),
  startDate: day.nullish(),
  endDate: day.nullish(),
  isActive: z.boolean().default(false),
});
const installment = base.extend({
  name: text,
  totalAmount: positive,
  monthlyAmount: positive,
  totalMonths: months,
  paidMonths: z.number().int().nonnegative().default(0),
  dueDay: z.number().int().min(1).max(31).default(1),
  provider: z.string().nullish(),
  category: text.default("Instalments"),
  status: z.enum(["active", "completed", "paused"]).default("active"),
  notes: z.string().nullish(),
  startDate: day,
  lastPaidDate: day.nullish(),
});
const recurring = base.extend({
  name: text,
  amount: positive,
  billingCycle: z.enum(["weekly", "monthly", "yearly"]).default("monthly"),
  dueDay: z.number().int().min(1).max(31).default(1),
  category: text.default("Bills"),
  isActive: z.boolean().default(true),
  notes: z.string().nullish(),
  createdAt: day.optional(),
  lastPaidDate: day.nullish(),
});
const gameya = base.extend({
  name: text,
  monthlyShare: positive,
  totalMonths: months,
  paidMonths: z.number().int().nonnegative().default(0),
  payoutMonth: months,
  payoutAmount: positive,
  isReceived: z.boolean().default(false),
  startDate: day,
  lastPaidDate: day.nullish(),
});
const category = base.extend({
  name: text,
  color: z
    .string()
    .regex(/^#[a-f\d]{6}$/i)
    .optional(),
});
export const legacyRow = z.discriminatedUnion("type", [
  z.object({ type: z.literal("transaction"), data: transaction }),
  z.object({ type: z.literal("goal"), data: goal }),
  z.object({ type: z.literal("month"), data: month }),
  z.object({ type: z.literal("cycle"), data: cycle }),
  z.object({ type: z.literal("installment"), data: installment }),
  z.object({ type: z.literal("recurring"), data: recurring }),
  z.object({ type: z.literal("gameya"), data: gameya }),
  z.object({ type: z.literal("category"), data: category }),
]);
export type LegacyRow = z.infer<typeof legacyRow>;
export const legacyItem = z.object({
  firstDate: z.string().refine(validDay).optional(),
  sourceIndex: z.number().int().nonnegative().optional(),
  row: legacyRow,
  ordinal: z.number().int().nonnegative(),
  priorImport: z.boolean().optional(),
  resolution: z
    .union([z.literal("separate"), z.object({ targetId: id })])
    .optional(),
});
export type LegacyItem = z.infer<typeof legacyItem>;

export function readLegacySnapshot(
  raw: string,
  previous?: { complete: boolean; signatures: ReadonlySet<string> },
) {
  const source = z
    .object({
      transactions: z.array(transaction).default([]),
      goals: z.array(goal).default([]),
      monthlySettings: z.record(z.string(), targets).default({}),
      cycles: z.array(cycle).default([]),
      installments: z.array(installment).default([]),
      recurringExpenses: z.array(recurring).default([]),
      gameyas: z.array(gameya).default([]),
      categories: z.array(z.union([text, category])).default([]),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .optional(),
    })
    .parse(JSON.parse(raw));
  // Earlier clients materialized an empty monthly-settings row alongside an explicit cycle.
  const configuredMonths = new Set(
    source.cycles
      .filter(
        (c) => c.mode === "monthly" && (c.income || c.budget || c.sadqaGoal),
      )
      .map((c) => c.month),
  );
  const rows: LegacyRow[] = [
    ...source.categories.map((c) => ({
      type: "category" as const,
      data: typeof c === "string" ? { name: c } : c,
    })),
    ...source.transactions.map((data) => ({
      type: "transaction" as const,
      data,
    })),
    ...source.goals.map((data) => ({ type: "goal" as const, data })),
    ...source.cycles.map((data) => ({ type: "cycle" as const, data })),
    ...Object.entries(source.monthlySettings)
      .filter(([key]) => !configuredMonths.has(key))
      .map(([key, data]) => ({
        type: "month" as const,
        data: month.parse({ ...data, month: key }),
      })),
    ...source.installments.map((data) => ({
      type: "installment" as const,
      data,
    })),
    ...source.recurringExpenses.map((data) => ({
      type: "recurring" as const,
      data,
    })),
    ...source.gameyas.map((data) => ({ type: "gameya" as const, data })),
  ];
  const occurrences = new Map<string, number>();
  const positions = new Map<LegacyRow["type"], number>();
  const items: LegacyItem[] = rows.map((row) => {
    const position = positions.get(row.type) ?? 0;
    positions.set(row.type, position + 1);
    const identity =
      "id" in row.data && row.data.id
        ? row.type + "/" + row.data.id
        : JSON.stringify(row);
    const ordinal = occurrences.get(identity) ?? 0;
    if (ordinal && "id" in row.data && row.data.id)
      throw new Error("Duplicate legacy identifier");
    occurrences.set(identity, ordinal + 1);
    let signature: string | undefined;
    if (row.type === "transaction") {
      const t = row.data;
      signature = [t.date, t.amount, t.description, t.category].join("|");
    } else if (row.type === "goal") {
      signature = [row.data.title, row.data.targetAmount].join("|");
    }
    const priorImport = Boolean(
      signature &&
        previous &&
        (previous.complete || previous.signatures.has(signature)),
    );
    return {
      row,
      ordinal,
      priorImport,
      sourceIndex: "id" in row.data && row.data.id ? undefined : position,
    };
  });
  return {
    items,
    currency: source.currency,
    expenses: source.transactions.length,
    goals: source.goals.length,
    expenseMinor: source.transactions.reduce(
      (sum, t) => sum + Math.round(t.amount * 100),
      0,
    ),
    savedMinor: source.goals.reduce(
      (sum, g) => sum + Math.round(g.currentAmount * 100),
      0,
    ),
  };
}
