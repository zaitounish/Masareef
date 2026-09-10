"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useStore, useActiveCycle, useCycleDashboardData } from "@/lib/store";
import { formatAmount, monthLabel, formatDate, CycleMode, SavingsGoal } from "@/lib/types";
import { useTheme } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n/context";
import { getCategories, createCategory, deleteCategory } from "@/lib/actions";
import { CycleCalibrationModal } from "@/components/dashboard/CycleCalibrationModal";

export default function SettingsPage() {
  const { language, setLanguage, t } = useTranslation();
  const {
    state,
    setGroqKey,
    setGeminiKey,
    addGoal,
    updateGoal,
    deleteGoal,
    updateCycle,
    setPreferredMode,
    setCategories,
  } = useStore();

  const { theme, setTheme } = useTheme();
  const activeCycle = useActiveCycle();

  // State
  const [isCalibrateOpen, setIsCalibrateOpen] = useState(false);
  const [budgetMode, setBudgetMode] = useState<CycleMode>(state.preferredMode || "monthly");
  const [incomeInput, setIncomeInput] = useState<string>(
    activeCycle?.income ? String(activeCycle.income) : "26747"
  );
  const [budgetInput, setBudgetInput] = useState<string>(
    activeCycle?.budget ? String(activeCycle.budget) : "10000"
  );
  const [sadqaInput, setSadqaInput] = useState<string>(
    activeCycle?.sadqaGoal ? String(activeCycle.sadqaGoal) : "2675"
  );

  // Sweep goal
  const [sweepGoalId, setSweepGoalId] = useState<string>("");
  const [sweptSuccess, setSweptSuccess] = useState(false);

  // Savings goal creation & editing
  const [newGoalTitle, setNewGoalTitle] = useState("");
  const [newGoalTarget, setNewGoalTarget] = useState("");
  const [quickDepositAmounts, setQuickDepositAmounts] = useState<Record<string, string>>({});
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editGoalTitle, setEditGoalTitle] = useState("");
  const [editGoalTarget, setEditGoalTarget] = useState("");
  const [editGoalCurrent, setEditGoalCurrent] = useState("");
  const [editGoalDate, setEditGoalDate] = useState("");

  // Categories management
  const [managedCategories, setManagedCategories] = useState<
    { id: string; name: string; color: string; isDefault: boolean }[]
  >([]);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("#00f5a0");
  const [isAddingCategory, setIsAddingCategory] = useState(false);

  useEffect(() => {
    void getCategories().then((cats) => {
      if (cats && Array.isArray(cats)) {
        setManagedCategories(cats);
      }
    });
  }, []);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setIsAddingCategory(true);
    try {
      const created = await createCategory({
        name: newCategoryName.trim(),
        color: newCategoryColor,
      });
      if (created) {
        const updated = await getCategories();
        setManagedCategories(updated);
        setCategories(updated.map((c) => c.name));
        setNewCategoryName("");
      }
    } catch (err) {
      console.error("Failed to add category:", err);
    } finally {
      setIsAddingCategory(false);
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      await deleteCategory(id);
      const updated = await getCategories();
      setManagedCategories(updated);
      setCategories(updated.map((c) => c.name));
    } catch (err) {
      console.error("Failed to delete category:", err);
    }
  };

  const handleOpenEditGoal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setEditGoalTitle(goal.title);
    setEditGoalTarget(String(goal.targetAmount));
    setEditGoalCurrent(String(goal.currentAmount));
    setEditGoalDate(goal.targetDate || "");
  };

  const handleSaveGoalEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoal || !editGoalTitle.trim()) return;
    const target = parseFloat(editGoalTarget) || 0;
    const current = parseFloat(editGoalCurrent) || 0;
    await updateGoal(editingGoal.id, {
      title: editGoalTitle.trim(),
      targetAmount: target,
      currentAmount: current,
      targetDate: editGoalDate.trim() || undefined,
    });
    setEditingGoal(null);
  };

  // API Keys Drawer
  const [showApiKeys, setShowApiKeys] = useState(false);
  const [groqKeyInput, setGroqKeyInput] = useState(state.groqKey);
  const [geminiKeyInput, setGeminiKeyInput] = useState(state.geminiKey);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const currency = state.currency || "EGP";

  // Calculations for visualizer
  const incomeVal = parseFloat(incomeInput) || 26747;
  const budgetVal = parseFloat(budgetInput) || 10000;
  const sadqaVal = parseFloat(sadqaInput) || 2675;

  const budgetPct = incomeVal > 0 ? Math.min(100, Math.round((budgetVal / incomeVal) * 1000) / 10) : 37.4;
  const sadqaPct = incomeVal > 0 ? Math.min(100, Math.round((sadqaVal / incomeVal) * 1000) / 10) : 10.0;
  const surplusPct = Math.max(0, Math.round((100 - budgetPct - sadqaPct) * 10) / 10);
  const totalAllocatedPct = Math.min(100, Math.round((budgetPct + sadqaPct) * 10) / 10);

  // Unspent allowance calculation for sweep
  const { totals } = useCycleDashboardData(activeCycle?.id ?? "");
  const unspentAllowance = Math.max(0, (activeCycle?.budget || budgetVal) - totals.spent);

  const handleSaveCycleAndTargets = async () => {
    if (activeCycle) {
      await updateCycle(activeCycle.id, {
        income: incomeVal,
        budget: budgetVal,
        sadqaGoal: sadqaVal,
      });
    }
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const handleSweepAllowance = async () => {
    if (!sweepGoalId || unspentAllowance <= 0) return;
    const targetGoal = state.goals.find((g) => g.id === sweepGoalId);
    if (!targetGoal) return;

    await updateGoal(sweepGoalId, {
      currentAmount: targetGoal.currentAmount + unspentAllowance,
    });
    setSweptSuccess(true);
    setTimeout(() => setSweptSuccess(false), 3000);
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    const targetAmt = parseFloat(newGoalTarget) || 10000;

    await addGoal({
      title: newGoalTitle.trim(),
      targetAmount: targetAmt,
    });

    setNewGoalTitle("");
    setNewGoalTarget("");
  };

  const handleQuickDeposit = async (goalId: string) => {
    const amtStr = quickDepositAmounts[goalId] || "500";
    const amt = parseFloat(amtStr);
    if (isNaN(amt) || amt <= 0) return;

    const goal = state.goals.find((g) => g.id === goalId);
    if (!goal) return;

    await updateGoal(goalId, {
      currentAmount: goal.currentAmount + amt,
    });

    setQuickDepositAmounts({ ...quickDepositAmounts, [goalId]: "" });
  };

  const activeLabel = activeCycle?.mode === "monthly" && activeCycle.month
    ? monthLabel(activeCycle.month)
    : activeCycle?.mode === "custom"
    ? `${formatDate(activeCycle.startDate!)} – ${activeCycle.endDate ? formatDate(activeCycle.endDate) : "Ongoing"}`
    : "September 2026";

  return (
    <main className="flex flex-col relative w-full pt-20 pb-32 bg-surface select-none">
      <div className="flex flex-col w-full px-4 gap-4">
        {/* Header Ribbon */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <h1 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">
              {language === "ar-eg" ? "الميزانية والأهداف" : "Budget & Goals"}
            </h1>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-container/15 text-primary-container font-label-sm text-label-sm border border-primary/20">
              <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse"></span>
              <span>{language === "ar-eg" ? "الدورة متزامنة" : "Cycle Synced"}</span>
            </span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {language === "ar-eg" ? "إدارة سقف الإنفاق، أهداف الادخار، ومظهر الواجهة" : "Manage income pacing, targets & monthly cycle"}
          </p>
        </div>

        {/* Appearance & Language Preferences Row (Half-width each) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Appearance Theme Selector Card */}
          <div className="bg-surface-container rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-md relative overflow-hidden border border-white/5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-surface-container-high flex items-center justify-center text-primary-container border border-white/5 shrink-0">
                  <span className="material-symbols-outlined text-[20px]">palette</span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-title-md text-title-md text-on-surface font-semibold truncate">
                    {language === "ar-eg" ? "المظهر والسمات" : "Appearance"}
                  </h2>
                  <p className="font-body-sm text-[11px] text-on-surface-variant truncate">
                    {language === "ar-eg" ? "اختر نمط الألوان المفضل" : "Choose visual theme"}
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary-container font-label-sm text-[11px] font-semibold flex items-center gap-1 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse"></span>
                <span>Active</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {/* Dark Mode Card */}
              <div
                onClick={() => setTheme("dark")}
                className={`relative flex flex-col gap-1.5 p-3 rounded-xl bg-surface-container-lowest cursor-pointer transition-all ${
                  theme === "dark"
                    ? "border-2 border-primary-container shadow-[0_0_16px_-4px_rgba(0,245,160,0.35)]"
                    : "border border-surface-container-highest opacity-70 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-7 h-7 rounded-lg bg-surface-container-high text-primary-container flex items-center justify-center">
                    <span className="material-symbols-outlined text-[18px]">dark_mode</span>
                  </div>
                  {theme === "dark" && (
                    <span className="w-2 h-2 rounded-full bg-primary-container shadow-[0_0_8px_rgba(0,245,160,0.8)]"></span>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-label-md text-sm text-on-surface font-semibold">Dark Mode</span>
                  <span className="font-label-sm text-[11px] text-primary-container truncate">Obsidian Kinetic</span>
                </div>
              </div>

              {/* Light Mode Card */}
              <div
                onClick={() => setTheme("light")}
                className={`relative flex flex-col gap-1.5 p-3 rounded-xl bg-surface-container-low cursor-pointer transition-all ${
                  theme === "light"
                    ? "border-2 border-primary shadow-[0_0_16px_-4px_rgba(0,105,72,0.35)]"
                    : "border border-surface-container-highest opacity-70 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-7 h-7 rounded-lg bg-surface-container text-on-surface-variant flex items-center justify-center">
                    <span className="material-symbols-outlined text-[18px]">light_mode</span>
                  </div>
                  {theme === "light" && (
                    <span className="w-2 h-2 rounded-full bg-primary shadow-[0_0_8px_rgba(0,105,72,0.8)]"></span>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-label-md text-sm text-on-surface font-semibold">Light Mode</span>
                  <span className="font-label-sm text-[11px] text-on-surface-variant truncate">Clean Mint</span>
                </div>
              </div>
            </div>
          </div>

          {/* Language Preferences Card */}
          <div className="bg-surface-container rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-md relative overflow-hidden border border-white/5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-surface-container-high flex items-center justify-center text-primary-container border border-white/5 shrink-0">
                  <span className="material-symbols-outlined text-[20px]">translate</span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-title-md text-title-md text-on-surface font-semibold truncate">
                    {language === "ar-eg" ? "لغة التطبيق" : "Language"}
                  </h2>
                  <p className="font-body-sm text-[11px] text-on-surface-variant truncate">
                    {language === "ar-eg" ? "التبديل بين العامية والإنجليزية" : "Egyptian Arabic or English"}
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary-container font-label-sm text-[11px] font-semibold flex items-center gap-1 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse"></span>
                <span>{language === "ar-eg" ? "العامية" : "EN"}</span>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {/* Egyptian Arabic Card */}
              <div
                onClick={() => setLanguage("ar-eg")}
                className={`relative flex flex-col gap-1.5 p-3 rounded-xl bg-surface-container-lowest cursor-pointer transition-all ${
                  language === "ar-eg"
                    ? "border-2 border-primary-container shadow-[0_0_16px_-4px_rgba(0,245,160,0.35)]"
                    : "border border-surface-container-highest opacity-70 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-lg">🇪🇬</span>
                  {language === "ar-eg" && (
                    <span className="w-2 h-2 rounded-full bg-primary-container shadow-[0_0_8px_rgba(0,245,160,0.8)]"></span>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-label-md text-sm text-on-surface font-semibold">العامية المصرية</span>
                  <span className="font-label-sm text-[11px] text-primary-container truncate">اللهجة اليومية</span>
                </div>
              </div>

              {/* English Card */}
              <div
                onClick={() => setLanguage("en")}
                className={`relative flex flex-col gap-1.5 p-3 rounded-xl bg-surface-container-lowest cursor-pointer transition-all ${
                  language === "en"
                    ? "border-2 border-primary-container shadow-[0_0_16px_-4px_rgba(0,245,160,0.35)]"
                    : "border border-surface-container-highest opacity-70 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-lg">🇺🇸</span>
                  {language === "en" && (
                    <span className="w-2 h-2 rounded-full bg-primary-container shadow-[0_0_8px_rgba(0,245,160,0.8)]"></span>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-label-md text-sm text-on-surface font-semibold">English</span>
                  <span className="font-label-sm text-[11px] text-on-surface-variant truncate">Global FinTech</span>
                </div>
              </div>
            </div>
          </div>
        </div>


        {/* Cycle Switcher & Month Picker Bar */}
        <div className="bg-surface-container-low rounded-2xl p-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shadow-md border border-white/5">
          {/* Segmented Control */}
          <div className="bg-surface-container-lowest p-1 rounded-full flex items-center gap-1 border border-white/5">
            <button
              onClick={() => {
                setBudgetMode("monthly");
                setPreferredMode("monthly");
              }}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full font-label-md text-label-md transition-all flex items-center justify-center gap-1.5 ${
                budgetMode === "monthly"
                  ? "bg-surface-container-high text-primary font-semibold shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">calendar_today</span>
              <span>{language === "ar-eg" ? "شهري" : "Monthly"}</span>
            </button>
            <button
              onClick={() => {
                setBudgetMode("custom");
                setPreferredMode("custom");
              }}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full font-label-md text-label-md transition-all flex items-center justify-center gap-1.5 ${
                budgetMode === "custom"
                  ? "bg-surface-container-high text-primary font-semibold shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">date_range</span>
              <span>{language === "ar-eg" ? "دورة مخصصة" : "Custom Cycle"}</span>
            </button>
          </div>

          {/* Active Month Dropdown Chip */}
          <button
            onClick={() => setIsCalibrateOpen(true)}
            className="flex items-center justify-between sm:justify-end px-3 py-1.5 rounded-full bg-surface-container-high hover:bg-surface-bright transition-colors border border-white/5"
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-secondary text-[18px]">event</span>
              <span className="font-label-md text-label-md text-on-surface font-semibold">{activeLabel}</span>
            </div>
            <span className="material-symbols-outlined text-[18px] text-on-surface-variant ms-2">tune</span>
          </button>
        </div>

        {/* Fluctuating Income & Budget Configuration Module */}
        <div className="bg-surface-container rounded-2xl p-4 flex flex-col gap-4 shadow-lg relative overflow-hidden border border-white/5">
          <div className="absolute -top-12 -right-12 w-32 h-32 bg-primary-container/5 rounded-full blur-2xl pointer-events-none"></div>

          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-surface-container-high flex items-center justify-center text-primary-container border border-white/5">
                <span className="material-symbols-outlined text-[22px]">analytics</span>
              </div>
              <div>
                <h2 className="font-title-md text-title-md text-on-surface font-semibold">
                  {language === "ar-eg" ? "الدخل المتغير والمصروفات" : "Fluctuating Income"}
                </h2>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  {language === "ar-eg" ? "معايرة الدخل الشهري وسقف المعيشة" : "Calibrate this month's incoming vs living limits"}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-surface-container-highest text-on-surface-variant font-label-sm text-label-sm border border-white/5">
              {currency} / Month
            </span>
          </div>

          {/* Allocation Flow Visualizer */}
          <div className="bg-surface-container-lowest p-3 rounded-2xl flex flex-col gap-2 border border-white/5">
            <div className="flex items-center justify-between font-label-sm text-label-sm">
              <span className="text-on-surface-variant">{language === "ar-eg" ? "توزيع التدفق" : "Allocation Pacing"}</span>
              <span className="text-primary font-semibold font-tabular-item">{totalAllocatedPct}% Allocated</span>
            </div>
            <div className="w-full h-2.5 bg-surface-container-high rounded-full overflow-hidden flex">
              <div className="h-full bg-primary-container transition-all duration-500" style={{ width: `${budgetPct}%` }} title="Living Budget"></div>
              <div className="h-full bg-secondary transition-all duration-500" style={{ width: `${sadqaPct}%` }} title="Sadqa Allocation"></div>
              <div className="h-full bg-surface-container-highest flex-1" title="Unallocated Surplus Buffer"></div>
            </div>
            <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-label-sm pt-1">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-primary-container"></span>Budget ({budgetPct}%)</span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-secondary"></span>Sadqa ({sadqaPct}%)</span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-surface-container-highest"></span>Surplus ({surplusPct}%)</span>
            </div>
          </div>

          {/* Triple Metric Input Array */}
          <div className="grid grid-cols-1 gap-3">
            {/* Input 1: Monthly Income */}
            <div className="group bg-surface-container-low focus-within:bg-surface-container-lowest rounded-2xl p-3.5 transition-all flex flex-col gap-1.5 border border-white/5 shadow-sm">
              <div className="flex items-center justify-between">
                <label className="font-label-md text-label-md text-on-surface-variant" htmlFor="input-income">
                  {language === "ar-eg" ? "الدخل المتوقع للشهر" : "Income for this month"}
                </label>
                <span className="material-symbols-outlined text-primary text-[18px]">payments</span>
              </div>
              <div className="flex items-center justify-between">
                <input
                  id="input-income"
                  type="text"
                  value={incomeInput}
                  onChange={(e) => setIncomeInput(e.target.value)}
                  className="bg-transparent font-headline-sm text-headline-sm text-on-surface font-semibold focus:outline-none w-full tracking-tight font-tabular-balance"
                />
                <span className="font-tabular-item text-tabular-item text-on-surface-variant font-semibold ml-2">
                  {currency}
                </span>
              </div>
            </div>

            {/* Input 2: Living Budget */}
            <div className="group bg-surface-container-low focus-within:bg-surface-container-lowest rounded-2xl p-3.5 transition-all flex flex-col gap-1.5 border border-white/5 shadow-sm">
              <div className="flex items-center justify-between">
                <label className="font-label-md text-label-md text-on-surface-variant" htmlFor="input-budget">
                  {language === "ar-eg" ? "سقف الميزانية للمعيشة" : "Budget for this month"}
                </label>
                <span className="material-symbols-outlined text-primary-container text-[18px]">account_balance_wallet</span>
              </div>
              <div className="flex items-center justify-between">
                <input
                  id="input-budget"
                  type="text"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="bg-transparent font-headline-sm text-headline-sm text-on-surface font-semibold focus:outline-none w-full tracking-tight font-tabular-balance"
                />
                <span className="font-tabular-item text-tabular-item text-on-surface-variant font-semibold ml-2">
                  {currency}
                </span>
              </div>
            </div>

            {/* Input 3: Sadqa Goal */}
            <div className="group bg-surface-container-low focus-within:bg-surface-container-lowest rounded-2xl p-3.5 transition-all flex flex-col gap-1.5 border border-white/5 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <label className="font-label-md text-label-md text-secondary" htmlFor="input-sadqa">
                    {language === "ar-eg" ? "مستهدف الصدقة" : "Sadqa Goal"}
                  </label>
                  <span className="px-1.5 py-0.2 rounded bg-secondary/15 text-secondary font-label-sm text-label-sm font-semibold">
                    10% Standard
                  </span>
                </div>
                <span className="material-symbols-outlined text-secondary text-[18px]">volunteer_activism</span>
              </div>
              <div className="flex items-center justify-between">
                <input
                  id="input-sadqa"
                  type="text"
                  value={sadqaInput}
                  onChange={(e) => setSadqaInput(e.target.value)}
                  className="bg-transparent font-headline-sm text-headline-sm text-secondary font-semibold focus:outline-none w-full tracking-tight font-tabular-balance"
                />
                <span className="font-tabular-item text-tabular-item text-on-surface-variant font-semibold ml-2">
                  {currency}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Allowance Sweep Automation Card */}
        <div className="bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low rounded-2xl p-4 shadow-md flex flex-col gap-3 relative overflow-hidden border border-white/5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-secondary-container/20 text-secondary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">auto_fix_high</span>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <h2 className="font-title-md text-title-md text-on-surface font-semibold">
                  {language === "ar-eg" ? "تحويل المتبقي من الميزانية" : "Sweep September Allowance"}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-label-sm text-label-sm font-semibold">
                  End-of-Cycle
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                {language === "ar-eg" ? "المتبقي غير المنفق: " : "Unspent: "}
                <span className="font-semibold text-primary font-tabular-item">
                  {formatAmount(unspentAllowance)} {currency}
                </span>{" "}
                — {language === "ar-eg" ? "رحّلها لهدف ادخار بضغطة واحدة." : "move it into a goal in one tap."}
              </p>
            </div>
          </div>

          {/* Action Bar inside Sweep */}
          <div className="bg-surface-container-lowest rounded-2xl p-2 flex flex-col sm:flex-row items-stretch gap-2 mt-1 border border-white/5">
            <div className="flex items-center gap-2 px-3 py-2 bg-surface-container rounded-xl flex-1 border border-white/5">
              <span className="material-symbols-outlined text-on-surface-variant text-[18px]">
                subdirectory_arrow_right
              </span>
              <select
                value={sweepGoalId}
                onChange={(e) => setSweepGoalId(e.target.value)}
                className="bg-transparent font-body-md text-body-md text-on-surface focus:outline-none w-full cursor-pointer"
              >
                <option value="" className="bg-surface text-on-surface">
                  {language === "ar-eg" ? "اختر هدف الادخار..." : "Select destination goal..."}
                </option>
                {state.goals.map((g) => (
                  <option key={g.id} value={g.id} className="bg-surface text-on-surface">
                    {g.title} ({Math.round((g.currentAmount / g.targetAmount) * 100)}%)
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={handleSweepAllowance}
              disabled={!sweepGoalId || unspentAllowance <= 0}
              className={`px-5 py-2.5 rounded-xl font-label-md text-label-md font-semibold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all ${
                sweptSuccess
                  ? "bg-primary text-on-primary"
                  : "bg-primary-container text-on-primary-container shadow-[0_0_16px_rgba(0,245,160,0.3)]"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">bolt</span>
              <span>
                {sweptSuccess
                  ? (language === "ar-eg" ? "تم التحويل بنجاح!" : "Swept to Goal!")
                  : (language === "ar-eg" ? `تحويل ${formatAmount(unspentAllowance)} ${currency}` : `Sweep ${formatAmount(unspentAllowance)} ${currency}`)}
              </span>
            </button>
          </div>
        </div>

        {/* Savings Goals Section */}
        <div className="flex flex-col gap-3" id="goals">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
                {language === "ar-eg" ? "أهداف الادخار والتحويش" : "Savings Goals"}
              </h2>
              <span className="w-5 h-5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm flex items-center justify-center font-semibold">
                {state.goals.length}
              </span>
            </div>
            <Link href="/commitments" className="font-label-md text-label-md text-primary hover:underline flex items-center gap-0.5">
              <span>{language === "ar-eg" ? "إدارة الالتزامات والجمعيات" : "Commitments & Bills"}</span>
              <span className="material-symbols-outlined text-[16px]">chevron_right</span>
            </Link>
          </div>

          {/* Goal Empty State if no goals */}
          {state.goals.length === 0 && (
            <div className="p-6 rounded-2xl bg-surface-container-low flex flex-col items-center justify-center text-center gap-2 border border-white/5">
              <div className="w-12 h-12 rounded-2xl bg-surface-container-highest flex items-center justify-center text-primary-container">
                <span className="material-symbols-outlined text-[26px]">savings</span>
              </div>
              <p className="font-title-md text-title-md text-on-surface font-semibold">
                {t.dashboard.savingsGoalsTitle}
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-sm">
                {t.dashboard.noSavingsGoals}
              </p>
            </div>
          )}

          {/* Goal Cards */}
          {state.goals.map((goal) => {
            const pct = goal.targetAmount > 0 ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100)) : 0;
            const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);

            return (
              <div key={goal.id} className="bg-surface-container rounded-2xl p-4 flex flex-col gap-4 shadow-md border border-white/5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-surface-container-highest flex items-center justify-center text-primary-container shrink-0 border border-white/5">
                      <span className="material-symbols-outlined text-[24px]">
                        savings
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-title-md text-title-md text-on-surface font-semibold">{goal.title}</h3>
                        <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary-container font-label-sm text-label-sm font-semibold">
                          Active Target
                        </span>
                      </div>
                      <p className="font-body-sm text-body-sm text-on-surface-variant">
                        {goal.targetDate ? `Target: ${goal.targetDate}` : (language === "ar-eg" ? "هدف ادخار ذكي ومحدد" : "Custom Goal Target")}
                      </p>
                    </div>
                  </div>

                  {/* Circular Progress Ring */}
                  <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                    <svg className="w-12 h-12 transform -rotate-90" viewBox="0 0 36 36">
                      <path
                        className="text-surface-container-highest"
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.5"
                      />
                      <path
                        className="text-primary-container"
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="currentColor"
                        strokeDasharray={`${pct}, 100`}
                        strokeLinecap="round"
                        strokeWidth="3.5"
                      />
                    </svg>
                    <span className="absolute font-label-sm text-label-sm text-on-surface font-semibold font-tabular-item">
                      {pct}%
                    </span>
                  </div>
                </div>

                {/* Counter Bar */}
                <div className="bg-surface-container-lowest rounded-2xl p-3 flex flex-col gap-2 border border-white/5">
                  <div className="flex items-baseline justify-between">
                    <div className="flex items-baseline gap-1">
                      <span className="font-headline-sm text-headline-sm text-on-surface font-bold tracking-tight font-tabular-balance">
                        {formatAmount(goal.currentAmount)}
                      </span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant font-tabular-item">
                        / {formatAmount(goal.targetAmount)} {currency}
                      </span>
                    </div>
                    <span className="font-label-sm text-label-sm text-primary font-medium font-tabular-item">
                      {formatAmount(remaining)} {currency} {language === "ar-eg" ? "متبقية" : "to go"}
                    </span>
                  </div>
                  <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                    <div className="bg-primary-container h-full rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(0,245,160,0.5)]" style={{ width: `${pct}%` }}></div>
                  </div>
                </div>

                {/* Inline Quick Deposit + Edit + Delete */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 bg-surface-container-low rounded-xl px-3 py-2 flex items-center gap-2 border border-white/5">
                    <span className="material-symbols-outlined text-primary text-[18px]">add_circle</span>
                    <input
                      type="number"
                      placeholder="500"
                      value={quickDepositAmounts[goal.id] || ""}
                      onChange={(e) => setQuickDepositAmounts({ ...quickDepositAmounts, [goal.id]: e.target.value })}
                      className="bg-transparent font-body-md text-body-md text-on-surface focus:outline-none w-full font-tabular-item"
                    />
                    <span className="font-label-sm text-label-sm text-on-surface-variant font-semibold">{currency}</span>
                  </div>
                  <button
                    onClick={() => handleQuickDeposit(goal.id)}
                    className="px-4 py-2 bg-surface-container-high hover:bg-surface-container-highest text-primary font-label-md text-label-md font-semibold rounded-xl flex items-center gap-1 active:scale-95 transition-all border border-white/5"
                  >
                    <span>{language === "ar-eg" ? "إيداع" : "Deposit"}</span>
                  </button>
                  <button
                    onClick={() => handleOpenEditGoal(goal)}
                    className="p-2 text-on-surface-variant hover:text-primary transition-colors"
                    title={language === "ar-eg" ? "تعديل الهدف" : "Edit goal"}
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(language === "ar-eg" ? "هل أنت متأكد من حذف هذا الهدف؟" : "Are you sure you want to delete this goal?")) {
                        deleteGoal(goal.id);
                      }
                    }}
                    className="p-2 text-on-surface-variant hover:text-error transition-colors"
                    title={language === "ar-eg" ? "حذف الهدف" : "Delete goal"}
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              </div>
            );
          })}

          {/* New Goal Trigger */}
          <form onSubmit={handleCreateGoal} className="bg-surface-container-low rounded-2xl p-3 flex items-center justify-between gap-2 shadow-sm border border-white/5">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0 border border-white/5">
                <span className="material-symbols-outlined text-[20px]">add_task</span>
              </div>
              <input
                type="text"
                placeholder={language === "ar-eg" ? "أدخل هدف جديد (مثلاً: ماك بوك، عمرة، دهب)..." : "Create new goal (e.g. MacBook Pro, Umrah)..."}
                value={newGoalTitle}
                onChange={(e) => setNewGoalTitle(e.target.value)}
                className="bg-transparent font-body-md text-body-md text-on-surface placeholder-on-surface-variant/60 focus:outline-none w-full truncate"
              />
              <input
                type="number"
                placeholder="Target"
                value={newGoalTarget}
                onChange={(e) => setNewGoalTarget(e.target.value)}
                className="bg-surface-container px-2 py-1 rounded-lg text-on-surface text-sm w-20 focus:outline-none border border-white/5"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-surface-container-highest text-on-surface font-label-md text-label-md hover:bg-surface-bright transition-colors shrink-0 border border-white/5"
            >
              {language === "ar-eg" ? "إضافة" : "Create"}
            </button>
          </form>
        </div>

        {/* Custom Category Management Section */}
        <div className="bg-surface-container rounded-2xl p-4 flex flex-col gap-4 shadow-md border border-white/5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-surface-container-high flex items-center justify-center text-primary-container border border-white/5">
                <span className="material-symbols-outlined text-[22px]">category</span>
              </div>
              <div>
                <h2 className="font-title-md text-title-md text-on-surface font-semibold">
                  {language === "ar-eg" ? "تصنيفات المصروفات" : "Expense Categories"}
                </h2>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  {language === "ar-eg" ? "إضافة وإدارة تصنيفاتك المخصصة" : "Add and customize your categories"}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm font-semibold">
              {managedCategories.length} {language === "ar-eg" ? "تصنيف" : "categories"}
            </span>
          </div>

          {/* Add Category Form */}
          <form onSubmit={handleAddCategory} className="flex flex-col gap-3 p-3 rounded-xl bg-surface-container-low border border-white/5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder={language === "ar-eg" ? "اسم التصنيف الجديد (مثلاً: جيم، هدايا)..." : "New category name (e.g. Gym, Gifts)..."}
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className="flex-1 bg-surface-container px-3 py-2 rounded-xl text-on-surface text-sm border border-white/5 focus:outline-none focus:ring-1 focus:ring-primary-container"
              />
              <button
                type="submit"
                disabled={!newCategoryName.trim() || isAddingCategory}
                className="px-4 py-2 rounded-xl bg-primary-container text-on-primary-container font-label-md text-label-md font-semibold hover:opacity-95 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed shrink-0 shadow-[0_0_12px_rgba(0,245,160,0.3)]"
              >
                {language === "ar-eg" ? "إضافة" : "Add"}
              </button>
            </div>

            {/* Color Swatch Picker */}
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                {language === "ar-eg" ? "لون التصنيف:" : "Color:"}
              </span>
              {["#f43f5e", "#00d2ff", "#a855f7", "#00f5a0", "#f59e0b", "#ec4899", "#10b981", "#3b82f6", "#6366f1", "#14b8a6"].map((col) => (
                <button
                  type="button"
                  key={col}
                  onClick={() => setNewCategoryColor(col)}
                  className={`w-6 h-6 rounded-full transition-all ${
                    newCategoryColor === col ? "scale-125 ring-2 ring-white shadow-md" : "opacity-70 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </form>

          {/* Category Chips List */}
          <div className="flex flex-wrap gap-2">
            {managedCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-container-low border border-white/5 text-sm"
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color || "#00f5a0" }}></span>
                <span className="font-body-sm text-body-sm text-on-surface font-medium">{cat.name}</span>
                {!cat.isDefault && (
                  <button
                    onClick={() => handleDeleteCategory(cat.id)}
                    className="w-5 h-5 rounded-full flex items-center justify-center text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors -me-1"
                    title={language === "ar-eg" ? "حذف التصنيف" : "Delete category"}
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Primary Sticky Action Anchor */}
        <div className="pt-2 pb-2 flex flex-col gap-2">
          <button
            onClick={handleSaveCycleAndTargets}
            className="w-full py-4 px-4 rounded-2xl bg-primary-container text-on-primary-container font-headline-sm text-headline-sm font-semibold flex items-center justify-center gap-2 shadow-[0_0_24px_-4px_rgba(0,245,160,0.45)] active:scale-[0.98] transition-all"
          >
            <span className="material-symbols-outlined text-[22px]">verified</span>
            <span>{savedSuccess ? (language === "ar-eg" ? "تم الحفظ بنجاح!" : "Targets Saved!") : (language === "ar-eg" ? "حفظ الدورة والأهداف" : "Save Cycle & Targets")}</span>
          </button>
          <p className="font-label-sm text-label-sm text-on-surface-variant text-center">
            {language === "ar-eg" ? "تُطبّق التغييرات فوراً عبر جميع الحسابات والمعاملات الصوتية." : "Changes take effect immediately across all automated voice envelopes."}
          </p>
        </div>

        {/* Expandable Advanced Engine Drawer */}
        <div className="border-t border-white/5 pt-4 flex flex-col gap-3">
          <button
            onClick={() => setShowApiKeys(!showApiKeys)}
            className="flex items-center justify-between p-3 rounded-2xl bg-surface-container-low text-on-surface-variant hover:text-on-surface transition-colors border border-white/5"
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">smart_toy</span>
              <span className="font-label-md text-label-md font-semibold">
                {language === "ar-eg" ? "إعدادات مفاتيح الذكاء الاصطناعي (AI Keys)" : "AI Keys & Core Configuration"}
              </span>
            </div>
            <span className="material-symbols-outlined text-[18px]">
              {showApiKeys ? "expand_less" : "expand_more"}
            </span>
          </button>

          {showApiKeys && (
            <div className="p-4 rounded-2xl bg-surface-container-low border border-white/5 flex flex-col gap-4 animate-in fade-in duration-200">
              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">Groq API Key</label>
                <input
                  type="password"
                  value={groqKeyInput}
                  onChange={(e) => setGroqKeyInput(e.target.value)}
                  placeholder="gsk_..."
                  className="mt-1 w-full px-3 py-2 bg-surface-container rounded-xl text-on-surface font-mono text-sm border border-white/5 focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>

              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">Gemini API Key</label>
                <input
                  type="password"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder="AIzaSy..."
                  className="mt-1 w-full px-3 py-2 bg-surface-container rounded-xl text-on-surface font-mono text-sm border border-white/5 focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>

              <button
                onClick={async () => {
                  await setGroqKey(groqKeyInput);
                  await setGeminiKey(geminiKeyInput);
                  alert("API Keys saved successfully");
                }}
                className="py-2.5 px-4 rounded-xl bg-surface-container-high hover:bg-surface-container-highest text-primary font-semibold text-sm border border-white/5"
              >
                Save Keys
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Calibration Bottom Sheet Modal */}
      <CycleCalibrationModal
        isOpen={isCalibrateOpen}
        onClose={() => {
          setIsCalibrateOpen(false);
          if (activeCycle) {
            setIncomeInput(String(activeCycle.income));
            setBudgetInput(String(activeCycle.budget));
            setSadqaInput(String(activeCycle.sadqaGoal));
          }
        }}
      />

      {/* Edit Savings Goal Modal */}
      {editingGoal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-surface-container w-full max-w-md rounded-2xl p-5 border border-white/10 shadow-2xl flex flex-col gap-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary-container text-[22px]">savings</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  {language === "ar-eg" ? "تعديل هدف الادخار" : "Edit Savings Goal"}
                </h3>
              </div>
              <button
                onClick={() => setEditingGoal(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveGoalEdit} className="flex flex-col gap-3">
              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant mb-1 block font-semibold">
                  {language === "ar-eg" ? "اسم الهدف" : "Goal Title"}
                </label>
                <input
                  type="text"
                  value={editGoalTitle}
                  onChange={(e) => setEditGoalTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-surface-container-low rounded-xl text-on-surface text-sm border border-white/10 focus:outline-none focus:ring-1 focus:ring-primary-container"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-label-sm text-label-sm text-on-surface-variant mb-1 block font-semibold">
                    {language === "ar-eg" ? "المبلغ المستهدف" : "Target Amount"}
                  </label>
                  <input
                    type="number"
                    value={editGoalTarget}
                    onChange={(e) => setEditGoalTarget(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-surface-container-low rounded-xl text-on-surface text-sm border border-white/10 focus:outline-none focus:ring-1 focus:ring-primary-container font-tabular-item"
                    required
                  />
                </div>

                <div>
                  <label className="font-label-sm text-label-sm text-on-surface-variant mb-1 block font-semibold">
                    {language === "ar-eg" ? "المبلغ المحوش حالياً" : "Current Amount"}
                  </label>
                  <input
                    type="number"
                    value={editGoalCurrent}
                    onChange={(e) => setEditGoalCurrent(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-surface-container-low rounded-xl text-on-surface text-sm border border-white/10 focus:outline-none focus:ring-1 focus:ring-primary-container font-tabular-item"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant mb-1 block font-semibold">
                  {language === "ar-eg" ? "تاريخ الإنجاز المستهدف (اختياري)" : "Target Date (Optional)"}
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dec 2026"
                  value={editGoalDate}
                  onChange={(e) => setEditGoalDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-surface-container-low rounded-xl text-on-surface text-sm border border-white/10 focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>

              <div className="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setEditingGoal(null)}
                  className="px-4 py-2 rounded-xl text-on-surface-variant hover:text-on-surface text-sm font-medium"
                >
                  {language === "ar-eg" ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary-container text-on-primary-container font-semibold text-sm shadow-[0_0_16px_rgba(0,245,160,0.3)] hover:opacity-95 transition-opacity"
                >
                  {language === "ar-eg" ? "حفظ التعديلات" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
