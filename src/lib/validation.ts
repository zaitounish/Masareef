import { z } from "zod";

export const transactionSchema = z.object({
  date: z.string().datetime({ offset: true }),
  amount: z.number().positive(),
  description: z.string().min(1).max(500),
  category: z.string().min(1),
});

export const categorySchema = z.object({
  name: z.string().min(1).max(50),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
});

export const goalSchema = z.object({
  title: z.string().min(1).max(100),
  targetAmount: z.number().positive(),
  targetDate: z.string().datetime({ offset: true }).optional(),
});

export const monthlySettingsSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  income: z.number().nonnegative(),
  budget: z.number().nonnegative().optional(),
  sadqaGoal: z.number().nonnegative().optional(),
});

export const apiKeySchema = z.object({
  key: z.string().min(10),
});

export function validateSchema<T>(schema: z.ZodSchema<T>, data: unknown): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const error = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
  return { success: false, error };
}