export type Category = string;

export const DEFAULT_CATEGORIES = [
  "Food",
  "Transportation",
  "Lifestyle",
  "Not a necessity",
  "Sadqa",
  "Not Settled",
] as const;

export const CATEGORY_COLORS: Record<Category, string> = {
  Food: "#ffb783",
  Transportation: "#4fdbc8",
  Lifestyle: "#c0c1ff",
  "Not a necessity": "#ffb4ab",
  Sadqa: "#fbbf24",
  "Not Settled": "#908fa0",
  Instalments: "#38bdf8",
  Bills: "#f472b6",
  "Gam'eya": "#a78bfa",
};


export interface Transaction {
  id: string;
  date: string;
  amount: number;
  description: string;
  category: Category;
  createdAt: string;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate?: string;
}

export interface Installment {
  id: string;
  name: string;
  totalAmount: number;
  monthlyAmount: number;
  totalMonths: number;
  paidMonths: number;
  dueDay: number;
  provider?: string | null;
  category: string;
  status: "active" | "completed" | "paused";
  notes?: string | null;
  startDate: string;
  lastPaidDate?: string | null;
}

export interface RecurringExpense {
  id: string;
  name: string;
  amount: number;
  billingCycle: "monthly" | "yearly" | "weekly";
  dueDay: number;
  category: string;
  isActive: boolean;
  notes?: string | null;
  lastPaidDate?: string | null;
}

export interface Gameya {
  id: string;
  name: string;
  monthlyShare: number;
  totalMonths: number;
  paidMonths: number;
  payoutMonth: number;
  payoutAmount: number;
  isReceived: boolean;
  startDate: string;
  lastPaidDate?: string | null;
}

export interface MonthlySettings {
  income: number;
  budget: number;
  sadqaGoal: number;
}

export interface AppState {
  transactions: Transaction[];
  goals: SavingsGoal[];
  installments: Installment[];
  recurringExpenses: RecurringExpense[];
  gameyas: Gameya[];
  monthlySettings: Record<string, MonthlySettings>;
  cycles: BudgetCycle[];
  preferredMode: CycleMode;
  groqKey: string;
  geminiKey: string;
  currency: string;
  language: string;
  categories: Category[];
}


export function monthKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function currentMonthKey(): string {
  return monthKey(new Date());
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const names = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return `${names[m - 1]} ${y}`;
}

export function formatAmount(value: number): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function formatEGP(value: number): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function emptyMonthlySettings(): MonthlySettings {
  return { income: 0, budget: 0, sadqaGoal: 0 };
}

export type CycleMode = "monthly" | "custom";

export interface BudgetCycle {
  id: string;
  mode: CycleMode;
  month?: string | null;       // YYYY-MM, monthly mode only
  startDate?: string;   // ISO string, custom mode only
  endDate?: string;     // ISO string or undefined (open-ended)
  isActive: boolean;
  income: number;
  budget: number;
  sadqaGoal: number;
}

export function formatDate(isoString: string): string {
  const date = new Date(isoString);
  const day = date.getDate().toString().padStart(2, "0");
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}
