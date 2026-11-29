import { z } from "zod";
import { cairoDate, validDay } from "./finance";

export const currencySchema = z.enum(["EGP", "USD", "EUR"]);
export const moneySchema = z
  .number()
  .finite()
  .min(0)
  .max(999999999999.99)
  .refine((v) => Number(v.toFixed(2)) === v, "Use at most two decimal places");
export const positiveMoney = moneySchema.refine(
  (v) => v > 0,
  "Enter a positive amount",
);
export const civilDate = z
  .union([
    z.string().refine(validDay, "Use a valid calendar date"),
    z.iso.datetime({ offset: true }),
  ])
  .transform((v) => cairoDate(v))
  .refine(
    (v) => v >= "1900-01-01" && v <= "2199-12-31",
    "Date must be between 1900 and 2199",
  );
export const monthSchema = z
  .string()
  .regex(/^(19\d\d|20\d\d|21\d\d)-(0[1-9]|1[0-2])$/);
export const nameSchema = z.string().trim().min(1).max(100);
export const categorySchema = z.object({
  name: z.string().trim().min(1).max(50),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});
export const transactionSchema = z.object({
  date: civilDate,
  amount: positiveMoney,
  description: z.string().trim().min(1).max(500),
  category: categorySchema.shape.name,
});
export const goalSchema = z.object({
  title: nameSchema,
  targetAmount: positiveMoney,
  currentAmount: moneySchema.optional(),
  targetDate: civilDate.nullable().optional(),
});
export const monthlySettingsSchema = z.object({
  month: monthSchema,
  income: moneySchema,
  budget: moneySchema.optional(),
  sadqaGoal: moneySchema.optional(),
});
export const cycleSchema = z.object({
  mode: z.enum(["monthly", "custom"]),
  month: monthSchema.optional(),
  startDate: civilDate.optional(),
  endDate: civilDate.nullable().optional(),
  income: moneySchema,
  budget: moneySchema,
  sadqaGoal: moneySchema,
});
export const commitmentKind = z.enum(["installment", "recurring", "gameya"]);
export const installmentSchema = z.object({
  name: nameSchema,
  totalAmount: positiveMoney,
  monthlyAmount: positiveMoney,
  totalMonths: z.number().int().min(1).max(600),
  dueDay: z.number().int().min(1).max(31).optional(),
  startDate: civilDate.optional(),
  provider: z.string().trim().max(100).optional(),
  category: categorySchema.shape.name.optional(),
  notes: z.string().trim().max(1000).optional(),
});
export const recurringSchema = z.object({
  name: nameSchema,
  amount: positiveMoney,
  billingCycle: z.enum(["weekly", "monthly", "yearly"]).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  startDate: civilDate.optional(),
  category: categorySchema.shape.name.optional(),
  notes: z.string().trim().max(1000).optional(),
});
export const gameyaSchema = z
  .object({
    name: nameSchema,
    monthlyShare: positiveMoney,
    totalMonths: z.number().int().min(1).max(600),
    payoutMonth: z.number().int().min(1).max(600),
    payoutAmount: positiveMoney,
    startDate: civilDate.optional(),
  })
  .refine(
    (g) => g.payoutMonth <= g.totalMonths,
    "Payout turn must fit within the term",
  );
export const operationKeySchema = z.string().trim().min(1).max(160);
export const ledgerQuerySchema = z.object({
  cycleId: z.string().max(120).optional(),
  month: monthSchema.optional(),
  from: civilDate.optional(),
  to: civilDate.optional(),
  category: z.string().max(100).optional(),
  search: z.string().trim().max(300).optional(),
  kind: z.enum(["expense", "commitment", "transfer", "receipt"]).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export const apiKeySchema = z.object({ key: z.string().min(10) });
export function validateSchema<T>(
  schema: z.ZodType<T>,
  data: unknown,
): { success: true; data: T } | { success: false; error: string } {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues.map((x) => x.message).join(", "),
      };
}
