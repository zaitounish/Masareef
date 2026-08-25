"use client";

import React, { useEffect, useState } from "react";
import { useStore, useMonthTotals } from "@/lib/store";
import { formatAmount, monthKey, monthLabel, MonthlySettings } from "@/lib/types";
import { createCategory, deleteCategory, getCategories } from "@/lib/actions";
import { useTheme } from "@/lib/theme";
import { InstallPrompt } from "@/components/InstallPrompt";

export default function SettingsPage() {
  const { state, setMonthlySettings, setGroqKey, setGeminiKey, setCurrency: setStoreCurrency, setCategories, addGoal, updateGoal, deleteGoal } = useStore();
  const { theme, toggleTheme } = useTheme();
  const [selectedMonth, setSelectedMonth] = useState(() => monthKey(new Date()));
  const [groqKey, setGroqKeyInput] = useState(state.groqKey);
  const [geminiKeyInput, setGeminiKeyInput] = useState(state.geminiKey);
  const [currencyInput, setCurrencyInput] = useState(state.currency);

  // Keep inputs in sync when store loads from DB (render-time adjustment pattern)
  const [lastStoreGroqKey, setLastStoreGroqKey] = useState(state.groqKey);
  if (state.groqKey !== lastStoreGroqKey) {
    setLastStoreGroqKey(state.groqKey);
    setGroqKeyInput(state.groqKey);
  }
  const [lastStoreGeminiKey, setLastStoreGeminiKey] = useState(state.geminiKey);
  if (state.geminiKey !== lastStoreGeminiKey) {
    setLastStoreGeminiKey(state.geminiKey);
    setGeminiKeyInput(state.geminiKey);
  }
  const [lastStoreCurrency, setLastStoreCurrency] = useState(state.currency);
  if (state.currency !== lastStoreCurrency) {
    setLastStoreCurrency(state.currency);
    setCurrencyInput(state.currency);
  }
  const [savedFlash, setSavedFlash] = useState(false);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [sweepGoalId, setSweepGoalId] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [managedCategories, setManagedCategories] = useState<
    { id: string; name: string }[]
  >([]);

  const refreshCategories = async () => {
    try {
      const list = await getCategories();
      setManagedCategories(list.map((c) => ({ id: c.id, name: c.name })));
      setCategories(list.map((c) => c.name));
    } catch (err) {
      console.error("Failed to load categories:", err);
      document.dispatchEvent(
        new CustomEvent("toast", { detail: { message: "Failed to load categories", type: "error" } })
      );
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await getCategories();
        if (cancelled) return;
        setManagedCategories(list.map((c) => ({ id: c.id, name: c.name })));
        setCategories(list.map((c) => c.name));
      } catch (err) {
        console.error("Failed to load categories:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddCategory = async () => {
    const name = newCategory.trim();
    if (!name) return;
    if (
      managedCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())
    ) {
      document.dispatchEvent(
        new CustomEvent("toast", { detail: { message: `"${name}" already exists`, type: "error" } })
      );
      return;
    }
    try {
      await createCategory({ name });
      setNewCategory("");
      await refreshCategories();
      document.dispatchEvent(
        new CustomEvent("toast", { detail: { message: `Category "${name}" added`, type: "success" } })
      );
    } catch (err) {
      console.error("Failed to create category:", err);
      const msg = String((err as Error)?.message ?? "");
      document.dispatchEvent(
        new CustomEvent("toast", {
          detail: {
            message: msg.includes("Unique") || msg.includes("P2002") ? `"${name}" already exists` : "Failed to add category — please sign in and try again",
            type: "error",
          },
        })
      );
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      await deleteCategory(id);
      await refreshCategories();
    } catch (err) {
      console.error("Failed to delete category:", err);
      document.dispatchEvent(
        new CustomEvent("toast", { detail: { message: "Failed to delete category", type: "error" } })
      );
    }
  };

  const current = state.monthlySettings[selectedMonth];
  const totals = useMonthTotals(selectedMonth);
  const canSweep = totals.remaining > 0 && state.goals.length > 0;

  // Monthly setup values mirror the store for the selected month; typing
  // creates a per-field override so editing one field never touches the others.
  const [monthFieldOverrides, setMonthFieldOverrides] = useState<
    Record<string, string>
  >({});
  const monthFieldValue = (field: string) =>
    monthFieldOverrides[`${selectedMonth}:${field}`] ??
    (current ? String(current[field as keyof MonthlySettings]) : "");
  const setMonthFieldValue = (field: string, value: string) =>
    setMonthFieldOverrides((prev) => ({
      ...prev,
      [`${selectedMonth}:${field}`]: value,
    }));
  const income = monthFieldValue("income");
  const budget = monthFieldValue("budget");
  const sadqaGoal = monthFieldValue("sadqaGoal");

  const handleSave = async () => {
    // Empty fields keep their previously saved value instead of resetting to 0
    const parseOr = (raw: string, fallback: number) => {
      const n = Number(raw);
      return raw !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
    };
    const prev = current ?? { income: 0, budget: 0, sadqaGoal: 0 };
    const inc = parseOr(income, prev.income);
    const bud = parseOr(budget, prev.budget > 0 ? prev.budget : inc);
    const sadqa = parseOr(sadqaGoal, prev.sadqaGoal);
    await setMonthlySettings(selectedMonth, {
      income: inc,
      budget: bud,
      sadqaGoal: sadqa,
    });
    setMonthFieldOverrides((p) => {
      const next = { ...p };
      delete next[`${selectedMonth}:income`];
      delete next[`${selectedMonth}:budget`];
      delete next[`${selectedMonth}:sadqaGoal`];
      return next;
    });
    if (groqKey !== state.groqKey) {
      await setGroqKey(groqKey.trim());
    }
    if (geminiKeyInput !== state.geminiKey) {
      await setGeminiKey(geminiKeyInput.trim());
    }
    if (currencyInput !== state.currency) {
      await setStoreCurrency(currencyInput.trim().toUpperCase() || "EGP");
    }
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  const handleAddGoal = async () => {
    const target = Number(goalTarget);
    if (!goalTitle.trim() || !target || target <= 0) return;
    await addGoal({ title: goalTitle.trim(), targetAmount: target });
    setGoalTitle("");
    setGoalTarget("");
    setSweepGoalId("");
  };

  const handleSweep = async () => {
    if (!sweepGoalId || totals.remaining <= 0) return;
    const goal = state.goals.find((g) => g.id === sweepGoalId);
    if (goal) {
      await updateGoal(sweepGoalId, {
        currentAmount: goal.currentAmount + totals.remaining,
      });
    }
  };

  return (
    <main className="flex-1 px-container-padding pt-md pb-[100px] flex flex-col gap-xl relative z-10 w-full">
      <section>
        <h2 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface mb-2">
          Settings
        </h2>
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Manage your profile and monthly targets
        </p>
      </section>

      {/* Monthly Setup */}
      <div className="glass-card rounded-xl p-lg flex flex-col gap-6">
        <div>
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-title-md text-title-md text-on-surface">Monthly Setup</h3>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="bg-surface-container-high border border-outline-variant rounded-lg px-3 py-1 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </div>

          <p className="font-body-sm text-body-sm text-on-surface-variant mb-4">
            Since your salary fluctuates, you can set a specific income for this month
            to track your pacing accurately. Values are pre-filled — edit only what
            you want to change.
          </p>

          <div className="flex flex-col gap-4">
            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                INCOME FOR THIS MONTH ({state.currency})
              </label>
              <input
                type="number"
                min={0}
                value={income}
                onChange={(e) => setMonthFieldValue("income", e.target.value)}
                placeholder="e.g. 50000"
                className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>

            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                BUDGET THIS MONTH ({state.currency})
              </label>
              <input
                type="number"
                min={0}
                value={budget}
                onChange={(e) => setMonthFieldValue("budget", e.target.value)}
                placeholder="Defaults to income"
                className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>

            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                SADQA GOAL ({state.currency})
              </label>
              <input
                type="number"
                min={0}
                value={sadqaGoal}
                onChange={(e) => setMonthFieldValue("sadqaGoal", e.target.value)}
                placeholder="e.g. 2000"
                className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
          </div>
        </div>

        <div className="border-t border-outline-variant/30 pt-6">
          <h3 className="font-title-md text-title-md text-on-surface mb-4">Integrations</h3>
          <div>
            <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
              GROQ API KEY
            </label>
            <input
              type="password"
              placeholder="gsk_..."
              value={groqKey}
              onChange={(e) => setGroqKeyInput(e.target.value)}
              className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-mono-data text-mono-data focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
            {state.groqKey && (
              <p className="font-body-sm text-body-sm text-primary mt-1 flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">check_circle</span>
                Key saved to your account
              </p>
            )}
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-2">
              Required for voice input and AI expense extraction. Get a free key at{" "}
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                console.groq.com/keys
              </a>
              . Saved to your account.
            </p>
          </div>
        </div>

        <div className="border-t border-outline-variant/30 pt-6">
          <h3 className="font-title-md text-title-md text-on-surface mb-4">Backup AI Key (optional)</h3>
          <div>
            <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
              GEMINI API KEY (Free Tier)
            </label>
            <input
              type="password"
              placeholder="AIza..."
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-mono-data text-mono-data focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
            {state.geminiKey && (
              <p className="font-body-sm text-body-sm text-primary mt-1 flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">check_circle</span>
                Key saved to your account
              </p>
            )}
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-2">
              Used automatically when no Groq key is set (or Groq fails). Get a free key at{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                Google AI Studio
              </a>
              .
            </p>
          </div>
        </div>

        {/* Categories Section */}
        <div className="border-t border-outline-variant/30 pt-6">
          <h3 className="font-title-md text-title-md text-on-surface mb-4">Categories</h3>
          <div className="flex flex-col gap-4">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="e.g. Food, Transportation"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === "Enter") await handleAddCategory();
                }}
                className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
              <button
                onClick={handleAddCategory}
                disabled={!newCategory.trim()}
                className="px-4 py-2 rounded-lg bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
              >
                Add Category
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {managedCategories.map((cat) => (
                <div key={cat.id} className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded text-[10px] font-label-caps ${
                      cat.name === "Not Settled"
                        ? "bg-secondary/20 text-secondary"
                        : "bg-surface-container-high text-on-surface"
                    }`}
                  >
                    {cat.name}
                  </span>
                  <button
                    onClick={() => handleDeleteCategory(cat.id)}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-on-surface-variant/60 hover:text-error hover:bg-error/10 transition-colors"
                    aria-label={`Remove ${cat.name} category`}
                  >
                    <span className="material-symbols-outlined text-[12px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Currency Setting */}
        <div className="border-t border-outline-variant/30 pt-6">
          <h3 className="font-title-md text-title-md text-on-surface mb-4">Regional</h3>
          <div>
            <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
              CURRENCY
            </label>
            <input
              type="text"
              placeholder="EGP"
              value={currencyInput}
              onChange={(e) => setCurrencyInput(e.target.value.toUpperCase())}
              className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-mono-data text-mono-data focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-2">
              The currency symbol to display throughout the app.
            </p>
          </div>
        </div>

        {/* Theme Toggle */}
        <div className="border-t border-outline-variant/30 pt-6">
          <h3 className="font-title-md text-title-md text-on-surface mb-4">Appearance</h3>
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-label-caps text-label-caps text-on-surface mb-1">
                THEME
              </h4>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Choose your preferred color scheme
              </p>
            </div>
            <button
              onClick={toggleTheme}
              className="relative w-14 h-8 rounded-full transition-colors duration-200 flex items-center justify-center p-0.5"
              style={{
                backgroundColor: theme === "light" ? "var(--color-primary)" : "var(--color-outline-variant)",
              }}
            >
              <span
                className="w-7 h-7 rounded-full bg-white shadow-md flex items-center justify-center transition-transform duration-200"
                style={{
                  transform: theme === "light" ? "translateX(100%)" : "translateX(0)",
                }}
              >
                {theme === "light" ? (
                  <span className="material-symbols-outlined text-[20px]" style={{ color: "var(--color-primary)" }}>
                    light_mode
                  </span>
                ) : (
                  <span className="material-symbols-outlined text-[20px]" style={{ color: "var(--color-outline)" }}>
                    dark_mode
                  </span>
                )}
              </span>
            </button>
          </div>
        </div>

        <button
          onClick={handleSave}
          className="w-full py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all mt-4 font-label-caps text-label-caps"
        >
          {savedFlash ? "Saved!" : "Save Settings"}
        </button>
      </div>

      {/* Savings Goals */}
      <div className="glass-card rounded-xl p-lg flex flex-col gap-6">
        <h3 className="font-title-md text-title-md text-on-surface">Savings Goals</h3>

        {state.goals.length > 0 && (
          <div className="flex flex-col gap-4">
            {state.goals.map((goal) => {
              const percent =
                goal.targetAmount > 0
                  ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                  : 0;
              return (
                <div
                  key={goal.id}
                  className="bg-surface-container rounded-xl p-md border-t border-white/5"
                >
                  <div className="flex justify-between items-center gap-2">
                    <div className="flex flex-col min-w-0">
                      <span className="font-title-md text-title-md text-on-surface truncate">
                        {goal.title}
                      </span>
                      <span className="font-mono-data text-mono-data text-on-surface-variant text-[12px]">
                        {formatAmount(goal.currentAmount)} / {formatAmount(goal.targetAmount)} {state.currency}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span
                        className={`font-label-caps text-label-caps ${
                          percent >= 100
                            ? "text-tertiary"
                            : "text-secondary"
                        }`}
                      >
                        {percent}%
                      </span>
                      <button
                        onClick={async () => await deleteGoal(goal.id)}
                        aria-label={`Delete ${goal.title}`}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant/60 hover:text-error hover:bg-error/10 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          delete
                        </span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 h-2.5 rounded-full bg-surface/70 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${percent}%`,
                        background:
                          percent >= 100
                            ? "linear-gradient(90deg, #fbbf24, #ffb783)"
                            : "linear-gradient(90deg, #4fdbc8, #c0c1ff)",
                      }}
                    ></div>
                  </div>
                  <div className="flex gap-2 mt-3">
                    <input
                      type="number"
                      min={0}
                      placeholder={`Add ${state.currency}`}
                      className="flex-1 min-w-0 bg-surface border border-outline-variant rounded-lg px-3 py-2 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                      onKeyDown={async (e) => {
                        if (e.key === "Enter") {
                          const v = Number((e.target as HTMLInputElement).value);
                          if (v > 0) {
                            await updateGoal(goal.id, { currentAmount: goal.currentAmount + v });
                            (e.target as HTMLInputElement).value = "";
                          }
                        }
                      }}
                    />
                    <button
                      onClick={async (e) => {
                        const input = e.currentTarget
                          .previousElementSibling as HTMLInputElement;
                        const v = Number(input?.value);
                        if (v > 0) {
                          await updateGoal(goal.id, { currentAmount: goal.currentAmount + v });
                          input.value = "";
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-secondary-container text-on-secondary-container font-label-caps text-label-caps hover:brightness-110 transition-all flex-shrink-0"
                    >
                      Add
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sweep remaining allowance */}
        <div className="border-t border-outline-variant/30 pt-6 flex flex-col gap-3">
          <div>
            <h4 className="font-label-caps text-label-caps text-on-surface-variant mb-1">
              SWEEP {monthLabel(selectedMonth).toUpperCase()} REMAINING ALLOWANCE
            </h4>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Unspent:{" "}
              <span className="font-mono-data text-mono-data text-secondary">
                {formatAmount(Math.max(0, totals.remaining))} {state.currency}
              </span>{" "}
              — move it into a goal in one tap.
            </p>
          </div>
          <div className="flex gap-2">
            <select
              value={sweepGoalId}
              onChange={(e) => setSweepGoalId(e.target.value)}
              className="flex-1 min-w-0 bg-surface-container-high border border-outline-variant rounded-lg px-3 py-2 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all appearance-none"
            >
              <option value="">Select goal...</option>
              {state.goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
            <button
              onClick={handleSweep}
              disabled={!canSweep || !sweepGoalId}
              className="px-4 py-2 rounded-lg bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
            >
              Sweep
            </button>
          </div>
        </div>

        {/* New goal */}
        <div className="border-t border-outline-variant/30 pt-6 flex flex-col gap-3">
          <h4 className="font-label-caps text-label-caps text-on-surface-variant">
            NEW GOAL
          </h4>
          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="e.g. New Laptop, Vacation Fund, Emergency Savings"
              className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-3 py-2 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                placeholder={`Target ${state.currency}`}
                className="flex-1 min-w-0 bg-surface-container-high border border-outline-variant rounded-lg px-3 py-2 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
              <button
                onClick={handleAddGoal}
                disabled={!goalTitle.trim() || !Number(goalTarget)}
                className="px-4 py-2 rounded-lg bg-tertiary-container text-on-tertiary-container font-label-caps text-label-caps hover:brightness-110 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
              >
                Add Goal
              </button>
            </div>
          </div>
        </div>
      </div>

      <InstallPrompt />
    </main>
  );
}
