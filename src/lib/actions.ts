"use server";

import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { serializeTransaction, serializeSettings, serializeGoal } from "./serializers";
import {
  validateSchema,
  transactionSchema,
  categorySchema,
  goalSchema,
  monthlySettingsSchema,
  apiKeySchema,
} from "./validation";
import { z } from "zod";

const ALLOWED_CURRENCIES = ["EGP", "USD", "EUR", "SAR", "AED", "ALL", "GBP"];
const MONTH_RE = /^\d{4}-\d{2}$/;

async function getUserId(): Promise<string> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) throw new Error("Unauthorized");
  return userId;
}

// ============================
// Transactions
// ============================

export async function getTransactions(month?: string) {
  const userId = await getUserId();
  const where: { userId: string; date?: { gte: Date; lt: Date } } = { userId };

  if (month) {
    if (!MONTH_RE.test(month)) throw new Error("Invalid month format, expected YYYY-MM");
    const year = Number(month.slice(0, 4));
    const monthNum = Number(month.slice(5, 7)) - 1;
    const start = new Date(year, monthNum, 1);
    const end = new Date(year, monthNum + 1, 1);
    where.date = { gte: start, lt: end };
  }

  const transactions = await prisma.transaction.findMany({
    where,
    orderBy: { date: "desc" },
  });

  return transactions.map(serializeTransaction);
}

export async function createTransaction(data: {
  date: string;
  amount: number;
  description: string;
  category: string;
}) {
  const userId = await getUserId();
  const validation = validateSchema(transactionSchema, data);
  if (!validation.success) throw new Error(validation.error);

  const transaction = await prisma.transaction.create({
    data: {
      userId,
      date: new Date(validation.data.date),
      amount: validation.data.amount,
      description: validation.data.description,
      category: validation.data.category,
    },
  });

  return serializeTransaction(transaction);
}

export async function deleteTransaction(id: string) {
  const userId = await getUserId();

  const existing = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!existing) {
    throw new Error("Not found or unauthorized");
  }

  await prisma.transaction.delete({ where: { id } });
  return { success: true };
}

export async function updateTransaction(
  id: string,
  data: { date?: string; amount?: number; description?: string; category?: string }
) {
  const userId = await getUserId();
  const validation = validateSchema(transactionSchema.partial(), data);
  if (!validation.success) throw new Error(validation.error);

  const existing = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!existing) {
    throw new Error("Not found or unauthorized");
  }

  const updated = await prisma.transaction.update({
    where: { id },
    data: {
      ...(validation.data.date !== undefined && { date: new Date(validation.data.date) }),
      ...(validation.data.amount !== undefined && { amount: validation.data.amount }),
      ...(validation.data.description !== undefined && { description: validation.data.description }),
      ...(validation.data.category !== undefined && { category: validation.data.category }),
    },
  });

  return serializeTransaction(updated);
}

// ============================
// Monthly Settings
// ============================

export async function getMonthlySettings(month?: string) {
  const userId = await getUserId();

  if (month) {
    const settings = await prisma.monthlySettings.findUnique({
      where: { userId_month: { userId, month } },
    });
    return settings ? serializeSettings(settings) : null;
  }

  const all = await prisma.monthlySettings.findMany({
    where: { userId },
    orderBy: { month: "desc" },
  });
  return all.map(serializeSettings);
}

export async function upsertMonthlySettings(data: {
  month: string;
  income: number;
  budget?: number;
  sadqaGoal?: number;
}) {
  const userId = await getUserId();
  const validation = validateSchema(monthlySettingsSchema, data);
  if (!validation.success) throw new Error(validation.error);

  const settings = await prisma.monthlySettings.upsert({
    where: { userId_month: { userId, month: validation.data.month } },
    update: {
      income: validation.data.income,
      budget: validation.data.budget ?? validation.data.income,
      sadqaGoal: validation.data.sadqaGoal ?? 0,
    },
    create: {
      userId,
      month: validation.data.month,
      income: validation.data.income,
      budget: validation.data.budget ?? validation.data.income,
      sadqaGoal: validation.data.sadqaGoal ?? 0,
    },
  });

  return serializeSettings(settings);
}

// ============================
// Goals
// ============================

export async function getGoals() {
  const userId = await getUserId();

  const goals = await prisma.goal.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  return goals.map(serializeGoal);
}

export async function createGoal(data: {
  title: string;
  targetAmount: number;
  targetDate?: string;
}) {
  const userId = await getUserId();
  const validation = validateSchema(goalSchema, data);
  if (!validation.success) throw new Error(validation.error);

  const goal = await prisma.goal.create({
    data: {
      userId,
      title: validation.data.title,
      targetAmount: validation.data.targetAmount,
      currentAmount: 0,
      ...(validation.data.targetDate && { targetDate: new Date(validation.data.targetDate) }),
    },
  });

  return serializeGoal(goal);
}

export async function updateGoal(
  id: string,
  patch: { title?: string; targetAmount?: number; currentAmount?: number; targetDate?: string }
) {
  const userId = await getUserId();
  const patchSchema = goalSchema.partial().extend({
    currentAmount: z.number().nonnegative().optional(),
  });
  const validation = validateSchema(patchSchema, patch);
  if (!validation.success) throw new Error(validation.error);

  const existing = await prisma.goal.findFirst({ where: { id, userId } });
  if (!existing) {
    throw new Error("Not found or unauthorized");
  }

  const goal = await prisma.goal.update({
    where: { id },
    data: {
      ...(validation.data.title !== undefined && { title: validation.data.title }),
      ...(validation.data.targetAmount !== undefined && { targetAmount: validation.data.targetAmount }),
      ...(validation.data.currentAmount !== undefined && { currentAmount: validation.data.currentAmount }),
      ...(validation.data.targetDate !== undefined && {
        targetDate: validation.data.targetDate ? new Date(validation.data.targetDate) : null,
      }),
    },
  });

  return serializeGoal(goal);
}

export async function deleteGoal(id: string) {
  const userId = await getUserId();

  const existing = await prisma.goal.findFirst({ where: { id, userId } });
  if (!existing) {
    throw new Error("Not found or unauthorized");
  }

  await prisma.goal.delete({ where: { id } });
  return { success: true };
}

// ============================
// Groq Key
// ============================

export async function getGroqKey(): Promise<string> {
  const userId = await getUserId();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { groqKey: true },
  });
  return user?.groqKey ?? "";
}

export async function updateGroqKey(key: string) {
  const userId = await getUserId();
  const validation = validateSchema(apiKeySchema, { key });
  if (!validation.success) throw new Error(validation.error);
  await prisma.user.update({
    where: { id: userId },
    data: { groqKey: validation.data.key },
  });
  return { success: true };
}

// ============================
// Gemini Key (Free Tier Backup)
// ============================

export async function getGeminiKey(): Promise<string> {
  const userId = await getUserId();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { geminiKey: true },
  });
  return user?.geminiKey ?? "";
}

export async function updateGeminiKey(key: string) {
  const userId = await getUserId();
  const validation = validateSchema(apiKeySchema, { key });
  if (!validation.success) throw new Error(validation.error);
  await prisma.user.update({
    where: { id: userId },
    data: { geminiKey: validation.data.key },
  });
  return { success: true };
}

// ============================
// Categories
// ============================
// Currency
// ============================

export async function getCurrency(): Promise<string> {
  const userId = await getUserId();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { currency: true },
  });
  return user?.currency ?? "EGP";
}

export async function updateCurrency(currency: string) {
  const userId = await getUserId();
  if (!ALLOWED_CURRENCIES.includes(currency)) throw new Error("Unsupported currency");
  await prisma.user.update({
    where: { id: userId },
    data: { currency },
  });
  return { success: true };
}

export async function updateUserDisplayName(name: string) {
  const userId = await getUserId();
  const clean = name.trim().slice(0, 100);
  if (!clean) throw new Error("Name must not be empty");
  await prisma.user.update({
    where: { id: userId },
    data: { name: clean },
  });
  return { success: true };
}

export async function updateUserImage(image: string) {
  const userId = await getUserId();
  // 2MB data-URL guard (server-side, client check is bypassable)
  if (typeof image !== "string" || image.length > 2_800_000) {
    throw new Error("Image too large (max ~2MB)");
  }
  if (image && !/^data:image\/(png|jpeg|webp);base64,/.test(image)) {
    throw new Error("Unsupported image format");
  }
  await prisma.user.update({
    where: { id: userId },
    data: { image },
  });
  return { success: true };
}

// ============================
// Categories
// ============================

export async function getCategories() {
  const userId = await getUserId();
  const categories = await prisma.category.findMany({
    where: { userId },
    orderBy: { order: "asc" },
  });
  return categories;
}

export async function createCategory(data: { name: string; color?: string }) {
  const userId = await getUserId();
  const validation = validateSchema(categorySchema, data);
  if (!validation.success) throw new Error(validation.error);
  try {
    const category = await prisma.category.create({
      data: {
        userId,
        name: validation.data.name,
        color: validation.data.color || "#908fa0",
        isDefault: false,
        order: 0,
      },
    });
    return category;
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "P2002") {
      throw new Error("Category already exists");
    }
    throw err;
  }
}

export async function updateCategory(
  id: string,
  data: { name?: string; color?: string; isDefault?: boolean }
) {
  const userId = await getUserId();
  const patchSchema = categorySchema.partial().extend({
    isDefault: z.boolean().optional(),
  });
  const validation = validateSchema(patchSchema, data);
  if (!validation.success) throw new Error(validation.error);

  // Prevent removing the last default category
  const category = await prisma.category.findFirst({ where: { id, userId } });
  if (!category) throw new Error("Category not found");

  if (validation.data.isDefault === false && category.isDefault) {
    const defaultCount = await prisma.category.count({
      where: { userId, isDefault: true },
    });
    if (defaultCount <= 1) {
      throw new Error("Cannot remove default status from the only default category");
    }
  }

  // Block rename while in use (prevents orphan Transaction.category strings)
  if (validation.data.name && validation.data.name !== category.name) {
    const inUse = await prisma.transaction.count({ where: { userId, category: category.name } });
    if (inUse > 0) {
      throw new Error(`Category is in use by ${inUse} transaction(s)`);
    }
  }

  try {
    return await prisma.category.update({
      where: { id },
      data: {
        name: validation.data.name ?? category.name,
        color: validation.data.color ?? category.color,
        isDefault: validation.data.isDefault ?? category.isDefault,
      },
    });
  } catch (err: unknown) {
    if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "P2002") {
      throw new Error("Category name already exists");
    }
    throw err;
  }
}

export async function deleteCategory(id: string) {
  const userId = await getUserId();

  const category = await prisma.category.findFirst({ where: { id, userId } });
  if (!category) throw new Error("Category not found");

  // Prevent deleting the last default category
  if (category.isDefault) {
    const defaultCount = await prisma.category.count({
      where: { userId, isDefault: true },
    });
    if (defaultCount <= 1) {
      throw new Error("Cannot delete the only default category");
    }
  }

  // Block delete while in use (prevents orphan Transaction.category strings)
  const inUse = await prisma.transaction.count({ where: { userId, category: category.name } });
  if (inUse > 0) {
    throw new Error(`Category is in use by ${inUse} transaction(s)`);
  }

  await prisma.category.delete({ where: { id } });
  return { success: true };
}

// ============================
// Budget Cycles
// ============================

export async function getBudgetCycles() {
  const userId = await getUserId();

  const cycles = await prisma.budgetCycle.findMany({
    where: { userId },
    orderBy: [
      { isActive: "desc" },
      { mode: "asc" },
      { month: "desc" },
      { startDate: "desc" },
    ],
  });
  return cycles.map((c) => ({
    id: c.id,
    mode: c.mode as "monthly" | "custom",
    month: c.month,
    startDate: c.startDate?.toISOString(),
    endDate: c.endDate?.toISOString(),
    isActive: c.isActive,
    income: c.income,
    budget: c.budget,
    sadqaGoal: c.sadqaGoal,
  }));
}

export async function createBudgetCycle(data: {
  mode: "monthly" | "custom";
  month?: string;
  startDate?: string;
  endDate?: string;
  income: number;
  budget: number;
  sadqaGoal: number;
}) {
  const userId = await getUserId();

  if (data.mode !== "monthly" && data.mode !== "custom") throw new Error("Invalid mode");
  for (const [k, v] of [["income", data.income], ["budget", data.budget], ["sadqaGoal", data.sadqaGoal]] as const) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new Error(`Invalid ${k}`);
  }
  if (data.mode === "monthly") {
    if (!data.month || !MONTH_RE.test(data.month)) throw new Error("Invalid month, expected YYYY-MM");
  } else {
    if (!data.startDate || Number.isNaN(new Date(data.startDate).getTime())) throw new Error("Invalid startDate");
    if (data.endDate && Number.isNaN(new Date(data.endDate).getTime())) throw new Error("Invalid endDate");
    if (data.endDate && new Date(data.endDate) < new Date(data.startDate)) throw new Error("endDate must be >= startDate");
  }

  const start = data.startDate ? new Date(data.startDate) : null;

  const cycle = await prisma.$transaction(async (tx) => {
    // If creating a custom cycle, close any active custom cycle atomically
    if (data.mode === "custom") {
      const activeCustom = await tx.budgetCycle.findFirst({
        where: { userId, mode: "custom", isActive: true },
      });
      if (activeCustom) {
        await tx.budgetCycle.update({
          where: { id: activeCustom.id },
          data: { isActive: false, endDate: start ?? new Date() },
        });
      }
    }
    return tx.budgetCycle.create({
      data: {
        userId,
        mode: data.mode,
        month: data.mode === "monthly" ? data.month : null,
        startDate: data.startDate ? new Date(data.startDate) : null,
        endDate: data.endDate ? new Date(data.endDate) : null,
        isActive: data.mode === "custom",
        income: data.income,
        budget: data.budget,
        sadqaGoal: data.sadqaGoal,
      },
    });
  });
  return {
    id: cycle.id,
    mode: cycle.mode as "monthly" | "custom",
    month: cycle.month,
    startDate: cycle.startDate?.toISOString(),
    endDate: cycle.endDate?.toISOString(),
    isActive: cycle.isActive,
    income: cycle.income,
    budget: cycle.budget,
    sadqaGoal: cycle.sadqaGoal,
  };
}

export async function updateBudgetCycle(
  id: string,
  patch: { income?: number; budget?: number; sadqaGoal?: number; endDate?: string; isActive?: boolean }
) {
  const userId = await getUserId();

  const existing = await prisma.budgetCycle.findFirst({ where: { id, userId } });
  if (!existing) {
    throw new Error("Not found or unauthorized");
  }
  for (const [k, v] of Object.entries(patch)) {
    if ((k === "income" || k === "budget" || k === "sadqaGoal") && (typeof v !== "number" || !Number.isFinite(v) || (v as number) < 0)) {
      throw new Error(`Invalid ${k}`);
    }
  }
  if (patch.endDate !== undefined && patch.endDate && Number.isNaN(new Date(patch.endDate).getTime())) {
    throw new Error("Invalid endDate");
  }

  const updated = await prisma.$transaction(async (tx) => {
    // If setting isActive=true on a custom cycle, deactivate other custom cycles atomically
    if (patch.isActive === true && existing.mode === "custom") {
      await tx.budgetCycle.updateMany({
        where: { userId, mode: "custom", isActive: true, NOT: { id } },
        data: { isActive: false, endDate: patch.endDate ? new Date(patch.endDate) : new Date() },
      });
    }
    return tx.budgetCycle.update({
      where: { id },
      data: {
        ...(patch.income !== undefined && { income: patch.income }),
        ...(patch.budget !== undefined && { budget: patch.budget }),
        ...(patch.sadqaGoal !== undefined && { sadqaGoal: patch.sadqaGoal }),
        ...(patch.endDate !== undefined && { endDate: patch.endDate ? new Date(patch.endDate) : null }),
        ...(patch.isActive !== undefined && { isActive: patch.isActive }),
      },
    });
  });
  return {
    id: updated.id,
    mode: updated.mode as "monthly" | "custom",
    month: updated.month,
    startDate: updated.startDate?.toISOString(),
    endDate: updated.endDate?.toISOString(),
    isActive: updated.isActive,
    income: updated.income,
    budget: updated.budget,
    sadqaGoal: updated.sadqaGoal,
  };
}

export async function setActiveCycle(id: string) {
  const userId = await getUserId();

  const cycle = await prisma.budgetCycle.findFirst({ where: { id, userId } });
  if (!cycle) {
    throw new Error("Not found or unauthorized");
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (cycle.mode === "custom") {
      // Close previous active custom cycle atomically
      const prevActive = await tx.budgetCycle.findFirst({
        where: { userId, mode: "custom", isActive: true, NOT: { id } },
      });
      if (prevActive) {
        await tx.budgetCycle.update({
          where: { id: prevActive.id },
          data: { isActive: false, endDate: cycle.startDate ?? new Date() },
        });
      }
    }
    return tx.budgetCycle.update({ where: { id }, data: { isActive: true } });
  });
  return {
    id: updated.id,
    mode: updated.mode as "monthly" | "custom",
    month: updated.month,
    startDate: updated.startDate?.toISOString(),
    endDate: updated.endDate?.toISOString(),
    isActive: updated.isActive,
    income: updated.income,
    budget: updated.budget,
    sadqaGoal: updated.sadqaGoal,
  };
}

export async function migrateLegacySettings() {
  const userId = await getUserId();

  return prisma.$transaction(async (tx) => {
    // Check if migration already done (inside tx to prevent double-migration races)
    const existingCycles = await tx.budgetCycle.count({ where: { userId } });
    if (existingCycles > 0) {
      return { migrated: 0 };
    }

    const monthlySettings = await tx.monthlySettings.findMany({
      where: { userId },
      orderBy: { month: "asc" },
    });

    if (monthlySettings.length === 0) return { migrated: 0 };
    await tx.budgetCycle.createMany({
      data: monthlySettings.map((s) => ({
        userId,
        mode: "monthly",
        month: s.month,
        income: s.income,
        budget: s.budget,
        sadqaGoal: s.sadqaGoal,
        isActive: false,
      })),
    });
    return { migrated: monthlySettings.length };
  });
}