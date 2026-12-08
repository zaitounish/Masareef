export type Category = string;
export const DEFAULT_CATEGORIES = [
  "Food",
  "Transportation",
  "Lifestyle",
  "Not a necessity",
  "Sadqa",
  "Not Settled",
] as const;
export const SYSTEM_CATEGORIES = ["Instalments", "Bills", "Gam'eya"] as const;
export const CATEGORY_COLORS: Record<string, string> = {
  Food: "#965242",
  Transportation: "#407073",
  Lifestyle: "#78658a",
  "Not a necessity": "#94651a",
  Sadqa: "#587044",
  "Not Settled": "#716d70",
  Instalments: "#38718c",
  Bills: "#885b70",
  "Gam'eya": "#706291",
};
export type EntryKind =
  | "expense"
  | "commitment"
  | "transfer"
  | "receipt"
  | "refund"
  | "wallet_transfer";
export type WalletType =
  | "cash"
  | "bank"
  | "credit_card"
  | "instapay"
  | "vodafone_cash";
export type DebtDirection = "lent" | "borrowed";
export type DebtStatus = "open" | "settled";
export type CommitmentKind = "installment" | "recurring" | "gameya";
export type CycleMode = "monthly" | "custom";

export interface LedgerContext {
  ownerId: string;
  currency: string;
}

export interface CategoryRecord {
  id: string;
  name: string;
  color: string;
  order: number;
  isDefault: boolean;
  archived: boolean;
  monthlyLimit?: number | null;
  icon?: string | null;
}
export interface WalletRecord {
  id: string;
  name: string;
  type: WalletType;
  balance: number;
  creditLimit: number | null;
  statementBalance: number | null;
  dueDay: number | null;
  isDefault: boolean;
  archived: boolean;
}
export interface DebtRecord {
  id: string;
  personName: string;
  direction: DebtDirection;
  originalAmount: number;
  settledAmount: number;
  dueDate: string | null;
  notes: string | null;
  status: DebtStatus;
  archived: boolean;
  createdAt: string;
}
export interface ReminderPreferenceRecord {
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailDigestEnabled: boolean;
  daysBefore: number;
  dailyBudgetAlert: boolean;
}
export interface Transaction {
  id: string;
  date: string;
  amount: number;
  description: string;
  category: Category;
  notes?: string | null;
  createdAt: string;
  kind: EntryKind;
  sourceType: string | null;
  sourceId: string | null;
  dueDate: string | null;
  fundingCycleId: string | null;
  walletId?: string | null;
  toWalletId?: string | null;
  originalAmount?: number | null;
  originalCurrency?: string | null;
}
export interface ExpenseDraft {
  date: string;
  amount: number;
  description: string;
  category: string;
  kind?: "expense" | "receipt" | "refund";
  notes?: string | null;
  walletId?: string | null;
  originalAmount?: number | null;
  originalCurrency?: string | null;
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
  openingPaidMonths: number;
  dueDay: number;
  provider?: string | null;
  category: string;
  status: "active" | "completed" | "paused";
  notes?: string | null;
  startDate: string;
  lastPaidDate?: string | null;
  archived: boolean;
}
export interface RecurringExpense {
  id: string;
  name: string;
  amount: number;
  billingCycle:
    | "weekly"
    | "biweekly"
    | "monthly"
    | "quarterly"
    | "semiannual"
    | "yearly";
  dueDay: number;
  category: string;
  isActive: boolean;
  notes?: string | null;
  lastPaidDate?: string | null;
  startDate: string;
  legacyPaidThrough: string | null;
  archived: boolean;
}
export interface Gameya {
  id: string;
  name: string;
  monthlyShare: number;
  totalMonths: number;
  paidMonths: number;
  openingPaidMonths: number;
  payoutMonth: number;
  payoutAmount: number;
  isReceived: boolean;
  isActive: boolean;
  startDate: string;
  lastPaidDate?: string | null;
  archived: boolean;
}
export interface MonthlySettings {
  income: number;
  budget: number;
  sadqaGoal: number;
}
export interface BudgetCycle extends MonthlySettings {
  id: string;
  mode: CycleMode;
  month?: string | null;
  startDate?: string;
  endDate?: string;
  isActive: boolean;
}
export interface CycleInput extends MonthlySettings {
  mode: CycleMode;
  month?: string;
  startDate?: string;
  endDate?: string | null;
}
export interface Occurrence {
  kind: CommitmentKind;
  commitmentId: string;
  name: string;
  category: string;
  dueDate: string;
  amount: number;
  paid: boolean;
}
export interface AgendaInput {
  installments: Installment[];
  recurringExpenses: RecurringExpense[];
  gameyas: Gameya[];
}
export interface PeriodTotals extends MonthlySettings {
  spent: number;
  sadqaSpent: number;
  remaining: number;
  reserved: number;
  savingsTransfers: number;
  available: number;
  cashOut: number;
  receipts: number;
  spentToday: number;
  paceDelta: number | null;
  safeDaily: number | null;
  daysLeft: number | null;
}
export interface FinanceOverview extends AgendaInput {
  ownerId: string;
  currency: string;
  currencyLocked: boolean;
  currencyConfirmed: boolean;
  cycles: BudgetCycle[];
  activeCycle: BudgetCycle | null;
  selectedCycle: BudgetCycle | null;
  categories: CategoryRecord[];
  goals: SavingsGoal[];
  occurrences: Occurrence[];
  overdueOccurrences?: Occurrence[];
  discreetMode?: boolean;
  preferredAddMode?: "voice" | "manual";
  wallets?: WalletRecord[];
  debts?: DebtRecord[];
  reminderPreference?: ReminderPreferenceRecord | null;
  totals: PeriodTotals;
  recent: Transaction[];
  breakdown: { category: string; total: number; percent: number }[];
  pacing: { day: string; remaining: number | null; ideal: number }[];
}
export interface LedgerQuery {
  cycleId?: string;
  month?: string;
  from?: string;
  to?: string;
  category?: string;
  search?: string;
  cursor?: string;
  kind?: EntryKind;
  sort?: "newest" | "oldest" | "highest" | "lowest";
  limit?: number;
}
export interface LedgerPage {
  items: Transaction[];
  nextCursor: string | null;
  totalCount: number;
  totalAmount: number;
  totalsByKind?: {
    spent: number;
    receipts: number;
    transfers: number;
    refunds: number;
  };
}
export interface MonthlyRecord extends MonthlySettings {
  month: string;
  monthNameAr: string;
  monthNameEn: string;
  totalSpent: number;
  cashOut: number;
  receipts: number;
  transfers: number;
  gameyaPaid?: number;
  gameyaReceived?: number;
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
    allTimeGameyaPaid?: number;
    allTimeGameyaReceived?: number;
    allTimeGameyaNet?: number;
    totalMonthsCount: number;
    avgMonthlySpend: number;
    totalTransactions: number;
  };
  months: MonthlyRecord[];
  allCategories: Record<string, number>;
}

export function monthKey(date: Date | string): string {
  return typeof date === "string" && /^\d{4}-\d\d-\d\d$/.test(date)
    ? date.slice(0, 7)
    : new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Africa/Cairo",
        year: "numeric",
        month: "2-digit",
      }).format(new Date(date));
}
export function currentMonthKey() {
  return monthKey(new Date());
}
export function monthLabel(key: string, locale = "en") {
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(key + "-01T12:00:00Z"));
}
export function formatAmount(value: number, language = "en") {
  return new Intl.NumberFormat(language === "ar-eg" ? "ar-EG" : "en-EG", {
    maximumFractionDigits: 2,
  }).format(value);
}
export function formatEGP(value: number) {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
  }).format(value);
}
export function formatDate(value: string, language = "en") {
  return new Intl.DateTimeFormat(language === "ar-eg" ? "ar-EG" : "en-GB", {
    timeZone: "Africa/Cairo",
    dateStyle: "short",
  }).format(new Date(value));
}
export function emptyMonthlySettings(): MonthlySettings {
  return { income: 0, budget: 0, sadqaGoal: 0 };
}
export function makeId() {
  return crypto.randomUUID();
}
