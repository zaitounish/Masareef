"use server";

import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import type { Category } from "./types";

function serializeTransaction(t: {
  id: string;
  userId: string;
  date: Date;
  amount: number;
  description: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}): {
  id: string;
  userId: string;
  date: string;
  amount: number;
  description: string;
  category: Category;
  createdAt: string;
  updatedAt: string;
} {
  return {
    ...t,
    amount: Number(t.amount),
    date: t.date.toISOString(),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    category: t.category as Category,
  };
}

function serializeSettings(s: {
  id: string;
  userId: string;
  month: string;
  income: number;
  budget: number;
  sadqaGoal: number;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...s,
    income: Number(s.income),
    budget: Number(s.budget),
    sadqaGoal: Number(s.sadqaGoal),
  };
}

function serializeGoal(g: {
  id: string;
  userId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...g,
    targetAmount: Number(g.targetAmount),
    currentAmount: Number(g.currentAmount),
    targetDate: g.targetDate ? g.targetDate.toISOString() : undefined,
  };
}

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