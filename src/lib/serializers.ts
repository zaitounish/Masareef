import type {
  Transaction as DbTx,
  Goal,
  BudgetCycle as DbCycle,
  Category,
  Installment as DbInst,
  RecurringExpense as DbRec,
  Gameya as DbGameya,
  MonthlySettings as DbSettings,
  Wallet as DbWallet,
  Debt as DbDebt,
  ReminderPreference as DbReminderPreference,
} from "@/generated/prisma/client";
import type {
  Transaction,
  SavingsGoal,
  BudgetCycle,
  CategoryRecord,
  Installment,
  RecurringExpense,
  Gameya,
  MonthlySettings,
  WalletRecord,
  DebtRecord,
  ReminderPreferenceRecord,
  WalletType,
  DebtDirection,
  DebtStatus,
} from "./types";
import { cairoDate, dateColumn } from "./finance";

export function serializeTransaction(t: DbTx): Transaction {
  return {
    id: t.id,
    date: dateColumn(t.postedOn),
    createdAt: t.createdAt.toISOString(),
    description: t.description,
    amount: Number(t.amount),
    category: t.category,
    notes: t.notes ?? null,
    kind: t.kind as Transaction["kind"],
    sourceType: t.sourceType,
    sourceId: t.sourceId,
    dueDate: t.dueDate ? dateColumn(t.dueDate) : null,
    fundingCycleId: t.fundingCycleId,
    walletId: t.walletId ?? null,
    toWalletId: t.toWalletId ?? null,
    originalAmount:
      t.originalAmount !== null ? Number(t.originalAmount) : null,
    originalCurrency: t.originalCurrency ?? null,
  };
}
export function serializeGoal(g: Goal): SavingsGoal {
  return {
    id: g.id,
    title: g.title,
    currentAmount: Number(g.currentAmount),
    targetAmount: Number(g.targetAmount),
    targetDate: g.targetDate ? cairoDate(g.targetDate) : undefined,
  };
}
export function serializeSettings(
  s: DbSettings,
): MonthlySettings & { month: string } {
  return {
    month: s.month,
    income: Number(s.income),
    budget: Number(s.budget),
    sadqaGoal: Number(s.sadqaGoal),
  };
}
export function serializeCycle(c: DbCycle): BudgetCycle {
  return {
    id: c.id,
    mode: c.mode as BudgetCycle["mode"],
    month: c.month,
    income: Number(c.income),
    budget: Number(c.budget),
    sadqaGoal: Number(c.sadqaGoal),
    startDate: c.startDate ? cairoDate(c.startDate) : undefined,
    endDate: c.endDate ? cairoDate(c.endDate) : undefined,
    isActive: c.isActive,
  };
}
export function serializeCategory(c: Category): CategoryRecord {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    order: c.order,
    isDefault: c.isDefault,
    archived: c.archived,
    monthlyLimit: c.monthlyLimit !== null ? Number(c.monthlyLimit) : null,
    icon: c.icon ?? null,
  };
}
export function serializeInstallment(i: DbInst): Installment {
  return {
    id: i.id,
    name: i.name,
    totalAmount: Number(i.totalAmount),
    monthlyAmount: Number(i.monthlyAmount),
    totalMonths: i.totalMonths,
    paidMonths: i.paidMonths,
    openingPaidMonths: i.openingPaidMonths,
    dueDay: i.dueDay,
    provider: i.provider,
    category: i.category,
    status: i.status as Installment["status"],
    notes: i.notes,
    startDate: cairoDate(i.startDate),
    lastPaidDate: i.lastPaidDate?.toISOString(),
    archived: i.archived,
  };
}
export function serializeRecurringExpense(r: DbRec): RecurringExpense {
  return {
    id: r.id,
    name: r.name,
    amount: Number(r.amount),
    billingCycle: r.billingCycle as RecurringExpense["billingCycle"],
    dueDay: r.dueDay,
    category: r.category,
    isActive: r.isActive,
    notes: r.notes,
    lastPaidDate: r.lastPaidDate?.toISOString(),
    startDate: r.startDate ? dateColumn(r.startDate) : cairoDate(r.createdAt),
    legacyPaidThrough: r.legacyPaidThrough
      ? dateColumn(r.legacyPaidThrough)
      : null,
    archived: r.archived,
  };
}
export function serializeGameya(g: DbGameya): Gameya {
  return {
    id: g.id,
    name: g.name,
    monthlyShare: Number(g.monthlyShare),
    totalMonths: g.totalMonths,
    paidMonths: g.paidMonths,
    openingPaidMonths: g.openingPaidMonths,
    payoutMonth: g.payoutMonth,
    payoutAmount: Number(g.payoutAmount),
    isReceived: g.isReceived,
    isActive: g.isActive,
    startDate: cairoDate(g.startDate),
    lastPaidDate: g.lastPaidDate?.toISOString(),
    archived: g.archived,
  };
}
export function serializeWallet(w: DbWallet): WalletRecord {
  return {
    id: w.id,
    name: w.name,
    type: w.type as WalletType,
    balance: Number(w.balance),
    creditLimit: w.creditLimit !== null ? Number(w.creditLimit) : null,
    statementBalance:
      w.statementBalance !== null ? Number(w.statementBalance) : null,
    dueDay: w.dueDay ?? null,
    isDefault: w.isDefault,
    archived: w.archived,
  };
}
export function serializeDebt(d: DbDebt): DebtRecord {
  return {
    id: d.id,
    personName: d.personName,
    direction: d.direction as DebtDirection,
    originalAmount: Number(d.originalAmount),
    settledAmount: Number(d.settledAmount),
    dueDate: d.dueDate ? dateColumn(d.dueDate) : null,
    notes: d.notes ?? null,
    status: d.status as DebtStatus,
    archived: d.archived,
    createdAt: d.createdAt.toISOString(),
  };
}
export function serializeReminderPreference(
  p: DbReminderPreference,
): ReminderPreferenceRecord {
  return {
    inAppEnabled: p.inAppEnabled,
    pushEnabled: p.pushEnabled,
    emailDigestEnabled: p.emailDigestEnabled,
    daysBefore: p.daysBefore,
    dailyBudgetAlert: p.dailyBudgetAlert,
  };
}
