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

export function serializeInstallment(i: {
  id: string;
  userId: string;
  name: string;
  totalAmount: number;
  monthlyAmount: number;
  totalMonths: number;
  paidMonths: number;
  dueDay: number;
  provider: string | null;
  category: string;
  status: string;
  notes: string | null;
  startDate: Date;
  lastPaidDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: i.id,
    name: i.name,
    totalAmount: Number(i.totalAmount),
    monthlyAmount: Number(i.monthlyAmount),
    totalMonths: i.totalMonths,
    paidMonths: i.paidMonths,
    dueDay: i.dueDay,
    provider: i.provider,
    category: i.category,
    status: i.status as "active" | "completed" | "paused",
    notes: i.notes,
    startDate: i.startDate.toISOString(),
    lastPaidDate: i.lastPaidDate ? i.lastPaidDate.toISOString() : null,
  };
}

export function serializeRecurringExpense(r: {
  id: string;
  userId: string;
  name: string;
  amount: number;
  billingCycle: string;
  dueDay: number;
  category: string;
  isActive: boolean;
  notes: string | null;
  lastPaidDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: r.id,
    name: r.name,
    amount: Number(r.amount),
    billingCycle: r.billingCycle as "monthly" | "yearly" | "weekly",
    dueDay: r.dueDay,
    category: r.category,
    isActive: r.isActive,
    notes: r.notes,
    lastPaidDate: r.lastPaidDate ? r.lastPaidDate.toISOString() : null,
  };
}

export function serializeGameya(g: {
  id: string;
  userId: string;
  name: string;
  monthlyShare: number;
  totalMonths: number;
  paidMonths: number;
  payoutMonth: number;
  payoutAmount: number;
  isReceived: boolean;
  startDate: Date;
  lastPaidDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: g.id,
    name: g.name,
    monthlyShare: Number(g.monthlyShare),
    totalMonths: g.totalMonths,
    paidMonths: g.paidMonths,
    payoutMonth: g.payoutMonth,
    payoutAmount: Number(g.payoutAmount),
    isReceived: g.isReceived,
    startDate: g.startDate.toISOString(),
    lastPaidDate: g.lastPaidDate ? g.lastPaidDate.toISOString() : null,
  };
}