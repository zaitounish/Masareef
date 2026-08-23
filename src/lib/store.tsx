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
} from "./actions";

const STORAGE_KEY = "masareef-store-v1";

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
  | { type: "SET_MONTHLY_SETTINGS"; month: string; settings: MonthlySettings }
  | { type: "ADD_GOAL"; goal: SavingsGoal }
  | { type: "UPDATE_GOAL"; id: string; patch: Partial<SavingsGoal> }
  | { type: "DELETE_GOAL"; id: string }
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
}

const StoreContext = createContext<StoreApi | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [loaded, setLoaded] = useState(false);
  const { data: session, status } = useSession();
  const loadedForUser = useRef<string | null>(null);

  // Load data from server once the session has resolved and is authenticated
  useEffect(() => {
    if (status !== "authenticated") {
      loadedForUser.current = null;
      return;
    }
    const userId = session?.user?.id;
    if (!userId || loadedForUser.current === userId) return;
    loadedForUser.current = userId;
    
    async function load() {
      try {
        const [txsResult, goalsResult, groqKeyResult, geminiKeyResult, currencyResult, categoriesResult] = await Promise.allSettled([
          getTransactions(),
          getGoals(),
          getGroqKey(),
          getGeminiKey(),
          getCurrency(),
          getCategories(),
        ]);

        const transactions =
          txsResult.status === "fulfilled" ? txsResult.value : [];
        const goalsList =
          goalsResult.status === "fulfilled" ? goalsResult.value : [];
        const groqKeyValue =
          groqKeyResult.status === "fulfilled" ? groqKeyResult.value : "";
        const geminiKeyValue =
          geminiKeyResult.status === "fulfilled" ? geminiKeyResult.value : "";
        const currencyValue =
          currencyResult.status === "fulfilled" ? currencyResult.value : "EGP";

        // Fetch monthly settings for all months we have transactions in
        const monthSet = new Set<string>();
        for (const tx of transactions) {
          monthSet.add(monthKey(tx.date));
        }
        // Also add current month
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

        dispatch({
          type: "LOADED",
          state: {
            transactions,
            goals: goalsList,
            monthlySettings: settingsMap,
            groqKey: groqKeyValue,
            geminiKey: geminiKeyValue,
            currency: currencyValue,
            categories:
              categoriesResult.status === "fulfilled"
                ? categoriesResult.value.map((c) => c.name)
                : [],
          },
        });
      } catch (err) {
        console.error("Failed to load data from server:", err);
        // Fallback: try localStorage
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            dispatch({ type: "LOADED", state: parsed });
          }
        } catch {}
      } finally {
        setLoaded(true);
      }
    }
    load();
  }, [status, session]);

  // Persist to localStorage as backup (for offline/access)
  useEffect(() => {
    if (loaded) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {}
    }
  }, [state, loaded]);

  const addTransaction = useCallback(async (tx: {
    date: string;
    amount: number;
    description: string;
    category: Category;
  }): Promise<Transaction | null> => {
    try {
      const created = await createTransaction(tx);
      dispatch({ type: "ADD_TRANSACTION", transaction: created });
      return created;
    } catch (err) {
      console.error("Failed to create transaction:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to save expense", type: "error" } }));
      return null;
    }
  }, []);

  const updateTransactionById = useCallback(async (id: string, patch: { date?: string; amount?: number; description?: string; category?: Category }) => {
    dispatch({ type: "UPDATE_TRANSACTION", id, patch });
    try {
      await updateTransaction(id, patch);
    } catch (err) {
      console.error("Failed to update transaction:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to update expense", type: "error" } }));
    }
  }, []);

  const deleteTransactionById = useCallback(async (id: string) => {
    dispatch({ type: "DELETE_TRANSACTION", id });
    try {
      await deleteTransaction(id);
    } catch (err) {
      console.error("Failed to delete transaction:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to delete expense", type: "error" } }));
    }
  }, []);

  const setMonthlySettingsForMonth = useCallback(async (month: string, settings: MonthlySettings) => {
    dispatch({ type: "SET_MONTHLY_SETTINGS", month, settings });
    try {
      await upsertMonthlySettings({
        month,
        income: settings.income,
        budget: settings.budget,
        sadqaGoal: settings.sadqaGoal,
      });
    } catch (err) {
      console.error("Failed to save monthly settings:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to save settings", type: "error" } }));
    }
  }, []);

  const addGoalGoal = useCallback(async (goal: { title: string; targetAmount: number; targetDate?: string }): Promise<SavingsGoal | null> => {
    try {
      const created = await createGoal(goal);
      dispatch({ type: "ADD_GOAL", goal: created });
      return created;
    } catch (err) {
      console.error("Failed to create goal:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to create goal", type: "error" } }));
      return null;
    }
  }, []);

  const updateGoalById = useCallback(async (id: string, patch: Partial<SavingsGoal>) => {
    dispatch({ type: "UPDATE_GOAL", id, patch });
    try {
      await updateGoal(id, patch);
    } catch (err) {
      console.error("Failed to update goal:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to update goal", type: "error" } }));
    }
  }, []);

  const deleteGoalById = useCallback(async (id: string) => {
    dispatch({ type: "DELETE_GOAL", id });
    try {
      await deleteGoal(id);
    } catch (err) {
      console.error("Failed to delete goal:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to delete goal", type: "error" } }));
    }
  }, []);

  const setGroqKeyVal = useCallback(async (key: string) => {
    dispatch({ type: "SET_GROQ_KEY", key });
    try {
      await updateGroqKey(key);
    } catch (err) {
      console.error("Failed to update groq key:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to save Groq key", type: "error" } }));
    }
  }, []);

  const setCurrencyVal = useCallback(async (currency: string) => {
    dispatch({ type: "SET_CURRENCY", currency });
    try {
      await updateCurrency(currency);
    } catch (err) {
      console.error("Failed to update currency:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to save currency", type: "error" } }));
    }
  }, []);

  const setGeminiKeyVal = useCallback(async (key: string) => {
    dispatch({ type: "SET_GEMINI_KEY", key });
    try {
      await updateGeminiKey(key);
    } catch (err) {
      console.error("Failed to update gemini key:", err);
      document.dispatchEvent(new CustomEvent("toast", { detail: { message: "Failed to save Gemini key", type: "error" } }));
    }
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
    }),
    [state, loaded, addTransaction, updateTransactionById, deleteTransactionById, setMonthlySettingsForMonth, addGoalGoal, updateGoalById, deleteGoalById, setGroqKeyVal, setCurrencyVal]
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

export function usePacingData(month: string) {
  const { state } = useStore();
  return useMemo(() => {
    const settings = state.monthlySettings[month] ?? emptyMonthlySettings();
    const budget = settings.budget || settings.income;
    const monthTxs = state.transactions.filter((t) => monthKey(t.date) === month);
    const daysInMonth = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)),
      0
    ).getDate();
    const today = new Date().getDate();
    const dailySpend = new Map<number, number>();
    for (const tx of monthTxs) {
      const day = Number(tx.date.slice(8, 10));
      dailySpend.set(day, (dailySpend.get(day) ?? 0) + tx.amount);
    }
    const points = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const spent = Array.from(dailySpend.entries())
        .filter(([d]) => d <= day)
        .reduce((s, [, v]) => s + v, 0);
      const ideal = day === 1 ? budget : Math.max(0, budget * (1 - (day - 1) / daysInMonth));
      points.push({
        day: String(day),
        budget: day > today ? null : day === 1 ? budget : Math.max(0, budget - spent),
        ideal: Math.round(ideal),
        spent,
      });
    }
    return points;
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