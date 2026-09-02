"use server";

import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { serializeTransaction, serializeSettings, serializeGoal } from "./serializers";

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

  const transaction = await prisma.transaction.create({
    data: {
      userId,
      date: new Date(data.date),
      amount: data.amount,
      description: data.description,
      category: data.category,
    },
  });

  return serializeTransaction(transaction);
}

export async function deleteTransaction(id: string) {
  const userId = await getUserId();

  const existing = await prisma.transaction.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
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

  const existing = await prisma.transaction.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    throw new Error("Not found or unauthorized");
  }

  const updated = await prisma.transaction.update({
    where: { id },
    data: {
      ...(data.date !== undefined && { date: new Date(data.date) }),
      ...(data.amount !== undefined && { amount: data.amount }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.category !== undefined && { category: data.category }),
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

  const settings = await prisma.monthlySettings.upsert({
    where: { userId_month: { userId, month: data.month } },
    update: {
      income: data.income,
      budget: data.budget ?? data.income,
      sadqaGoal: data.sadqaGoal ?? 0,
    },
    create: {
      userId,
      month: data.month,
      income: data.income,
      budget: data.budget ?? data.income,
      sadqaGoal: data.sadqaGoal ?? 0,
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

  const goal = await prisma.goal.create({
    data: {
      userId,
      title: data.title,
      targetAmount: data.targetAmount,
      currentAmount: 0,
      ...(data.targetDate && { targetDate: new Date(data.targetDate) }),
    },
  });

  return serializeGoal(goal);
}

export async function updateGoal(
  id: string,
  patch: { title?: string; targetAmount?: number; currentAmount?: number; targetDate?: string }
) {
  const userId = await getUserId();

  const existing = await prisma.goal.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    throw new Error("Not found or unauthorized");
  }

  const goal = await prisma.goal.update({
    where: { id },
    data: {
      ...patch,
      ...(patch.targetDate && { targetDate: new Date(patch.targetDate) }),
    },
  });

  return serializeGoal(goal);
}

export async function deleteGoal(id: string) {
  const userId = await getUserId();

  const existing = await prisma.goal.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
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
  await prisma.user.update({
    where: { id: userId },
    data: { groqKey: key },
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
  await prisma.user.update({
    where: { id: userId },
    data: { geminiKey: key },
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
  await prisma.user.update({
    where: { id: userId },
    data: { currency },
  });
  return { success: true };
}

export async function updateUserDisplayName(name: string) {
  const userId = await getUserId();
  await prisma.user.update({
    where: { id: userId },
    data: { name },
  });
  return { success: true };
}

export async function updateUserImage(image: string) {
  const userId = await getUserId();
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
  const category = await prisma.category.create({
    data: {
      userId,
      name: data.name,
      color: data.color || "#908fa0",
      isDefault: false,
      order: 0,
    },
  });
  return category;
}

export async function updateCategory(
  id: string,
  data: { name?: string; color?: string; isDefault?: boolean }
) {
  const userId = await getUserId();

  // Prevent removing the last default category
  const category = await prisma.category.findFirst({ where: { id, userId } });
  if (!category) throw new Error("Category not found");

  if (data.isDefault === false && category.isDefault) {
    const defaultCount = await prisma.category.count({
      where: { userId, isDefault: true },
    });
    if (defaultCount <= 1) {
      throw new Error("Cannot remove default status from the only default category");
    }
  }

  return await prisma.category.update({
    where: { id },
    data: {
      name: data.name ?? category.name,
      color: data.color ?? category.color,
      isDefault: data.isDefault ?? category.isDefault,
    },
  });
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

  // If creating a custom cycle, close any active custom cycle
  if (data.mode === "custom") {
    const activeCustom = await prisma.budgetCycle.findFirst({
      where: { userId, mode: "custom", isActive: true },
    });
    if (activeCustom) {
      await prisma.budgetCycle.update({
        where: { id: activeCustom.id },
        data: {
          isActive: false,
          endDate: data.startDate ? new Date(data.startDate) : new Date(),
        },
      });
    }
  }

  const cycle = await prisma.budgetCycle.create({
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

  const existing = await prisma.budgetCycle.findUnique({ where: { id } });
  if (!existing || existing.userId !== userId) {
    throw new Error("Not found or unauthorized");
  }

  // If setting isActive=true on a custom cycle, deactivate other custom cycles
  if (patch.isActive === true && existing.mode === "custom") {
    await prisma.budgetCycle.updateMany({
      where: { userId, mode: "custom", isActive: true, NOT: { id } },
      data: { isActive: false, endDate: patch.endDate ? new Date(patch.endDate) : new Date() },
    });
  }

  const updated = await prisma.budgetCycle.update({
    where: { id },
    data: {
      ...(patch.income !== undefined && { income: patch.income }),
      ...(patch.budget !== undefined && { budget: patch.budget }),
      ...(patch.sadqaGoal !== undefined && { sadqaGoal: patch.sadqaGoal }),
      ...(patch.endDate !== undefined && { endDate: patch.endDate ? new Date(patch.endDate) : null }),
      ...(patch.isActive !== undefined && { isActive: patch.isActive }),
    },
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

  const cycle = await prisma.budgetCycle.findUnique({ where: { id } });
  if (!cycle || cycle.userId !== userId) {
    throw new Error("Not found or unauthorized");
  }

  if (cycle.mode === "custom") {
    // Close previous active custom cycle
    const prevActive = await prisma.budgetCycle.findFirst({
      where: { userId, mode: "custom", isActive: true, NOT: { id } },
    });
    if (prevActive) {
      await prisma.budgetCycle.update({
        where: { id: prevActive.id },
        data: { isActive: false, endDate: cycle.startDate ?? new Date() },
      });
    }
  }

  const updated = await prisma.budgetCycle.update({
    where: { id },
    data: { isActive: true },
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

  // Check if migration already done
  const existingCycles = await prisma.budgetCycle.count({ where: { userId } });
  if (existingCycles > 0) {
    return { migrated: 0 };
  }

  const monthlySettings = await prisma.monthlySettings.findMany({
    where: { userId },
    orderBy: { month: "asc" },
  });

  let migrated = 0;
  for (const s of monthlySettings) {
    await prisma.budgetCycle.create({
      data: {
        userId,
        mode: "monthly",
        month: s.month,
        income: s.income,
        budget: s.budget,
        sadqaGoal: s.sadqaGoal,
        isActive: false,
      },
    });
    migrated++;
  }
  return { migrated };
}