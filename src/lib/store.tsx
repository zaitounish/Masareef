"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { useSession } from "next-auth/react";
import {
  AppState,
  BudgetCycle,
  Category,
  CycleMode,
  MonthlySettings,
  SavingsGoal,
  Installment,
  RecurringExpense,
  Gameya,
  Transaction,
  currentMonthKey,
  emptyMonthlySettings,
  monthKey,
} from "./types";
import {
  getTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  getMonthlySettings,
  upsertMonthlySettings,
  getGoals,
  createGoal,
  updateGoal,
  deleteGoal,
  getGroqKey,
  updateGroqKey,
  getGeminiKey,
  updateGeminiKey,
  getCategories,
  getCurrency,
  updateCurrency,
  updateUserDisplayName,
  updateUserImage,
  getBudgetCycles,
  createBudgetCycle,
  updateBudgetCycle,
  setActiveCycle,
  migrateLegacySettings,
  getInstallments,
  createInstallment as apiCreateInstallment,
  payInstallment as apiPayInstallment,
  deleteInstallment as apiDeleteInstallment,
  getRecurringExpenses,
  createRecurringExpense as apiCreateRecurringExpense,
  payRecurringExpense as apiPayRecurringExpense,
  deleteRecurringExpense as apiDeleteRecurringExpense,
  getGameyas,
  createGameya as apiCreateGameya,
  payGameyaShare as apiPayGameyaShare,
  deleteGameya as apiDeleteGameya,
  getUserLanguage,
  updateUserLanguage,
} from "./actions";

const STORAGE_KEY = "masareef-store-v1";
const MIGRATED_KEY = "masareef-migrated-v1";
const MIGRATED_SIGS_KEY = "masareef-migrated-sigs";

function safeGetItem(key: string): string | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    // If quota is exceeded, try to free space by pruning legacy/non-essential cache
    try {
      localStorage.removeItem(MIGRATED_SIGS_KEY);
      localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Storage quota hard-limit reached; silently fail without throwing QuotaExceededError
      return false;
    }
  }
}

function safeRemoveItem(key: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.removeItem(key);
    }
  } catch {}
}

function toast(message: string, type: "error" | "success" = "error") {
  document.dispatchEvent(new CustomEvent("toast", { detail: { message, type } }));
}

function txSig(t: { date: string; amount: number; description: string; category: string }) {
  return `${t.date}|${t.amount}|${t.description}|${t.category}`;
}

function goalSig(g: { title: string; targetAmount: number }) {
  return `${g.title}|${g.targetAmount}`;
}

async function runWithRetry<T>(fn: () => Promise<T>, failMsg: string): Promise<T | null> {
  try {
    return await fn();
  } catch (firstErr) {
    console.error("Action failed, retrying once:", firstErr);
    await new Promise((r) => setTimeout(r, 800));
    try {
      return await fn();
    } catch (err) {
      console.error(failMsg, err);
      toast(failMsg);
      return null;
    }
  }
}

function unwrap<T>(result: PromiseSettledResult<T>): T {
  if (result.status !== "fulfilled") throw result.reason;
  return result.value;
}

const initialState: AppState = {
  transactions: [],
  goals: [],
  installments: [],
  recurringExpenses: [],
  gameyas: [],
  monthlySettings: {},
  cycles: [],
  preferredMode: "monthly",
  groqKey: "",
  geminiKey: "",
  currency: "EGP",
  language: "ar-eg",
  categories: [] as Category[],
};

type Action =
  | { type: "LOADED"; state: AppState }
  | { type: "ADD_TRANSACTION"; transaction: Transaction }
  | { type: "UPDATE_TRANSACTION"; id: string; patch: Partial<Transaction> }
  | { type: "DELETE_TRANSACTION"; id: string }
  | { type: "RESTORE_TRANSACTION"; transaction: Transaction; index: number }
  | { type: "SET_MONTHLY_SETTINGS"; month: string; settings: MonthlySettings }
  | { type: "ADD_GOAL"; goal: SavingsGoal }
  | { type: "UPDATE_GOAL"; id: string; patch: Partial<SavingsGoal> }
  | { type: "DELETE_GOAL"; id: string }
  | { type: "RESTORE_GOAL"; goal: SavingsGoal; index: number }
  | { type: "SET_GROQ_KEY"; key: string }
  | { type: "SET_GEMINI_KEY"; key: string }
  | { type: "SET_CURRENCY"; currency: string }
  | { type: "SET_CATEGORIES"; categories: Category[] }
  | { type: "SET_CYCLES"; cycles: BudgetCycle[] }
  | { type: "ADD_CYCLE"; cycle: BudgetCycle }
  | { type: "UPDATE_CYCLE"; id: string; patch: Partial<BudgetCycle> }
  | { type: "SET_PREFERRED_MODE"; mode: CycleMode }
  | { type: "SET_INSTALLMENTS"; installments: Installment[] }
  | { type: "ADD_INSTALLMENT"; installment: Installment }
  | { type: "UPDATE_INSTALLMENT"; id: string; patch: Partial<Installment> }
  | { type: "DELETE_INSTALLMENT"; id: string }
  | { type: "SET_RECURRING_EXPENSES"; recurringExpenses: RecurringExpense[] }
  | { type: "ADD_RECURRING_EXPENSE"; recurringExpense: RecurringExpense }
  | { type: "UPDATE_RECURRING_EXPENSE"; id: string; patch: Partial<RecurringExpense> }
  | { type: "DELETE_RECURRING_EXPENSE"; id: string }
  | { type: "SET_GAMEYAS"; gameyas: Gameya[] }
  | { type: "ADD_GAMEYA"; gameya: Gameya }
  | { type: "UPDATE_GAMEYA"; id: string; patch: Partial<Gameya> }
  | { type: "DELETE_GAMEYA"; id: string }
  | { type: "SET_LANGUAGE"; language: string };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "LOADED":
      return {
        ...initialState,
        ...action.state,
        monthlySettings: action.state.monthlySettings ?? {},
        goals: action.state.goals ?? [],
        transactions: action.state.transactions ?? [],
        installments: action.state.installments ?? [],
        recurringExpenses: action.state.recurringExpenses ?? [],
        gameyas: action.state.gameyas ?? [],
        language: action.state.language ?? "ar-eg",
      };
    case "ADD_TRANSACTION":
      return { ...state, transactions: [action.transaction, ...state.transactions] };
    case "UPDATE_TRANSACTION":
      return {
        ...state,
        transactions: state.transactions.map((t) =>
          t.id === action.id ? { ...t, ...action.patch } : t
        ),
      };
    case "DELETE_TRANSACTION":
      return {
        ...state,
        transactions: state.transactions.filter((t) => t.id !== action.id),
      };
    case "RESTORE_TRANSACTION": {
      const txs = [...state.transactions];
      txs.splice(Math.min(action.index, txs.length), 0, action.transaction);
      return { ...state, transactions: txs };
    }
    case "SET_MONTHLY_SETTINGS":
      return {
        ...state,
        monthlySettings: { ...state.monthlySettings, [action.month]: action.settings },
      };
    case "ADD_GOAL":
      return { ...state, goals: [...state.goals, action.goal] };
    case "UPDATE_GOAL":
      return {
        ...state,
        goals: state.goals.map((g) =>
          g.id === action.id ? { ...g, ...action.patch } : g
        ),
      };
    case "DELETE_GOAL":
      return { ...state, goals: state.goals.filter((g) => g.id !== action.id) };
    case "RESTORE_GOAL": {
      const goals = [...state.goals];
      goals.splice(Math.min(action.index, goals.length), 0, action.goal);
      return { ...state, goals };
    }
    case "SET_GROQ_KEY":
      return { ...state, groqKey: action.key };
    case "SET_GEMINI_KEY":
      return { ...state, geminiKey: action.key };
    case "SET_CURRENCY":
      return { ...state, currency: action.currency };
    case "SET_CATEGORIES":
      return { ...state, categories: action.categories };
    case "SET_CYCLES":
      return { ...state, cycles: action.cycles };
    case "ADD_CYCLE":
      return { ...state, cycles: [action.cycle, ...state.cycles] };
    case "UPDATE_CYCLE":
      return {
        ...state,
        cycles: state.cycles.map((c) =>
          c.id === action.id ? { ...c, ...action.patch } : c
        ),
      };
    case "SET_PREFERRED_MODE":
      return { ...state, preferredMode: action.mode };
    case "SET_INSTALLMENTS":
      return { ...state, installments: action.installments };
    case "ADD_INSTALLMENT":
      return { ...state, installments: [action.installment, ...state.installments] };
    case "UPDATE_INSTALLMENT":
      return {
        ...state,
        installments: state.installments.map((i) =>
          i.id === action.id ? { ...i, ...action.patch } : i
        ),
      };
    case "DELETE_INSTALLMENT":
      return {
        ...state,
        installments: state.installments.filter((i) => i.id !== action.id),
      };
    case "SET_RECURRING_EXPENSES":
      return { ...state, recurringExpenses: action.recurringExpenses };
    case "ADD_RECURRING_EXPENSE":
      return { ...state, recurringExpenses: [action.recurringExpense, ...state.recurringExpenses] };
    case "UPDATE_RECURRING_EXPENSE":
      return {
        ...state,
        recurringExpenses: state.recurringExpenses.map((r) =>
          r.id === action.id ? { ...r, ...action.patch } : r
        ),
      };
    case "DELETE_RECURRING_EXPENSE":
      return {
        ...state,
        recurringExpenses: state.recurringExpenses.filter((r) => r.id !== action.id),
      };
    case "SET_GAMEYAS":
      return { ...state, gameyas: action.gameyas };
    case "ADD_GAMEYA":
      return { ...state, gameyas: [action.gameya, ...state.gameyas] };
    case "UPDATE_GAMEYA":
      return {
        ...state,
        gameyas: state.gameyas.map((g) =>
          g.id === action.id ? { ...g, ...action.patch } : g
        ),
      };
    case "DELETE_GAMEYA":
      return {
        ...state,
        gameyas: state.gameyas.filter((g) => g.id !== action.id),
      };
    case "SET_LANGUAGE":
      return { ...state, language: action.language };
    default:
      return state;
  }
}

export interface StoreApi {
  state: AppState;
  loaded: boolean;
  addTransaction: (tx: {
    date: string;
    amount: number;
    description: string;
    category: Category;
  }) => Promise<Transaction | null>;
  addBatchTransactions: (items: Array<{
    date: string;
    amount: number;
    description: string;
    category: Category;
  }>) => Promise<Transaction[] | null>;
  updateTransaction: (id: string, patch: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  setMonthlySettings: (month: string, settings: MonthlySettings) => Promise<void>;
  addGoal: (goal: { title: string; targetAmount: number; targetDate?: string }) => Promise<SavingsGoal | null>;
  updateGoal: (id: string, patch: Partial<SavingsGoal>) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  setGroqKey: (key: string) => Promise<void>;
  setGeminiKey: (key: string) => Promise<void>;
  setCurrency: (currency: string) => Promise<void>;
  setCategories: (categories: Category[]) => void;
  updateUserDisplayName: (name: string) => Promise<void>;
  updateUserImage: (image: string) => Promise<void>;
  // Cycles
  setPreferredMode: (mode: CycleMode) => Promise<void>;
  createCycle: (data: {
    mode: CycleMode;
    month?: string;
    startDate?: string;
    endDate?: string;
    income: number;
    budget: number;
    sadqaGoal: number;
  }) => Promise<BudgetCycle | null>;
  updateCycle: (id: string, patch: { income?: number; budget?: number; sadqaGoal?: number; endDate?: string; isActive?: boolean }) => Promise<void>;
  setActiveCycle: (id: string) => Promise<void>;
  migrateLegacySettings: () => Promise<void>;
  // Commitments & Language
  createInstallment: (data: {
    name: string;
    totalAmount: number;
    monthlyAmount: number;
    totalMonths: number;
    dueDay?: number;
    provider?: string;
    category?: string;
    notes?: string;
  }) => Promise<Installment | null>;
  payInstallment: (id: string) => Promise<boolean>;
  deleteInstallment: (id: string) => Promise<void>;
  createRecurringExpense: (data: {
    name: string;
    amount: number;
    billingCycle?: string;
    dueDay?: number;
    category?: string;
    notes?: string;
  }) => Promise<RecurringExpense | null>;
  payRecurringExpense: (id: string) => Promise<boolean>;
  deleteRecurringExpense: (id: string) => Promise<void>;
  createGameya: (data: {
    name: string;
    monthlyShare: number;
    totalMonths: number;
    payoutMonth: number;
    payoutAmount: number;
  }) => Promise<Gameya | null>;
  payGameyaShare: (id: string) => Promise<boolean>;
  deleteGameya: (id: string) => Promise<void>;
  setLanguage: (lang: string) => Promise<void>;
}

const StoreContext = createContext<StoreApi | null>(null);

async function recoverLocalOnly(serverTxs: Transaction[], serverGoals: SavingsGoal[]): Promise<{ transactions: Transaction[]; goals: SavingsGoal[] }> {
  let outTxs = serverTxs;
  let outGoals = serverGoals;
  try {
    if (safeGetItem(MIGRATED_KEY)) {
      return { transactions: outTxs, goals: outGoals };
    }
    const raw = safeGetItem(STORAGE_KEY);
    if (!raw) {
      safeSetItem(MIGRATED_KEY, "1");
      return { transactions: outTxs, goals: outGoals };
    }
    const parsed = JSON.parse(raw);
    const doneSigs = new Set<string>(
      (() => { try { return JSON.parse(safeGetItem(MIGRATED_SIGS_KEY) ?? "[]"); } catch { return []; } })()
    );
    const serverTxSigs = new Set(serverTxs.map(txSig));
    const serverGoalSigs = new Set(serverGoals.map(goalSig));
    const localTxs: Transaction[] = Array.isArray(parsed?.transactions) ? parsed.transactions : [];
    const localGoals: SavingsGoal[] = Array.isArray(parsed?.goals) ? parsed.goals : [];
    let failed = false;
    let recoveredCount = 0;

    for (const t of localTxs) {
      if (!t || typeof t.date !== "string" || !Number.isFinite(Number(t.amount))) continue;
      const sig = txSig(t);
      if (doneSigs.has(sig) || serverTxSigs.has(sig)) continue;
      try {
        const created = await createTransaction({
          date: t.date,
          amount: Number(t.amount),
          description: t.description ?? "",
          category: t.category,
        });
        outTxs = [...outTxs, created];
        doneSigs.add(sig);
        recoveredCount++;
      } catch {
        failed = true;
        break;
      }
    }

    for (const g of localGoals) {
      if (!g || typeof g.title !== "string" || !Number.isFinite(Number(g.targetAmount))) continue;
      const sig = goalSig(g);
      if (doneSigs.has(sig) || serverGoalSigs.has(sig)) continue;
      try {
        const created = await createGoal({
          title: g.title,
          targetAmount: Number(g.targetAmount),
          targetDate: g.targetDate,
        });
        outGoals = [...outGoals, created];
        doneSigs.add(sig);
        recoveredCount++;
      } catch {
        failed = true;
        break;
      }
    }

    safeSetItem(MIGRATED_SIGS_KEY, JSON.stringify(Array.from(doneSigs)));
    if (!failed) {
      safeSetItem(MIGRATED_KEY, "1");
      safeRemoveItem(STORAGE_KEY);
      if (recoveredCount > 0) toast(`Recovered ${recoveredCount} offline item(s) to your account`, "success");
    }
  } catch (err) {
    console.warn("Recovery merge skipped:", err);
  }
  return { transactions: outTxs, goals: outGoals };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [loaded, setLoaded] = useState(false);
  const { data: session, status } = useSession();
  const loadedForUser = useRef<string | null>(null);
  const hasSyncedOnce = useRef(false);
  const loadSeq = useRef(0);

  // Load data from server once the session has resolved and is authenticated
  useEffect(() => {
    if (status !== "authenticated") {
      loadedForUser.current = null;
      return;
    }
    const userId = session?.user?.id;
    if (!userId || loadedForUser.current === userId) return;
    loadedForUser.current = userId;
    const myRun = ++loadSeq.current;

    async function load() {
      const [
        txsResult,
        goalsResult,
        groqKeyResult,
        geminiKeyResult,
        currencyResult,
        categoriesResult,
        installmentsResult,
        recurringResult,
        gameyasResult,
        languageResult,
      ] = await Promise.allSettled([
        getTransactions(),
        getGoals(),
        getGroqKey(),
        getGeminiKey(),
        getCurrency(),
        getCategories(),
        getInstallments(),
        getRecurringExpenses(),
        getGameyas(),
        getUserLanguage(),
      ]);

      if (loadSeq.current !== myRun) return;

      const rejected = [txsResult, goalsResult, groqKeyResult, geminiKeyResult, currencyResult, categoriesResult].filter(
        (r) => r.status === "rejected"
      );
      if (rejected.length > 0) {
        // Never wipe visible data because a fetch failed — keep current state.
        const unauthorized = rejected.some(
          (r) => r.status === "rejected" && String((r.reason as Error)?.message ?? "").includes("Unauthorized")
        );
        toast(
          unauthorized
            ? "Session expired — please sign in again"
            : "Sync failed — keeping your current data"
        );
        setLoaded(true);
        return;
      }

      const transactions = unwrap(txsResult);
      const goalsList = unwrap(goalsResult);
      const groqKeyValue = unwrap(groqKeyResult);
      const geminiKeyValue = unwrap(geminiKeyResult);
      const currencyValue = unwrap(currencyResult);
      const installmentsValue = installmentsResult.status === "fulfilled" ? installmentsResult.value : [];
      const recurringValue = recurringResult.status === "fulfilled" ? recurringResult.value : [];
      const gameyasValue = gameyasResult.status === "fulfilled" ? gameyasResult.value : [];
      const languageValue = languageResult.status === "fulfilled" ? languageResult.value : "ar-eg";

      // One-time rescue of items stranded locally by earlier sync failures
      const recovered = await recoverLocalOnly(transactions, goalsList);
      if (loadSeq.current !== myRun) return;

      // Fetch monthly settings for all months we have transactions in
      const monthSet = new Set<string>();
      for (const tx of recovered.transactions) {
        monthSet.add(monthKey(tx.date));
      }
      monthSet.add(monthKey(new Date()));

      const settingsMap: Record<string, MonthlySettings> = {};
      const monthFetches = await Promise.allSettled(
        Array.from(monthSet).map(async (m) => {
          try {
            const s = await getMonthlySettings(m);
            return { month: m, settings: s };
          } catch {
            return { month: m, settings: null };
          }
        })
      );
      if (loadSeq.current !== myRun) return;

      for (const result of monthFetches) {
        if (
          result.status === "fulfilled" &&
          result.value.settings &&
          !Array.isArray(result.value.settings)
        ) {
          const s = result.value.settings;
          settingsMap[result.value.month] = {
            income: s.income,
            budget: s.budget,
            sadqaGoal: s.sadqaGoal,
          };
        } else if (result.status === "fulfilled") {
          settingsMap[result.value.month] = emptyMonthlySettings();
        }
      }

      // Fetch budget cycles
      const cyclesResult = await getBudgetCycles();
      if (loadSeq.current !== myRun) return;

      // Migrate legacy monthly settings if no cycles exist
      if (cyclesResult.length === 0 && Object.keys(settingsMap).length > 0) {
        const migrateResult = await migrateLegacySettings();
        if (loadSeq.current !== myRun) return;
        // Re-fetch after migration
        const refreshedCycles = await getBudgetCycles();
        if (loadSeq.current !== myRun) return;
        cyclesResult.push(...refreshedCycles);
      }

      hasSyncedOnce.current = true;
      dispatch({
        type: "LOADED",
        state: {
          transactions: recovered.transactions,
          goals: recovered.goals,
          installments: installmentsValue,
          recurringExpenses: recurringValue,
          gameyas: gameyasValue,
          monthlySettings: settingsMap,
          cycles: cyclesResult,
          preferredMode: "monthly",
          groqKey: groqKeyValue,
          geminiKey: geminiKeyValue,
          currency: currencyValue,
          language: languageValue,
          categories: unwrap(categoriesResult).map((c) => c.name),
        },
      });
      setLoaded(true);
    }
    load();
  }, [status, session]);

  // Persist to localStorage ONLY after at least one fully-successful server sync,
  // so failed loads can never overwrite a good backup with empty state.
  // Never persist API keys — they stay in memory/server only (XSS would steal them).
  // Bound stored transactions to latest 50 to prevent QuotaExceededError in localStorage.
  useEffect(() => {
    if (loaded && hasSyncedOnce.current) {
      try {
        const { groqKey: _groqOmitted, geminiKey: _geminiOmitted, ...safe } = state;
        void _groqOmitted;
        void _geminiOmitted;
        const trimmedSafe = {
          ...safe,
          transactions: safe.transactions.slice(0, 50),
        };
        safeSetItem(STORAGE_KEY, JSON.stringify(trimmedSafe));
      } catch {}
    }
  }, [state, loaded]);

  // Latest state for rollback snapshots inside async callbacks
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const addTransaction = useCallback(async (tx: {
    date: string;
    amount: number;
    description: string;
    category: Category;
  }): Promise<Transaction | null> => {
    const created = await runWithRetry(() => createTransaction(tx), "Failed to save expense");
    if (!created) return null;
    dispatch({ type: "ADD_TRANSACTION", transaction: created });
    return created;
  }, []);

  const addBatchTransactions = useCallback(async (items: Array<{
    date: string;
    amount: number;
    description: string;
    category: Category;
  }>): Promise<Transaction[] | null> => {
    const { bulkCreateTransactions } = await import("@/lib/actions");
    const created = await runWithRetry(() => bulkCreateTransactions(items), "Failed to save expenses");
    if (!created || created.length === 0) return null;
    for (const tx of created) {
      dispatch({ type: "ADD_TRANSACTION", transaction: tx });
    }
    return created;
  }, []);

  const updateTransactionById = useCallback(async (id: string, patch: { date?: string; amount?: number; description?: string; category?: Category }) => {
    const prev = stateRef.current.transactions.find((t) => t.id === id);
    dispatch({ type: "UPDATE_TRANSACTION", id, patch });
    const result = await runWithRetry(() => updateTransaction(id, patch), "Failed to update expense");
    if (result === null && prev) {
      dispatch({ type: "UPDATE_TRANSACTION", id, patch: prev });
    }
  }, []);

  const deleteTransactionById = useCallback(async (id: string) => {
    const index = stateRef.current.transactions.findIndex((t) => t.id === id);
    const prev = index >= 0 ? stateRef.current.transactions[index] : undefined;
    dispatch({ type: "DELETE_TRANSACTION", id });
    const result = await runWithRetry(() => deleteTransaction(id), "Failed to delete expense");
    if (result === null && prev) {
      dispatch({ type: "RESTORE_TRANSACTION", transaction: prev, index });
    }
  }, []);

  const setMonthlySettingsForMonth = useCallback(async (month: string, settings: MonthlySettings) => {
    const prev = stateRef.current.monthlySettings[month];
    dispatch({ type: "SET_MONTHLY_SETTINGS", month, settings });
    const result = await runWithRetry(
      () => upsertMonthlySettings({
        month,
        income: settings.income,
        budget: settings.budget,
        sadqaGoal: settings.sadqaGoal,
      }),
      "Failed to save settings"
    );
    if (result === null) {
      dispatch({
        type: "SET_MONTHLY_SETTINGS",
        month,
        settings: prev ?? emptyMonthlySettings(),
      });
    }
  }, []);

  const addGoalGoal = useCallback(async (goal: { title: string; targetAmount: number; targetDate?: string }): Promise<SavingsGoal | null> => {
    const created = await runWithRetry(() => createGoal(goal), "Failed to create goal");
    if (!created) return null;
    dispatch({ type: "ADD_GOAL", goal: created });
    return created;
  }, []);

  const updateGoalById = useCallback(async (id: string, patch: Partial<SavingsGoal>) => {
    const prev = stateRef.current.goals.find((g) => g.id === id);
    dispatch({ type: "UPDATE_GOAL", id, patch });
    const result = await runWithRetry(() => updateGoal(id, patch), "Failed to update goal");
    if (result === null && prev) {
      dispatch({ type: "UPDATE_GOAL", id, patch: prev });
    }
  }, []);

  const deleteGoalById = useCallback(async (id: string) => {
    const index = stateRef.current.goals.findIndex((g) => g.id === id);
    const prev = index >= 0 ? stateRef.current.goals[index] : undefined;
    dispatch({ type: "DELETE_GOAL", id });
    const result = await runWithRetry(() => deleteGoal(id), "Failed to delete goal");
    if (result === null && prev) {
      dispatch({ type: "RESTORE_GOAL", goal: prev, index });
    }
  }, []);

  const setGroqKeyVal = useCallback(async (key: string) => {
    const prev = stateRef.current.groqKey;
    dispatch({ type: "SET_GROQ_KEY", key });
    const result = await runWithRetry(() => updateGroqKey(key), "Failed to save Groq key");
    if (result === null) dispatch({ type: "SET_GROQ_KEY", key: prev });
  }, []);

  const setCurrencyVal = useCallback(async (currency: string) => {
    const prev = stateRef.current.currency;
    dispatch({ type: "SET_CURRENCY", currency });
    const result = await runWithRetry(() => updateCurrency(currency), "Failed to save currency");
    if (result === null) dispatch({ type: "SET_CURRENCY", currency: prev });
  }, []);

  const setGeminiKeyVal = useCallback(async (key: string) => {
    const prev = stateRef.current.geminiKey;
    dispatch({ type: "SET_GEMINI_KEY", key });
    const result = await runWithRetry(() => updateGeminiKey(key), "Failed to save Gemini key");
    if (result === null) dispatch({ type: "SET_GEMINI_KEY", key: prev });
  }, []);

  const updateUserDisplayNameVal = useCallback(async (name: string) => {
    const result = await runWithRetry(() => updateUserDisplayName(name), "Failed to save display name");
    if (result === null) return;
  }, []);

  const updateUserImageVal = useCallback(async (image: string) => {
    const result = await runWithRetry(() => updateUserImage(image), "Failed to save avatar");
    if (result === null) return;
  }, []);

  const setCategories = useCallback(async (categories: Category[]) => {
    dispatch({ type: "SET_CATEGORIES", categories });
  }, []);

  const setPreferredModeVal = useCallback(async (mode: CycleMode) => {
    const prev = stateRef.current.preferredMode;
    dispatch({ type: "SET_PREFERRED_MODE", mode });
    // No server action needed for preference, it's local-only
  }, []);

  const createCycleVal = useCallback(async (data: {
    mode: CycleMode;
    month?: string;
    startDate?: string;
    endDate?: string;
    income: number;
    budget: number;
    sadqaGoal: number;
  }): Promise<BudgetCycle | null> => {
    const created = await runWithRetry(() => createBudgetCycle(data), "Failed to create cycle");
    if (!created) return null;
    dispatch({ type: "ADD_CYCLE", cycle: created });
    return created;
  }, []);

  const updateCycleVal = useCallback(async (id: string, patch: { income?: number; budget?: number; sadqaGoal?: number; endDate?: string; isActive?: boolean }) => {
    const prev = stateRef.current.cycles.find((c) => c.id === id);
    dispatch({ type: "UPDATE_CYCLE", id, patch });
    const result = await runWithRetry(() => updateBudgetCycle(id, patch), "Failed to update cycle");
    if (result === null && prev) {
      dispatch({ type: "UPDATE_CYCLE", id, patch: prev });
    }
  }, []);

  const setActiveCycleVal = useCallback(async (id: string) => {
    const cycle = stateRef.current.cycles.find((c) => c.id === id);
    if (!cycle) return;
    // Optimistically update
    dispatch({ type: "UPDATE_CYCLE", id, patch: { isActive: true } });
    // If another custom cycle was active, deactivate it
    if (cycle.mode === "custom") {
      for (const c of stateRef.current.cycles) {
        if (c.id !== id && c.mode === "custom" && c.isActive) {
          dispatch({ type: "UPDATE_CYCLE", id: c.id, patch: { isActive: false } });
        }
      }
    }
    const result = await runWithRetry(() => setActiveCycle(id), "Failed to set active cycle");
    if (result === null) {
      // Rollback
      dispatch({ type: "UPDATE_CYCLE", id, patch: { isActive: false } });
    }
  }, []);

  const migrateLegacySettingsVal = useCallback(async () => {
    await runWithRetry(() => migrateLegacySettings(), "Failed to migrate settings");
    // Re-fetch cycles
    const cycles = await getBudgetCycles();
    dispatch({ type: "SET_CYCLES", cycles });
  }, []);

  // Commitments & Language Callbacks
  const createInstallmentVal = useCallback(async (data: {
    name: string;
    totalAmount: number;
    monthlyAmount: number;
    totalMonths: number;
    dueDay?: number;
    provider?: string;
    category?: string;
    notes?: string;
  }): Promise<Installment | null> => {
    const created = await runWithRetry(() => apiCreateInstallment(data), "Failed to save installment");
    if (!created) return null;
    dispatch({ type: "ADD_INSTALLMENT", installment: created });
    toast("قسط جديد اتسجل بنجاح! 👌", "success");
    return created;
  }, []);

  const payInstallmentVal = useCallback(async (id: string): Promise<boolean> => {
    const res = await runWithRetry(() => apiPayInstallment(id), "Failed to pay installment");
    if (!res) return false;
    dispatch({ type: "UPDATE_INSTALLMENT", id, patch: res.installment });
    dispatch({ type: "ADD_TRANSACTION", transaction: res.transaction });
    toast("سددت قسط الشهر ده يا باشا! 👌", "success");
    return true;
  }, []);

  const deleteInstallmentVal = useCallback(async (id: string) => {
    const prev = stateRef.current.installments.find((i) => i.id === id);
    dispatch({ type: "DELETE_INSTALLMENT", id });
    const res = await runWithRetry(() => apiDeleteInstallment(id), "Failed to delete installment");
    if (res === null && prev) {
      dispatch({ type: "ADD_INSTALLMENT", installment: prev });
    }
  }, []);

  const createRecurringExpenseVal = useCallback(async (data: {
    name: string;
    amount: number;
    billingCycle?: string;
    dueDay?: number;
    category?: string;
    notes?: string;
  }): Promise<RecurringExpense | null> => {
    const created = await runWithRetry(() => apiCreateRecurringExpense(data), "Failed to save recurring bill");
    if (!created) return null;
    dispatch({ type: "ADD_RECURRING_EXPENSE", recurringExpense: created });
    toast("الفاتورة اتسجلت بنجاح!", "success");
    return created;
  }, []);

  const payRecurringExpenseVal = useCallback(async (id: string): Promise<boolean> => {
    const res = await runWithRetry(() => apiPayRecurringExpense(id), "Failed to pay recurring bill");
    if (!res) return false;
    dispatch({ type: "UPDATE_RECURRING_EXPENSE", id, patch: res.recurring });
    dispatch({ type: "ADD_TRANSACTION", transaction: res.transaction });
    toast("فاتورتك اتسددت واتسجلت!", "success");
    return true;
  }, []);

  const deleteRecurringExpenseVal = useCallback(async (id: string) => {
    const prev = stateRef.current.recurringExpenses.find((r) => r.id === id);
    dispatch({ type: "DELETE_RECURRING_EXPENSE", id });
    const res = await runWithRetry(() => apiDeleteRecurringExpense(id), "Failed to delete bill");
    if (res === null && prev) {
      dispatch({ type: "ADD_RECURRING_EXPENSE", recurringExpense: prev });
    }
  }, []);

  const createGameyaVal = useCallback(async (data: {
    name: string;
    monthlyShare: number;
    totalMonths: number;
    payoutMonth: number;
    payoutAmount: number;
  }): Promise<Gameya | null> => {
    const created = await runWithRetry(() => apiCreateGameya(data), "Failed to save Gam'eya");
    if (!created) return null;
    dispatch({ type: "ADD_GAMEYA", gameya: created });
    toast("الجمعية اتسجلت تمام!", "success");
    return created;
  }, []);

  const payGameyaShareVal = useCallback(async (id: string): Promise<boolean> => {
    const res = await runWithRetry(() => apiPayGameyaShare(id), "Failed to pay Gam'eya share");
    if (!res) return false;
    dispatch({ type: "UPDATE_GAMEYA", id, patch: res.gameya });
    dispatch({ type: "ADD_TRANSACTION", transaction: res.transaction });
    toast("سهم الجمعية اتدفع واتسجل!", "success");
    return true;
  }, []);

  const deleteGameyaVal = useCallback(async (id: string) => {
    const prev = stateRef.current.gameyas.find((g) => g.id === id);
    dispatch({ type: "DELETE_GAMEYA", id });
    const res = await runWithRetry(() => apiDeleteGameya(id), "Failed to delete Gam'eya");
    if (res === null && prev) {
      dispatch({ type: "ADD_GAMEYA", gameya: prev });
    }
  }, []);

  const setLanguageVal = useCallback(async (lang: string) => {
    dispatch({ type: "SET_LANGUAGE", language: lang });
    await runWithRetry(() => updateUserLanguage(lang), "Failed to save language");
  }, []);

  const api = useMemo<StoreApi>(
    () => ({
      state,
      loaded,
      addTransaction,
      addBatchTransactions,
      updateTransaction: updateTransactionById,
      deleteTransaction: deleteTransactionById,
      setMonthlySettings: setMonthlySettingsForMonth,
      addGoal: addGoalGoal,
      updateGoal: updateGoalById,
      deleteGoal: deleteGoalById,
      setGroqKey: setGroqKeyVal,
      setGeminiKey: setGeminiKeyVal,
      setCurrency: setCurrencyVal,
      setCategories,
      updateUserDisplayName: updateUserDisplayNameVal,
      updateUserImage: updateUserImageVal,
      // Cycles
      setPreferredMode: setPreferredModeVal,
      createCycle: createCycleVal,
      updateCycle: updateCycleVal,
      setActiveCycle: setActiveCycleVal,
      migrateLegacySettings: migrateLegacySettingsVal,
      // Commitments & Language
      createInstallment: createInstallmentVal,
      payInstallment: payInstallmentVal,
      deleteInstallment: deleteInstallmentVal,
      createRecurringExpense: createRecurringExpenseVal,
      payRecurringExpense: payRecurringExpenseVal,
      deleteRecurringExpense: deleteRecurringExpenseVal,
      createGameya: createGameyaVal,
      payGameyaShare: payGameyaShareVal,
      deleteGameya: deleteGameyaVal,
      setLanguage: setLanguageVal,
    }),
    [
      state,
      loaded,
      addTransaction,
      updateTransactionById,
      deleteTransactionById,
      setMonthlySettingsForMonth,
      addGoalGoal,
      updateGoalById,
      deleteGoalById,
      setGroqKeyVal,
      setCurrencyVal,
      setGeminiKeyVal,
      setCategories,
      updateUserDisplayNameVal,
      updateUserImageVal,
      setPreferredModeVal,
      createCycleVal,
      updateCycleVal,
      setActiveCycleVal,
      migrateLegacySettingsVal,
      createInstallmentVal,
      payInstallmentVal,
      deleteInstallmentVal,
      createRecurringExpenseVal,
      payRecurringExpenseVal,
      deleteRecurringExpenseVal,
      createGameyaVal,
      payGameyaShareVal,
      deleteGameyaVal,
      setLanguageVal,
    ]
  );

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error("useStore must be used within StoreProvider");
  }
  return ctx;
}

export interface MonthTotals {
  income: number;
  budget: number;
  sadqaGoal: number;
  spent: number;
  sadqaSpent: number;
  remaining: number;
}

export function useMonthTotals(month: string): MonthTotals {
  const { state } = useStore();
  return useMemo(() => {
    const settings = state.monthlySettings[month] ?? emptyMonthlySettings();
    const monthTxs = state.transactions.filter((t) => monthKey(t.date) === month);
    const sadqaSpent = monthTxs
      .filter((t) => t.category === "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const spent = monthTxs
      .filter((t) => t.category !== "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    return {
      income: settings.income,
      budget: settings.budget || settings.income,
      sadqaGoal: settings.sadqaGoal,
      spent,
      sadqaSpent,
      remaining: (settings.budget || settings.income) - spent,
    };
  }, [state, month]);
}

export function useTransactionsForMonth(month: string): Transaction[] {
  const { state } = useStore();
  return useMemo(
    () =>
      state.transactions
        .filter((t) => monthKey(t.date) === month)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [state.transactions, month]
  );
}

export function useCategoryBreakdown(month: string): {
  category: Category;
  total: number;
  percent: number;
}[] {
  const { state } = useStore();
  return useMemo(() => {
    const monthTxs = state.transactions.filter((t) => monthKey(t.date) === month);
    const total = monthTxs.reduce((s, t) => s + t.amount, 0);
    const per = new Map<Category, number>();
    for (const tx of monthTxs) {
      per.set(tx.category, (per.get(tx.category) ?? 0) + tx.amount);
    }
    return Array.from(per.entries())
      .map(([category, value]) => ({
        category,
        total: value,
        percent: total > 0 ? Math.round((value / total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [state.transactions, month]);
}

export interface PacingPoint {
  day: string;
  ideal: number;
  remaining: number | null;
}

export interface PacingData {
  points: PacingPoint[];
  budget: number;
  spentSoFar: number;
  daysElapsed: number;
  daysInMonth: number;
  paceDelta: number | null;
  safeDailySpend: number | null;
}

/**
 * Budget pacing compares actual remaining budget against a straight-line
 * "ideal" burn-down from full budget to zero across the month.
 *
 * - Past months show the whole month; the current month stops at today;
 *   future months only render the ideal line.
 * - paceDelta > 0 means you have spent less than the ideal pace so far
 *   (money left over); < 0 means you are burning faster than planned.
 * - safeDailySpend is what you can spend per remaining day (today included)
 *   to land exactly on budget.
 */
export function usePacingData(month: string): PacingData {
  const { state } = useStore();
  return useMemo(() => {
    const empty: PacingData = {
      points: [],
      budget: 0,
      spentSoFar: 0,
      daysElapsed: 0,
      daysInMonth: 0,
      paceDelta: null,
      safeDailySpend: null,
    };
    const settings = state.monthlySettings[month] ?? emptyMonthlySettings();
    const budget = settings.budget || settings.income;
    if (!budget) return empty;

    const daysInMonth = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)),
      0
    ).getDate();

    const nowKey = currentMonthKey();
    const isPast = month < nowKey;
    const isFuture = month > nowKey;
    const today = new Date().getDate();
    const daysElapsed = isPast ? daysInMonth : isFuture ? 0 : today;

    const dailySpend = new Map<number, number>();
    for (const tx of state.transactions) {
      if (monthKey(tx.date) !== month) continue;
      if (tx.category === "Sadqa") continue;
      const day = Math.min(daysInMonth, Math.max(1, Number(tx.date.slice(8, 10))));
      dailySpend.set(day, (dailySpend.get(day) ?? 0) + tx.amount);
    }

    // Cumulative spend at the end of each day
    const cumByDay: number[] = new Array(daysInMonth + 1).fill(0);
    for (let day = 1; day <= daysInMonth; day++) {
      cumByDay[day] = cumByDay[day - 1] + (dailySpend.get(day) ?? 0);
    }
    const spentSoFar = cumByDay[daysElapsed];

    const points: PacingPoint[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const ideal = Math.max(0, Math.round(budget * (1 - day / daysInMonth)));
      points.push({
        day: String(day),
        ideal,
        remaining:
          day <= daysElapsed
            ? Math.max(0, Math.round(budget - cumByDay[day]))
            : null,
      });
    }

    if (isFuture || !daysElapsed) {
      return { ...empty, points, budget, daysInMonth };
    }

    const idealSpentSoFar = (budget / daysInMonth) * daysElapsed;
    const daysLeft = isPast ? 0 : daysInMonth - today + 1;
    return {
      points,
      budget,
      spentSoFar,
      daysElapsed,
      daysInMonth,
      paceDelta: Math.round(idealSpentSoFar - spentSoFar),
      safeDailySpend:
        daysLeft > 0 ? Math.round(Math.max(0, budget - spentSoFar) / daysLeft) : null,
    };
  }, [state.transactions, state.monthlySettings, month]);
}

export function useDailyTrends(month: string) {
  const { state } = useStore();
  return useMemo(() => {
    const monthTxs = state.transactions
      .filter((t) => monthKey(t.date) === month)
      .filter((t) => t.category !== "Sadqa");
    const byDay = new Map<string, number>();
    for (const tx of monthTxs) {
      const d = tx.date.slice(8, 10);
      byDay.set(d, (byDay.get(d) ?? 0) + tx.amount);
    }
    const daysInMonth = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)),
      0
    ).getDate();
    const points = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const key = String(day).padStart(2, "0");
      points.push({ day: String(day), spent: byDay.get(key) ?? 0 });
    }
    return points;
  }, [state.transactions, month]);
}

export interface DashboardData {
  totals: MonthTotals;
  breakdown: { category: Category; total: number; percent: number }[];
  pacing: PacingData;
  trends: { day: string; spent: number }[];
}

export function useDashboardData(month: string): DashboardData {
  const { state } = useStore();
  return useMemo(() => {
    const settings = state.monthlySettings[month] ?? emptyMonthlySettings();
    const budget = settings.budget || settings.income;
    const daysInMonth = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)),
      0
    ).getDate();
    const nowKey = currentMonthKey();
    const isPast = month < nowKey;
    const isFuture = month > nowKey;
    const today = new Date().getDate();
    const daysElapsed = isPast ? daysInMonth : isFuture ? 0 : today;

    // Single pass through transactions for the month
    const monthTxs: Transaction[] = [];
    const dailySpend = new Map<number, number>();
    const byDay = new Map<string, number>();
    const perCategory = new Map<Category, number>();

    for (const tx of state.transactions) {
      if (monthKey(tx.date) !== month) continue;
      monthTxs.push(tx);

      // For category breakdown (keep Sadqa visible)
      perCategory.set(tx.category, (perCategory.get(tx.category) ?? 0) + tx.amount);

      // For pacing & trends (exclude Sadqa)
      if (tx.category !== "Sadqa") {
        const day = Math.min(daysInMonth, Math.max(1, Number(tx.date.slice(8, 10))));
        dailySpend.set(day, (dailySpend.get(day) ?? 0) + tx.amount);
        const d = tx.date.slice(8, 10);
        byDay.set(d, (byDay.get(d) ?? 0) + tx.amount);
      }
    }

    const sadqaSpent = monthTxs
      .filter((t) => t.category === "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const spent = monthTxs
      .filter((t) => t.category !== "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const totalByCategory = Array.from(perCategory.entries()).reduce((s, [, v]) => s + v, 0);
    const breakdown = Array.from(perCategory.entries())
      .map(([category, value]) => ({
        category,
        total: value,
        percent: totalByCategory > 0 ? Math.round((value / totalByCategory) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    // Cumulative spend for pacing
    const cumByDay: number[] = new Array(daysInMonth + 1).fill(0);
    for (let day = 1; day <= daysInMonth; day++) {
      cumByDay[day] = cumByDay[day - 1] + (dailySpend.get(day) ?? 0);
    }
    const spentSoFar = cumByDay[daysElapsed];

    const pacingPoints: PacingPoint[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const ideal = Math.max(0, Math.round(budget * (1 - day / daysInMonth)));
      pacingPoints.push({
        day: String(day),
        ideal,
        remaining:
          day <= daysElapsed
            ? Math.max(0, Math.round(budget - cumByDay[day]))
            : null,
      });
    }

    let pacing: PacingData = {
      points: pacingPoints,
      budget,
      spentSoFar,
      daysElapsed,
      daysInMonth,
      paceDelta: null,
      safeDailySpend: null,
    };
    if (!isFuture && daysElapsed > 0) {
      const idealSpentSoFar = (budget / daysInMonth) * daysElapsed;
      const daysLeft = isPast ? 0 : daysInMonth - today + 1;
      pacing = {
        ...pacing,
        paceDelta: Math.round(idealSpentSoFar - spentSoFar),
        safeDailySpend: daysLeft > 0 ? Math.round(Math.max(0, budget - spentSoFar) / daysLeft) : null,
      };
    }

    const trends = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const key = String(day).padStart(2, "0");
      trends.push({ day: String(day), spent: byDay.get(key) ?? 0 });
    }

    return {
      totals: {
        income: settings.income,
        budget: budget,
        sadqaGoal: settings.sadqaGoal,
        spent,
        sadqaSpent,
        remaining: budget - spent,
      },
      breakdown,
      pacing,
      trends,
    };
  }, [state.transactions, state.monthlySettings, month]);
}

// ============================
// Cycle-aware hooks
// ============================

export function useCycles(): BudgetCycle[] {
  const { state } = useStore();
  return state.cycles;
}

export function usePreferredMode(): CycleMode {
  const { state } = useStore();
  return state.preferredMode;
}

export function useActiveCycle(): BudgetCycle | null {
  const { state } = useStore();
  const now = new Date();
  
  // First check for ANY cycle explicitly active
  const explicitlyActive = state.cycles.find((c) => c.isActive);
  if (explicitlyActive) return explicitlyActive;
  
  // For monthly mode, find cycle matching current month
  const currentMonth = monthKey(now);
  const monthlyCycle = state.cycles.find((c) => c.mode === "monthly" && c.month === currentMonth);
  if (monthlyCycle) return monthlyCycle;
  
  // Fallback: most recent monthly cycle
  const monthlyCycles = state.cycles.filter((c) => c.mode === "monthly").sort((a, b) => (b.month ?? "").localeCompare(a.month ?? ""));
  if (monthlyCycles[0]) return monthlyCycles[0];

  return state.cycles[0] ?? null;
}

export function useCycle(cycleId: string): BudgetCycle | undefined {
  const { state } = useStore();
  return state.cycles.find((c) => c.id === cycleId);
}

function getCycleDateRange(cycle: BudgetCycle): { start: Date; end: Date | null } {
  if (cycle.mode === "monthly" && cycle.month) {
    const [year, month] = cycle.month.split("-").map(Number);
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 0, 23, 59, 59, 999);
    return { start, end };
  }
  if (cycle.mode === "custom" && cycle.startDate) {
    const start = new Date(cycle.startDate);
    const end = cycle.endDate ? new Date(cycle.endDate) : null;
    return { start, end };
  }
  return { start: new Date(), end: null };
}

function getCycleDayMetrics(cycle: BudgetCycle) {
  const { start, end } = getCycleDateRange(cycle);
  const cycleEnd = end ?? new Date();
  let daysInPeriod: number;
  if (cycle.mode === "monthly" && cycle.month) {
    const [year, month] = cycle.month.split("-").map(Number);
    daysInPeriod = new Date(year, month, 0).getDate();
  } else {
    daysInPeriod = Math.max(1, Math.round((cycleEnd.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  }
  const now = new Date();
  const isPast = now > cycleEnd;
  let daysElapsed: number;
  if (isPast) {
    daysElapsed = daysInPeriod;
  } else if (cycle.mode === "monthly" && cycle.month && monthKey(now) === cycle.month) {
    daysElapsed = Math.min(daysInPeriod, Math.max(1, now.getDate()));
  } else {
    daysElapsed = Math.min(daysInPeriod, Math.max(1, Math.ceil((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))));
  }
  return { start, end: cycleEnd, daysInPeriod, daysElapsed, isPast };
}

function isTransactionInCycle(txDate: string, cycle: BudgetCycle): boolean {
  const { start, end } = getCycleDateRange(cycle);
  const tx = new Date(txDate);
  if (tx < start) return false;
  if (end && tx > end) return false;
  return true;
}

export interface CycleTotals {
  income: number;
  budget: number;
  sadqaGoal: number;
  spent: number;
  sadqaSpent: number;
  remaining: number;
  cycle: BudgetCycle;
}

export function useCycleTotals(cycleId: string): CycleTotals {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    if (!cycle) {
      return { income: 0, budget: 0, sadqaGoal: 0, spent: 0, sadqaSpent: 0, remaining: 0, cycle: null as unknown as BudgetCycle };
    }
    const cycleTxs = state.transactions.filter((t) => isTransactionInCycle(t.date, cycle));
    const sadqaSpent = cycleTxs
      .filter((t) => t.category === "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const spent = cycleTxs
      .filter((t) => t.category !== "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    return {
      income: cycle.income,
      budget: cycle.budget || cycle.income,
      sadqaGoal: cycle.sadqaGoal,
      spent,
      sadqaSpent,
      remaining: (cycle.budget || cycle.income) - spent,
      cycle,
    };
  }, [state.transactions, state.cycles, cycleId]);
}

export function useCycleTransactions(cycleId: string): Transaction[] {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    if (!cycle) return [];
    return state.transactions
      .filter((t) => isTransactionInCycle(t.date, cycle))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [state.transactions, state.cycles, cycleId]);
}

export function useCycleCategoryBreakdown(cycleId: string): { category: Category; total: number; percent: number }[] {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    if (!cycle) return [];
    const cycleTxs = state.transactions.filter((t) => isTransactionInCycle(t.date, cycle));
    const total = cycleTxs.reduce((s, t) => s + t.amount, 0);
    const per = new Map<Category, number>();
    for (const tx of cycleTxs) {
      per.set(tx.category, (per.get(tx.category) ?? 0) + tx.amount);
    }
    return Array.from(per.entries())
      .map(([category, value]) => ({
        category,
        total: value,
        percent: total > 0 ? Math.round((value / total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [state.transactions, state.cycles, cycleId]);
}

export function useCyclePacingData(cycleId: string): PacingData {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    const empty: PacingData = {
      points: [],
      budget: 0,
      spentSoFar: 0,
      daysElapsed: 0,
      daysInMonth: 0,
      paceDelta: null,
      safeDailySpend: null,
    };
    if (!cycle) return empty;
    
    const budget = cycle.budget || cycle.income;
    if (!budget) return empty;

    const { start, daysInPeriod, daysElapsed, isPast } = getCycleDayMetrics(cycle);

    const dailySpend = new Map<number, number>();
    for (const tx of state.transactions) {
      if (!isTransactionInCycle(tx.date, cycle)) continue;
      if (tx.category === "Sadqa") continue;
      const day = Math.min(daysInPeriod, Math.max(1, Math.ceil((new Date(tx.date).getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1));
      dailySpend.set(day, (dailySpend.get(day) ?? 0) + tx.amount);
    }

    const cumByDay: number[] = new Array(daysInPeriod + 1).fill(0);
    for (let day = 1; day <= daysInPeriod; day++) {
      cumByDay[day] = cumByDay[day - 1] + (dailySpend.get(day) ?? 0);
    }
    const spentSoFar = cumByDay[daysElapsed];

    const points: PacingPoint[] = [];
    for (let day = 1; day <= daysInPeriod; day++) {
      const ideal = Math.max(0, Math.round(budget * (1 - day / daysInPeriod)));
      points.push({
        day: String(day),
        ideal,
        remaining:
          day <= daysElapsed
            ? Math.max(0, Math.round(budget - cumByDay[day]))
            : null,
      });
    }

    if (!isPast && daysElapsed <= 0) {
      return { ...empty, points, budget, daysInMonth: daysInPeriod };
    }

    const idealSpentSoFar = (budget / daysInPeriod) * daysElapsed;
    const daysLeft = isPast ? 0 : daysInPeriod - daysElapsed + 1;
    return {
      points,
      budget,
      spentSoFar,
      daysElapsed,
      daysInMonth: daysInPeriod,
      paceDelta: Math.round(idealSpentSoFar - spentSoFar),
      safeDailySpend:
        daysLeft > 0 ? Math.round(Math.max(0, budget - spentSoFar) / daysLeft) : null,
    };
  }, [state.transactions, state.cycles, cycleId]);
}

export function useCycleDailyTrends(cycleId: string): { day: string; spent: number }[] {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    if (!cycle) return [];
    const { start, end } = getCycleDateRange(cycle);
    const cycleEnd = end ?? new Date();
    const daysInPeriod = Math.ceil((cycleEnd.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
    const cycleTxs = state.transactions
      .filter((t) => isTransactionInCycle(t.date, cycle))
      .filter((t) => t.category !== "Sadqa");
    const byDay = new Map<number, number>();
    for (const tx of cycleTxs) {
      const dayIdx = Math.min(daysInPeriod, Math.max(1, Math.ceil((new Date(tx.date).getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1));
      byDay.set(dayIdx, (byDay.get(dayIdx) ?? 0) + tx.amount);
    }
    const points = [];
    for (let day = 1; day <= daysInPeriod; day++) {
      points.push({ day: String(day), spent: byDay.get(day) ?? 0 });
    }
    return points;
  }, [state.transactions, state.cycles, cycleId]);
}

export function useCycleDashboardData(cycleId: string): DashboardData {
  const { state } = useStore();
  return useMemo(() => {
    const cycle = state.cycles.find((c) => c.id === cycleId);
    if (!cycle) {
      return {
        totals: { income: 0, budget: 0, sadqaGoal: 0, spent: 0, sadqaSpent: 0, remaining: 0 },
        breakdown: [],
        pacing: { points: [], budget: 0, spentSoFar: 0, daysElapsed: 0, daysInMonth: 0, paceDelta: null, safeDailySpend: null },
        trends: [],
      };
    }
    const { start, daysInPeriod, daysElapsed, isPast } = getCycleDayMetrics(cycle);
    const budget = cycle.budget || cycle.income;

    const cycleTxs: Transaction[] = [];
    const dailySpend = new Map<number, number>();
    const byDay = new Map<number, number>();
    const perCategory = new Map<Category, number>();

    for (const tx of state.transactions) {
      if (!isTransactionInCycle(tx.date, cycle)) continue;
      cycleTxs.push(tx);

      // For category breakdown (keep Sadqa visible)
      perCategory.set(tx.category, (perCategory.get(tx.category) ?? 0) + tx.amount);

      // For pacing & trends (exclude Sadqa)
      if (tx.category !== "Sadqa") {
        const dayIdx = Math.min(daysInPeriod, Math.max(1, Math.ceil((new Date(tx.date).getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1));
        dailySpend.set(dayIdx, (dailySpend.get(dayIdx) ?? 0) + tx.amount);
        byDay.set(dayIdx, (byDay.get(dayIdx) ?? 0) + tx.amount);
      }
    }

    const sadqaSpent = cycleTxs
      .filter((t) => t.category === "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const spent = cycleTxs
      .filter((t) => t.category !== "Sadqa")
      .reduce((sum, t) => sum + t.amount, 0);
    const totalByCategory = Array.from(perCategory.entries()).reduce((s, [, v]) => s + v, 0);
    const breakdown = Array.from(perCategory.entries())
      .map(([category, value]) => ({
        category,
        total: value,
        percent: totalByCategory > 0 ? Math.round((value / totalByCategory) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    const cumByDay: number[] = new Array(daysInPeriod + 1).fill(0);
    for (let day = 1; day <= daysInPeriod; day++) {
      cumByDay[day] = cumByDay[day - 1] + (dailySpend.get(day) ?? 0);
    }
    const spentSoFar = cumByDay[daysElapsed];

    const pacingPoints: PacingPoint[] = [];
    for (let day = 1; day <= daysInPeriod; day++) {
      const ideal = Math.max(0, Math.round(budget * (1 - day / daysInPeriod)));
      pacingPoints.push({
        day: String(day),
        ideal,
        remaining:
          day <= daysElapsed
            ? Math.max(0, Math.round(budget - cumByDay[day]))
            : null,
      });
    }

    let pacing: PacingData = {
      points: pacingPoints,
      budget,
      spentSoFar,
      daysElapsed,
      daysInMonth: daysInPeriod,
      paceDelta: null,
      safeDailySpend: null,
    };
    if (!isPast && daysElapsed > 0) {
      const idealSpentSoFar = (budget / daysInPeriod) * daysElapsed;
      const daysLeft = isPast ? 0 : daysInPeriod - daysElapsed + 1;
      pacing = {
        ...pacing,
        paceDelta: Math.round(idealSpentSoFar - spentSoFar),
        safeDailySpend: daysLeft > 0 ? Math.round(Math.max(0, budget - spentSoFar) / daysLeft) : null,
      };
    }

    const trends = [];
    for (let day = 1; day <= daysInPeriod; day++) {
      trends.push({ day: String(day), spent: byDay.get(day) ?? 0 });
    }

    return {
      totals: {
        income: cycle.income,
        budget: budget,
        sadqaGoal: cycle.sadqaGoal,
        spent,
        sadqaSpent,
        remaining: budget - spent,
      },
      breakdown,
      pacing,
      trends,
    };
  }, [state.transactions, state.cycles, cycleId]);
}

// ============================
// Commitment Hooks
// ============================

export function useInstallments(): Installment[] {
  const { state } = useStore();
  return state.installments;
}

export function useRecurringExpenses(): RecurringExpense[] {
  const { state } = useStore();
  return state.recurringExpenses;
}

export function useGameyas(): Gameya[] {
  const { state } = useStore();
  return state.gameyas;
}

export interface CommitmentSummary {
  totalMonthly: number;
  installmentsMonthly: number;
  recurringMonthly: number;
  gameyasMonthly: number;
  paidThisMonth: number;
  remainingCommitments: number;
  upcoming: Array<{
    id: string;
    type: "installment" | "recurring" | "gameya";
    name: string;
    amount: number;
    dueDay: number;
    isPaidThisMonth: boolean;
    provider?: string | null;
  }>;
}

export function useCommitmentSummary(): CommitmentSummary {
  const { state } = useStore();
  return useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const isDateThisMonth = (iso?: string | null) => {
      if (!iso) return false;
      const d = new Date(iso);
      return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
    };

    let installmentsMonthly = 0;
    let recurringMonthly = 0;
    let gameyasMonthly = 0;
    let paidThisMonth = 0;

    const upcoming: CommitmentSummary["upcoming"] = [];

    for (const inst of state.installments) {
      if (inst.status === "active") {
        installmentsMonthly += inst.monthlyAmount;
        const isPaid = isDateThisMonth(inst.lastPaidDate);
        if (isPaid) paidThisMonth += inst.monthlyAmount;
        upcoming.push({
          id: inst.id,
          type: "installment",
          name: inst.name,
          amount: inst.monthlyAmount,
          dueDay: inst.dueDay,
          isPaidThisMonth: isPaid,
          provider: inst.provider,
        });
      }
    }

    for (const rec of state.recurringExpenses) {
      if (rec.isActive) {
        let monthlyEquiv = rec.amount;
        if (rec.billingCycle === "yearly") monthlyEquiv = Math.round(rec.amount / 12);
        else if (rec.billingCycle === "weekly") monthlyEquiv = Math.round(rec.amount * 4.33);

        recurringMonthly += monthlyEquiv;
        const isPaid = isDateThisMonth(rec.lastPaidDate);
        if (isPaid) paidThisMonth += monthlyEquiv;
        upcoming.push({
          id: rec.id,
          type: "recurring",
          name: rec.name,
          amount: rec.amount,
          dueDay: rec.dueDay,
          isPaidThisMonth: isPaid,
        });
      }
    }

    for (const g of state.gameyas) {
      if (g.paidMonths < g.totalMonths) {
        gameyasMonthly += g.monthlyShare;
        const isPaid = isDateThisMonth(g.lastPaidDate);
        if (isPaid) paidThisMonth += g.monthlyShare;
        upcoming.push({
          id: g.id,
          type: "gameya",
          name: `جمعية: ${g.name}`,
          amount: g.monthlyShare,
          dueDay: 1,
          isPaidThisMonth: isPaid,
        });
      }
    }

    upcoming.sort((a, b) => {
      if (a.isPaidThisMonth !== b.isPaidThisMonth) return a.isPaidThisMonth ? 1 : -1;
      return a.dueDay - b.dueDay;
    });

    const totalMonthly = installmentsMonthly + recurringMonthly + gameyasMonthly;
    const remainingCommitments = Math.max(0, totalMonthly - paidThisMonth);

    return {
      totalMonthly,
      installmentsMonthly,
      recurringMonthly,
      gameyasMonthly,
      paidThisMonth,
      remainingCommitments,
      upcoming,
    };
  }, [state.installments, state.recurringExpenses, state.gameyas]);
}