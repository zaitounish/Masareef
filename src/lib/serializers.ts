import type { Category, Transaction, SavingsGoal, MonthlySettings } from "./types";

export function serializeTransaction(t: {
  id: string;
  userId: string;
  date: Date;
  amount: number;
  description: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}): Transaction {
  return {
    ...t,
    amount: Number(t.amount),
    date: t.date.toISOString(),
    createdAt: t.createdAt.toISOString(),
    category: t.category as Category,
  };
}

export function serializeSettings(s: {
  id: string;
  userId: string;
  month: string;
  income: number;
  budget: number;
  sadqaGoal: number;
  createdAt: Date;
  updatedAt: Date;
}): MonthlySettings {
  return {
    ...s,
    income: Number(s.income),
    budget: Number(s.budget),
    sadqaGoal: Number(s.sadqaGoal),
  };
}

export function serializeGoal(g: {
  id: string;
  userId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SavingsGoal {
  return {
    ...g,
    targetAmount: Number(g.targetAmount),
    currentAmount: Number(g.currentAmount),
    targetDate: g.targetDate ? g.targetDate.toISOString() : undefined,
  };
}