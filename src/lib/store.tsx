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
  Category,
  MonthlySettings,
  SavingsGoal,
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
} from "./actions";

const STORAGE_KEY = "masareef-store-v1";
const MIGRATED_KEY = "masareef-migrated-v1";
const MIGRATED_SIGS_KEY = "masareef-migrated-sigs";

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
  monthlySettings: {},
  groqKey: "",
  geminiKey: "",
  currency: "EGP",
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
  | { type: "SET_CATEGORIES"; categories: Category[] };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "LOADED":
      return {
        ...initialState,
        ...action.state,
        monthlySettings: action.state.monthlySettings ?? {},
        goals: action.state.goals ?? [],
        transactions: action.state.transactions ?? [],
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
}

const StoreContext = createContext<StoreApi | null>(null);

async function recoverLocalOnly(serverTxs: Transaction[], serverGoals: SavingsGoal[]): Promise<{ transactions: Transaction[]; goals: SavingsGoal[] }> {
  let outTxs = serverTxs;
  let outGoals = serverGoals;
  try {
    if (localStorage.getItem(MIGRATED_KEY)) {
      return { transactions: outTxs, goals: outGoals };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(MIGRATED_KEY, "1");
      return { transactions: outTxs, goals: outGoals };
    }
    const parsed = JSON.parse(raw);
    const doneSigs = new Set<string>(
      (() => { try { return JSON.parse(localStorage.getItem(MIGRATED_SIGS_KEY) ?? "[]"); } catch { return []; } })()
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

    localStorage.setItem(MIGRATED_SIGS_KEY, JSON.stringify(Array.from(doneSigs)));
    if (!failed) {
      localStorage.setItem(MIGRATED_KEY, "1");
      if (recoveredCount > 0) toast(`Recovered ${recoveredCount} offline item(s) to your account`, "success");
    }
  } catch (err) {
    console.error("Recovery merge failed:", err);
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
      ] = await Promise.allSettled([
        getTransactions(),
        getGoals(),
        getGroqKey(),
        getGeminiKey(),
        getCurrency(),
        getCategories(),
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

      hasSyncedOnce.current = true;
      dispatch({
        type: "LOADED",
        state: {
          transactions: recovered.transactions,
          goals: recovered.goals,
          monthlySettings: settingsMap,
          groqKey: groqKeyValue,
          geminiKey: geminiKeyValue,
          currency: currencyValue,
          categories: unwrap(categoriesResult).map((c) => c.name),
        },
      });
      setLoaded(true);
    }
    load();
  }, [status, session]);

  // Persist to localStorage ONLY after at least one fully-successful server sync,
  // so failed loads can never overwrite a good backup with empty state.
  useEffect(() => {
    if (loaded && hasSyncedOnce.current) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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

  const setCategories = useCallback(async (categories: Category[]) => {
    dispatch({ type: "SET_CATEGORIES", categories });
  }, []);

  const api = useMemo<StoreApi>(
    () => ({
      state,
      loaded,
      addTransaction,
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
    }),
    [state, loaded, addTransaction, updateTransactionById, deleteTransactionById, setMonthlySettingsForMonth, addGoalGoal, updateGoalById, deleteGoalById, setGroqKeyVal, setCurrencyVal, setGeminiKeyVal, setCategories, updateUserDisplayNameVal]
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
  remaining: number;
}

export function useMonthTotals(month: string): MonthTotals {
  const { state } = useStore();
  return useMemo(() => {
    const settings = state.monthlySettings[month] ?? emptyMonthlySettings();
    const spent = state.transactions
      .filter((t) => monthKey(t.date) === month)
      .reduce((sum, t) => sum + t.amount, 0);
    return {
      income: settings.income,
      budget: settings.budget || settings.income,
      sadqaGoal: settings.sadqaGoal,
      spent,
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
    const monthTxs = state.transactions.filter((t) => monthKey(t.date) === month);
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

      // For category breakdown
      perCategory.set(tx.category, (perCategory.get(tx.category) ?? 0) + tx.amount);

      // For pacing & trends
      const day = Math.min(daysInMonth, Math.max(1, Number(tx.date.slice(8, 10))));
      dailySpend.set(day, (dailySpend.get(day) ?? 0) + tx.amount);
      const d = tx.date.slice(8, 10);
      byDay.set(d, (byDay.get(d) ?? 0) + tx.amount);
    }

    const spent = monthTxs.reduce((sum, t) => sum + t.amount, 0);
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
        remaining: budget - spent,
      },
      breakdown,
      pacing,
      trends,
    };
  }, [state.transactions, state.monthlySettings, month]);
}