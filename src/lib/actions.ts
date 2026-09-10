"use server";

import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  serializeTransaction,
  serializeSettings,
  serializeGoal,
  serializeInstallment,
  serializeRecurringExpense,
  serializeGameya,
} from "./serializers";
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

// ============================
// User Language Preference
// ============================

export async function getUserLanguage(): Promise<string> {
  try {
    const userId = await getUserId();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { language: true },
    });
    return user?.language ?? "ar-eg";
  } catch (err) {
    console.warn("Could not fetch user language from DB:", err);
    return "ar-eg";
  }
}

export async function updateUserLanguage(language: string) {
  const lang = language === "en" ? "en" : "ar-eg";
  try {
    const userId = await getUserId();
    await prisma.user.update({
      where: { id: userId },
      data: { language: lang },
    });
    return { success: true, language: lang };
  } catch (err) {
    console.warn("Could not persist user language to DB:", err);
    return { success: true, language: lang };
  }
}

// ============================
// Installments (أقساط)
// ============================

export async function getInstallments() {
  try {
    const userId = await getUserId();
    const items = await prisma.installment.findMany({
      where: { userId },
      orderBy: [{ status: "asc" }, { dueDay: "asc" }, { createdAt: "desc" }],
    });
    return items.map(serializeInstallment);
  } catch (err) {
    console.warn("Could not fetch installments from DB:", err);
    return [];
  }
}

export async function createInstallment(data: {
  name: string;
  totalAmount: number;
  monthlyAmount: number;
  totalMonths: number;
  dueDay?: number;
  provider?: string;
  category?: string;
  notes?: string;
}) {
  const userId = await getUserId();
  if (!data.name?.trim()) throw new Error("Name is required");
  if (!data.totalAmount || data.totalAmount <= 0) throw new Error("Invalid total amount");
  if (!data.monthlyAmount || data.monthlyAmount <= 0) throw new Error("Invalid monthly amount");
  if (!data.totalMonths || data.totalMonths <= 0) throw new Error("Invalid total months");

  const item = await prisma.installment.create({
    data: {
      userId,
      name: data.name.trim(),
      totalAmount: data.totalAmount,
      monthlyAmount: data.monthlyAmount,
      totalMonths: Math.round(data.totalMonths),
      paidMonths: 0,
      dueDay: Math.max(1, Math.min(31, Math.round(data.dueDay ?? 1))),
      provider: data.provider?.trim() || null,
      category: data.category?.trim() || "Instalments",
      notes: data.notes?.trim() || null,
      status: "active",
    },
  });

  return serializeInstallment(item);
}

export async function payInstallment(id: string) {
  const userId = await getUserId();
  const item = await prisma.installment.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Installment not found");

  const now = new Date();
  const nextPaid = item.paidMonths + 1;
  const isCompleted = nextPaid >= item.totalMonths;

  return await prisma.$transaction(async (tx) => {
    // 1. Create a regular transaction for this payment
    const transaction = await tx.transaction.create({
      data: {
        userId,
        date: now,
        amount: item.monthlyAmount,
        description: `قسط: ${item.name} (${nextPaid}/${item.totalMonths})`,
        category: item.category || "Instalments",
      },
    });

    // 2. Update installment status & counter
    const updated = await tx.installment.update({
      where: { id },
      data: {
        paidMonths: nextPaid,
        lastPaidDate: now,
        status: isCompleted ? "completed" : "active",
      },
    });

    return {
      installment: serializeInstallment(updated),
      transaction: serializeTransaction(transaction),
    };
  });
}

export async function deleteInstallment(id: string) {
  const userId = await getUserId();
  const item = await prisma.installment.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Installment not found");

  await prisma.installment.delete({ where: { id } });
  return { success: true };
}

// ============================
// Recurring Expenses (فواتير واشتراكات)
// ============================

export async function getRecurringExpenses() {
  try {
    const userId = await getUserId();
    const items = await prisma.recurringExpense.findMany({
      where: { userId },
      orderBy: [{ isActive: "desc" }, { dueDay: "asc" }, { createdAt: "desc" }],
    });
    return items.map(serializeRecurringExpense);
  } catch (err) {
    console.warn("Could not fetch recurring expenses from DB:", err);
    return [];
  }
}

export async function createRecurringExpense(data: {
  name: string;
  amount: number;
  billingCycle?: string;
  dueDay?: number;
  category?: string;
  notes?: string;
}) {
  const userId = await getUserId();
  if (!data.name?.trim()) throw new Error("Name is required");
  if (!data.amount || data.amount <= 0) throw new Error("Invalid amount");

  const item = await prisma.recurringExpense.create({
    data: {
      userId,
      name: data.name.trim(),
      amount: data.amount,
      billingCycle: data.billingCycle || "monthly",
      dueDay: Math.max(1, Math.min(31, Math.round(data.dueDay ?? 1))),
      category: data.category?.trim() || "Bills",
      notes: data.notes?.trim() || null,
      isActive: true,
    },
  });

  return serializeRecurringExpense(item);
}

export async function payRecurringExpense(id: string) {
  const userId = await getUserId();
  const item = await prisma.recurringExpense.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Recurring expense not found");

  const now = new Date();

  return await prisma.$transaction(async (tx) => {
    const transaction = await tx.transaction.create({
      data: {
        userId,
        date: now,
        amount: item.amount,
        description: `فاتورة: ${item.name}`,
        category: item.category || "Bills",
      },
    });

    const updated = await tx.recurringExpense.update({
      where: { id },
      data: {
        lastPaidDate: now,
      },
    });

    return {
      recurring: serializeRecurringExpense(updated),
      transaction: serializeTransaction(transaction),
    };
  });
}

export async function deleteRecurringExpense(id: string) {
  const userId = await getUserId();
  const item = await prisma.recurringExpense.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Recurring expense not found");

  await prisma.recurringExpense.delete({ where: { id } });
  return { success: true };
}

// ============================
// Gam'eyas (الجمعيات المصرية)
// ============================

export async function getGameyas() {
  try {
    const userId = await getUserId();
    const items = await prisma.gameya.findMany({
      where: { userId },
      orderBy: [{ isReceived: "asc" }, { payoutMonth: "asc" }, { createdAt: "desc" }],
    });
    return items.map(serializeGameya);
  } catch (err) {
    console.warn("Could not fetch gameyas from DB:", err);
    return [];
  }
}

export async function createGameya(data: {
  name: string;
  monthlyShare: number;
  totalMonths: number;
  payoutMonth: number;
  payoutAmount: number;
}) {
  const userId = await getUserId();
  if (!data.name?.trim()) throw new Error("Name is required");
  if (!data.monthlyShare || data.monthlyShare <= 0) throw new Error("Invalid monthly share");
  if (!data.totalMonths || data.totalMonths <= 0) throw new Error("Invalid total months");
  if (!data.payoutMonth || data.payoutMonth < 1) throw new Error("Invalid payout month");
  if (!data.payoutAmount || data.payoutAmount <= 0) throw new Error("Invalid payout amount");

  const item = await prisma.gameya.create({
    data: {
      userId,
      name: data.name.trim(),
      monthlyShare: data.monthlyShare,
      totalMonths: Math.round(data.totalMonths),
      paidMonths: 0,
      payoutMonth: Math.round(data.payoutMonth),
      payoutAmount: data.payoutAmount,
      isReceived: false,
    },
  });

  return serializeGameya(item);
}

export async function payGameyaShare(id: string) {
  const userId = await getUserId();
  const item = await prisma.gameya.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Gameya not found");

  const now = new Date();
  const nextPaid = item.paidMonths + 1;

  return await prisma.$transaction(async (tx) => {
    const transaction = await tx.transaction.create({
      data: {
        userId,
        date: now,
        amount: item.monthlyShare,
        description: `سهم جمعية: ${item.name} (${nextPaid}/${item.totalMonths})`,
        category: "Gam'eya",
      },
    });

    const updated = await tx.gameya.update({
      where: { id },
      data: {
        paidMonths: nextPaid,
        lastPaidDate: now,
      },
    });

    return {
      gameya: serializeGameya(updated),
      transaction: serializeTransaction(transaction),
    };
  });
}

export async function deleteGameya(id: string) {
  const userId = await getUserId();
  const item = await prisma.gameya.findFirst({ where: { id, userId } });
  if (!item) throw new Error("Gameya not found");

  await prisma.gameya.delete({ where: { id } });
  return { success: true };
}

// ============================
// Bulk Transaction Creation (Multi-Item Voice / Import)
// ============================

export async function bulkCreateTransactions(
  items: Array<{ date: string; amount: number; description: string; category: string }>
) {
  const userId = await getUserId();
  if (!items || items.length === 0) return [];

  const validated = items.map((item) => {
    const v = validateSchema(transactionSchema, item);
    if (!v.success) throw new Error(v.error);
    return v.data;
  });

  return await prisma.$transaction(async (tx) => {
    const created = await Promise.all(
      validated.map((v) =>
        tx.transaction.create({
          data: {
            userId,
            date: new Date(v.date),
            amount: v.amount,
            description: v.description,
            category: v.category,
          },
        })
      )
    );
    return created.map(serializeTransaction);
  });
}

// ============================
// User Preferences (Theme, Currency, Language, Profile)
// ============================

export interface UserPreferences {
  theme: "dark" | "light";
  currency: string;
  language: "ar-eg" | "en";
  name: string | null;
  image: string | null;
}

export async function getUserPreferences(): Promise<UserPreferences> {
  try {
    const userId = await getUserId();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { theme: true, currency: true, language: true, name: true, image: true },
    });
    return {
      theme: (user?.theme === "light" ? "light" : "dark") as "dark" | "light",
      currency: user?.currency || "EGP",
      language: (user?.language === "en" ? "en" : "ar-eg") as "ar-eg" | "en",
      name: user?.name ?? null,
      image: user?.image ?? null,
    };
  } catch (err) {
    console.warn("Could not fetch user preferences from DB:", err);
    return {
      theme: "dark",
      currency: "EGP",
      language: "ar-eg",
      name: null,
      image: null,
    };
  }
}

export async function updateUserPreferences(patch: {
  theme?: string;
  currency?: string;
  language?: string;
  name?: string;
  image?: string | null;
}) {
  const userId = await getUserId();
  const data: Record<string, unknown> = {};

  if (patch.theme !== undefined) {
    data.theme = patch.theme === "light" ? "light" : "dark";
  }
  if (patch.currency !== undefined) {
    const cur = patch.currency.trim().toUpperCase();
    if (ALLOWED_CURRENCIES.includes(cur)) {
      data.currency = cur;
    }
  }
  if (patch.language !== undefined) {
    data.language = patch.language === "en" ? "en" : "ar-eg";
  }
  if (patch.name !== undefined) {
    data.name = patch.name.trim().slice(0, 100);
  }
  if (patch.image !== undefined) {
    data.image = patch.image ? patch.image.trim().slice(0, 2048) : null;
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data,
      select: { theme: true, currency: true, language: true, name: true, image: true },
    });
    return {
      success: true,
      preferences: {
        theme: (updated.theme === "light" ? "light" : "dark") as "dark" | "light",
        currency: updated.currency,
        language: (updated.language === "en" ? "en" : "ar-eg") as "ar-eg" | "en",
        name: updated.name,
        image: updated.image,
      },
    };
  } catch (err) {
    console.warn("Could not save preferences to DB:", err);
    return {
      success: false,
      error: "Could not persist preferences",
    };
  }
}

// ============================
// All-Time Monthly Master Sheet & Analytics
// ============================

export interface MonthlyRecord {
  month: string; // YYYY-MM
  monthNameAr: string;
  monthNameEn: string;
  income: number;
  budget: number;
  sadqaGoal: number;
  totalSpent: number;
  netBalance: number;
  savingsRate: number;
  transactionCount: number;
  topCategory: { name: string; amount: number } | null;
  categoryBreakdown: Record<string, number>;
  commitmentsTotal: number;
}

export interface MasterSheetSummary {
  lifetime: {
    allTimeSpent: number;
    allTimeIncome: number;
    allTimeNet: number;
    allTimeSadqa: number;
    totalMonthsCount: number;
    avgMonthlySpend: number;
    totalTransactions: number;
  };
  months: MonthlyRecord[];
  allCategories: Record<string, number>;
}

export async function getAllTimeMonthlySummary(): Promise<MasterSheetSummary> {
  const userId = await getUserId();

  // 1. Fetch all transactions
  const transactions = await prisma.transaction.findMany({
    where: { userId },
    orderBy: { date: "desc" },
    select: { id: true, date: true, amount: true, category: true, description: true },
  });

  // 2. Fetch budget cycles & legacy monthly settings
  const cycles = await prisma.budgetCycle.findMany({
    where: { userId },
  });
  const legacySettings = await prisma.monthlySettings.findMany({
    where: { userId },
  });

  // 3. Fetch commitments for monthly baseline
  let monthlyInstallments = 0;
  let monthlyRecurring = 0;
  let monthlyGameyas = 0;
  try {
    const insts = await prisma.installment.findMany({ where: { userId, status: "active" } });
    monthlyInstallments = insts.reduce((sum, i) => sum + i.monthlyAmount, 0);
    const recs = await prisma.recurringExpense.findMany({ where: { userId, isActive: true } });
    monthlyRecurring = recs.reduce((sum, r) => sum + r.amount, 0);
    const gams = await prisma.gameya.findMany({ where: { userId } });
    monthlyGameyas = gams.reduce((sum, g) => (g.paidMonths < g.totalMonths ? sum + g.monthlyShare : sum), 0);
  } catch {}
  const commitmentsBaseline = monthlyInstallments + monthlyRecurring + monthlyGameyas;

  // Group by YYYY-MM
  const monthMap: Record<
    string,
    {
      transactions: typeof transactions;
      categoryTotals: Record<string, number>;
      totalSpent: number;
    }
  > = {};

  const allCategories: Record<string, number> = {};
  let allTimeSadqa = 0;

  for (const tx of transactions) {
    const d = new Date(tx.date);
    const yyyyMm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (!monthMap[yyyyMm]) {
      monthMap[yyyyMm] = { transactions: [], categoryTotals: {}, totalSpent: 0 };
    }
    monthMap[yyyyMm].transactions.push(tx);
    monthMap[yyyyMm].totalSpent += tx.amount;
    monthMap[yyyyMm].categoryTotals[tx.category] =
      (monthMap[yyyyMm].categoryTotals[tx.category] || 0) + tx.amount;

    allCategories[tx.category] = (allCategories[tx.category] || 0) + tx.amount;
    if (tx.category.toLowerCase().includes("sadqa") || tx.category.toLowerCase().includes("صدقة")) {
      allTimeSadqa += tx.amount;
    }
  }

  // Also include current month if no transactions yet
  const now = new Date();
  const currentYyyyMm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (!monthMap[currentYyyyMm]) {
    monthMap[currentYyyyMm] = { transactions: [], categoryTotals: {}, totalSpent: 0 };
  }

  // Include any configured budget cycles even if 0 transactions
  for (const c of cycles) {
    if (c.month && !monthMap[c.month]) {
      monthMap[c.month] = { transactions: [], categoryTotals: {}, totalSpent: 0 };
    }
  }
  for (const s of legacySettings) {
    if (!monthMap[s.month]) {
      monthMap[s.month] = { transactions: [], categoryTotals: {}, totalSpent: 0 };
    }
  }

  const sortedMonthKeys = Object.keys(monthMap).sort().reverse();

  const AR_MONTH_NAMES = [
    "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
    "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
  ];
  const EN_MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  let totalIncomeSum = 0;
  let totalSpentSum = 0;

  const months: MonthlyRecord[] = sortedMonthKeys.map((mKey) => {
    const data = monthMap[mKey];
    const year = Number(mKey.slice(0, 4));
    const mNum = Number(mKey.slice(5, 7)) - 1;

    // Resolve income / budget for this month
    const cycle = cycles.find((c) => c.month === mKey);
    const legacy = legacySettings.find((s) => s.month === mKey);

    const income = cycle?.income ?? legacy?.income ?? 0;
    const budget = cycle?.budget ?? legacy?.budget ?? 0;
    const sadqaGoal = cycle?.sadqaGoal ?? legacy?.sadqaGoal ?? 0;

    totalIncomeSum += income;
    totalSpentSum += data.totalSpent;

    const netBalance = income > 0 ? income - data.totalSpent : -data.totalSpent;
    const savingsRate = income > 0 ? Math.round(((income - data.totalSpent) / income) * 100) : 0;

    // Top category
    let topCat: { name: string; amount: number } | null = null;
    for (const [catName, catAmount] of Object.entries(data.categoryTotals)) {
      if (!topCat || catAmount > topCat.amount) {
        topCat = { name: catName, amount: catAmount };
      }
    }

    return {
      month: mKey,
      monthNameAr: `${AR_MONTH_NAMES[mNum]} ${year}`,
      monthNameEn: `${EN_MONTH_NAMES[mNum]} ${year}`,
      income,
      budget,
      sadqaGoal,
      totalSpent: data.totalSpent,
      netBalance,
      savingsRate,
      transactionCount: data.transactions.length,
      topCategory: topCat,
      categoryBreakdown: data.categoryTotals,
      commitmentsTotal: commitmentsBaseline,
    };
  });

  const totalMonthsCount = months.length;
  const allTimeSpent = totalSpentSum;
  const allTimeIncome = totalIncomeSum;
  const allTimeNet = allTimeIncome - allTimeSpent;
  const avgMonthlySpend = totalMonthsCount > 0 ? Math.round(allTimeSpent / totalMonthsCount) : 0;

  return {
    lifetime: {
      allTimeSpent,
      allTimeIncome,
      allTimeNet,
      allTimeSadqa,
      totalMonthsCount,
      avgMonthlySpend,
      totalTransactions: transactions.length,
    },
    months,
    allCategories,
  };
}