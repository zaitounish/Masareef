"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useStore,
  useActiveCycle,
  useCycleDashboardData,
} from "@/lib/store";
import {
  CATEGORY_COLORS,
  formatAmount,
  BudgetCycle,
} from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";

const categoryTranslations: Record<string, string> = {
  Food: "أكل وشرب 🍔",
  Transportation: "مواصلات وأوبر 🚗",
  Lifestyle: "خروجات وحياة ☕",
  "Not a necessity": "كماليات وفرفشة ✨",
  Sadqa: "صدقة وخير 🤲",
  "Not Settled": "معلقة ⏳",
  Instalments: "أقساط 💳",
  Bills: "فواتير واشتراكات 🧾",
  "Gam'eya": "جمعيات 👥",
  Pharmacy: "صيدلية وعلاج 💊",
  Groceries: "سوبرماركت 🛒",
};

const categoryColorPalette: Record<string, string> = {
  Food: "#f43f5e",
  Transportation: "#00d2ff",
  Lifestyle: "#a855f7",
  "Not a necessity": "#e11d48",
  Sadqa: "#f59e0b",
  Pharmacy: "#ec4899",
  Groceries: "#10b981",
  Bills: "#3b82f6",
  Instalments: "#6366f1",
  "Gam'eya": "#14b8a6",
  "Not Settled": "#64748b",
};

export default function Dashboard() {
  const router = useRouter();
  const { state, setCurrency } = useStore();
  const activeCycle = useActiveCycle();
  const { language, t } = useTranslation();
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const { totals, breakdown, pacing } = useCycleDashboardData(activeCycle?.id ?? "");

  // Real calculations
  const currency = state.currency || "EGP";
  const daysInMonth = pacing.daysInMonth || 30;
  const daysElapsed = Math.min(daysInMonth, Math.max(1, pacing.daysElapsed || 1));
  const daysRemaining = Math.max(1, daysInMonth - daysElapsed);

  // Safe disposable liquidity
  const remainingLiquidity = totals.remaining;
  const incomePool = totals.income > 0 ? totals.income : (totals.budget > 0 ? totals.budget : 0);
  const spentAmount = totals.spent;
  const budgetAmount = totals.budget > 0 ? totals.budget : incomePool;
  const spentPercent = budgetAmount > 0 ? Math.min(100, Math.round((spentAmount / budgetAmount) * 1000) / 10) : 0;
  const surplusRatio = Math.max(0, Math.round((100 - spentPercent) * 10) / 10);

  // Pacing status & burn rate
  const idealDailyBurn = budgetAmount > 0 ? Math.round(budgetAmount / daysInMonth) : 0;
  const currentDailyBurn = Math.round(spentAmount / daysElapsed);
  const recommendedDailyTarget = Math.max(0, Math.round(remainingLiquidity / daysRemaining));
  const isOverPaced = idealDailyBurn > 0 && currentDailyBurn > idealDailyBurn && spentAmount > (idealDailyBurn * daysElapsed);
  const overPaceAmount = Math.max(0, Math.round(spentAmount - (idealDailyBurn * daysElapsed)));

  // Fallback pacing points if cycle not initialized yet
  const chartPoints = useMemo(() => {
    if (pacing.points && pacing.points.length > 0) return pacing.points;
    if (budgetAmount > 0) {
      const pts = [];
      for (let day = 1; day <= daysInMonth; day++) {
        const ideal = Math.max(0, Math.round(budgetAmount * (1 - day / daysInMonth)));
        pts.push({
          day: String(day),
          ideal,
          remaining: day <= daysElapsed ? Math.max(0, Math.round(budgetAmount - (spentAmount / daysElapsed) * day)) : null,
        });
      }
      return pts;
    }
    return [];
  }, [pacing.points, budgetAmount, daysInMonth, daysElapsed, spentAmount]);

  // Sadqa telemetry
  const sadqaGoal = totals.sadqaGoal > 0 ? totals.sadqaGoal : Math.round(incomePool * 0.1);
  const sadqaActual = totals.sadqaSpent;
  const sadqaPercent = sadqaGoal > 0 ? Math.min(100, Math.round((sadqaActual / sadqaGoal) * 100)) : 0;
  const sadqaRemaining = Math.max(0, sadqaGoal - sadqaActual);

  // Goals
  const primaryGoal = state.goals && state.goals.length > 0 ? state.goals[0] : null;
  const goalProgress = primaryGoal && primaryGoal.targetAmount > 0
    ? Math.min(100, Math.round((primaryGoal.currentAmount / primaryGoal.targetAmount) * 100))
    : 0;

  // Donut chart SVG segments calculation
  const donutTotal = totals.spent;
  const circumference = 2 * Math.PI * 48; // r=48 -> ~301.59
  
  const displayBreakdown = useMemo(() => {
    return breakdown.slice(0, 6);
  }, [breakdown]);

  const donutSegments = useMemo(() => {
    let acc = 0;
    const offsets: number[] = [];
    for (const item of displayBreakdown) {
      offsets.push(acc);
      acc += item.percent;
    }
    return displayBreakdown.map((item, idx) => {
      const strokeDasharray = `${(item.percent / 100) * circumference} ${circumference}`;
      const strokeDashoffset = -((offsets[idx] / 100) * circumference);
      const color = categoryColorPalette[item.category] || CATEGORY_COLORS[item.category] || "#8b5cf6";
      return {
        ...item,
        color,
        strokeDasharray,
        strokeDashoffset,
      };
    });
  }, [displayBreakdown, circumference]);

  const currentDateStr = useMemo(() => {
    const d = new Date();
    return d.toLocaleDateString(language === "ar-eg" ? "ar-EG" : "en-US", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }, [language]);

  return (
    <main className="flex flex-col relative w-full pt-20 pb-32 bg-surface">
      <div className="flex flex-col w-full px-4 gap-4">
        {/* Ambient Atmospheric Glows */}
        <div className="relative w-full">
          <div className="absolute -top-10 right-4 w-48 h-48 bg-primary-container/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute top-48 -left-8 w-44 h-44 bg-secondary/10 rounded-full blur-3xl pointer-events-none"></div>

          {/* Hero Card: Liquidity & Monthly Balance Envelope */}
          <section className="relative w-full rounded-2xl bg-surface-container p-6 shadow-xl overflow-hidden border border-white/5">
            {/* Faint Radial Background Sheen */}
            <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-primary-container/10 via-transparent to-transparent pointer-events-none"></div>

            {/* Top Row: Date Pill & Currency Toggle */}
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-high border border-white/5">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse"></span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  {currentDateStr}
                </span>
              </div>
              <div className="inline-flex p-0.5 rounded-full bg-surface-container-lowest border border-white/5">
                <button
                  onClick={() => setCurrency("EGP")}
                  className={`px-2.5 py-0.5 rounded-full font-label-sm text-label-sm transition-all ${
                    currency === "EGP"
                      ? "bg-surface-container-high text-primary font-semibold shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  EGP
                </button>
                <button
                  onClick={() => setCurrency("USD")}
                  className={`px-2.5 py-0.5 rounded-full font-label-sm text-label-sm transition-all ${
                    currency === "USD"
                      ? "bg-surface-container-high text-primary font-semibold shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  USD
                </button>
              </div>
            </div>

            {/* Balance Telemetry */}
            <div className="flex flex-col mb-5">
              <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider">
                {language === "ar-eg" ? "صافي السيولة المتبقية" : "Remaining Safe Liquidity"}
              </span>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="font-display-hero-mobile text-display-hero-mobile text-primary-container font-bold tracking-tight font-tabular-balance">
                  {formatAmount(remainingLiquidity)}
                </span>
                <span className="font-title-md text-title-md text-primary font-medium">
                  {currency}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-1 text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary-fixed-dim">trending_up</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  {language === "ar-eg" ? "إجمالي الدخل المتاح" : "Income pool"}{" "}
                  <span className="text-on-surface font-semibold font-tabular-item">
                    {formatAmount(incomePool)} {currency}
                  </span>
                </span>
              </div>
            </div>

            {/* Linear Dual Telemetry Progress Meter */}
            <div className="w-full bg-surface-container-lowest rounded-full h-2.5 p-0.5 mb-4 overflow-hidden relative border border-white/5">
              <div className="flex h-full w-full rounded-full overflow-hidden">
                <div
                  className="bg-error h-full transition-all duration-700"
                  style={{ width: `${Math.min(100, spentPercent)}%` }}
                  title={`Spent: ${formatAmount(spentAmount)} ${currency}`}
                ></div>
                <div
                  className="bg-primary-container h-full transition-all duration-700 shadow-[0_0_12px_rgba(0,245,160,0.6)]"
                  style={{ width: `${Math.max(0, 100 - spentPercent)}%` }}
                  title={`Remaining: ${formatAmount(remainingLiquidity)} ${currency}`}
                ></div>
              </div>
            </div>

            {/* Metrics Dual Split Bar */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="flex flex-col p-3 rounded-xl bg-surface-container-high/60 border border-white/5">
                <div className="flex items-center gap-1 text-error mb-0.5">
                  <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
                  <span className="font-label-sm text-label-sm font-semibold uppercase">
                    {language === "ar-eg" ? "إجمالي المصروف" : "Total Spent"}
                  </span>
                </div>
                <span className="font-tabular-balance text-headline-sm text-on-surface font-bold">
                  {formatAmount(spentAmount)}{" "}
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-normal">
                    {currency}
                  </span>
                </span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  {spentPercent}% {language === "ar-eg" ? "من الميزانية" : "of monthly budget"}
                </span>
              </div>

              <div className="flex flex-col p-3 rounded-xl bg-surface-container-high/60 border border-white/5">
                <div className="flex items-center gap-1 text-primary-container mb-0.5">
                  <span className="material-symbols-outlined text-[15px]">savings</span>
                  <span className="font-label-sm text-label-sm font-semibold uppercase">
                    {language === "ar-eg" ? "نسبة الأمان" : "Surplus Ratio"}
                  </span>
                </div>
                <span className="font-tabular-balance text-headline-sm text-primary-container font-bold">
                  {surplusRatio}%
                </span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  {daysRemaining} {language === "ar-eg" ? "يوم للتجديد" : "days to rollover"}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Budget Pacing Section (Rich Interactive Chart matching user specs) */}
        <section className="w-full rounded-2xl bg-surface-container p-5 shadow-lg relative overflow-hidden border border-white/5">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[22px]">show_chart</span>
              <h2 className="font-title-md text-title-md text-on-surface font-semibold">
                {language === "ar-eg" ? "معدل استهلاك الميزانية" : "Budget Pacing"}
              </h2>
            </div>
            <span className={`px-2.5 py-0.5 rounded-full font-label-sm text-label-sm font-semibold ${isOverPaced ? "bg-error-container/60 text-on-error-container" : "bg-primary-container/15 text-primary"}`}>
              {language === "ar-eg" ? `يوم ${Math.min(daysInMonth, daysElapsed)} من ${daysInMonth}` : `Day ${Math.min(daysInMonth, daysElapsed)} of ${daysInMonth}`}
            </span>
          </div>

          {/* Metric Sub-header */}
          <div className="flex flex-col gap-0.5 mb-3">
            <p className={`font-label-md text-sm font-bold uppercase tracking-wider ${isOverPaced ? "text-error" : "text-primary"}`}>
              {pacing.paceDelta !== null
                ? pacing.paceDelta >= 0
                  ? `${formatAmount(pacing.paceDelta)} ${currency} ${language === "ar-eg" ? "تحت سقف الصرف (وفر)" : "UNDER PACE"}`
                  : `${formatAmount(Math.abs(pacing.paceDelta))} ${currency} ${language === "ar-eg" ? "فوق سقف الصرف" : "OVER PACE"}`
                : isOverPaced
                ? `${formatAmount(overPaceAmount)} ${currency} ${language === "ar-eg" ? "فوق سقف الصرف" : "OVER PACE"}`
                : (language === "ar-eg" ? "المعدل منضبط وممتاز" : "OPTIMAL TEMPO")}
            </p>
            <p className="font-body-sm text-sm text-on-surface-variant">
              {language === "ar-eg" ? "الإنفاق الآمن الموصى به: " : "Safe to spend: "}
              <span className="font-semibold text-on-surface font-tabular-item">
                ≈ {formatAmount(pacing.safeDailySpend ?? recommendedDailyTarget)} {currency}
              </span>
              {" "}
              {language === "ar-eg"
                ? (daysRemaining === 1
                    ? "ليوم واحد متبقي."
                    : daysRemaining <= 10
                    ? `يومياً للـ ${daysRemaining} أيام المتبقية.`
                    : `يومياً للـ ${daysRemaining} يوماً متبقياً.`)
                : `/ day for the rest of the month.`}
            </p>
          </div>

          {/* Line Chart */}
          <div className="w-full h-52 relative pt-2">
            {isMounted && chartPoints.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke="#86948a"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: "rgba(255, 255, 255, 0.08)" }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    stroke="#86948a"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    domain={[0, Math.max(1000, budgetAmount > 0 ? budgetAmount : 10000)]}
                    tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#1c2026",
                      borderColor: "rgba(255, 255, 255, 0.1)",
                      borderRadius: "12px",
                      boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5)",
                    }}
                    itemStyle={{ color: "#dfe2eb", fontSize: "12px" }}
                    labelStyle={{ color: "#4edea3", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}
                    formatter={(val, name) => [
                      val !== null && val !== undefined ? `${formatAmount(Number(val))} ${currency}` : null,
                      name === "ideal"
                        ? (language === "ar-eg" ? "المعدل المثالي" : "Ideal remaining")
                        : (language === "ar-eg" ? "المتبقي الفعلي" : "Actual remaining")
                    ]}
                    labelFormatter={(label) => `${language === "ar-eg" ? "يوم" : "Day"} ${label}`}
                  />
                  <Line
                    type="monotone"
                    dataKey="ideal"
                    stroke="#86948a"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="remaining"
                    stroke={isOverPaced ? "#ffb4ab" : "#4edea3"}
                    strokeWidth={2.5}
                    dot={{
                      r: 4,
                      fill: isOverPaced ? "#ffb4ab" : "#6ffbbe",
                      stroke: isOverPaced ? "#93000a" : "#003824",
                      strokeWidth: 2,
                    }}
                    activeDot={{
                      r: 6,
                      fill: isOverPaced ? "#ffb4ab" : "#10b981",
                      stroke: "#ffffff",
                      strokeWidth: 2,
                    }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-4 gap-2 text-on-surface-variant">
                <span className="material-symbols-outlined text-[28px] text-primary/60">query_stats</span>
                <p className="text-body-sm font-medium">
                  {language === "ar-eg" ? "حدد ميزانية الدورة لتفعيل مسار الصرف التفاعلي" : "Set a monthly budget to activate pacing telemetry"}
                </p>
                <Link
                  href="/settings"
                  className="px-3 py-1.5 rounded-xl bg-surface-container-high text-primary hover:bg-surface-bright text-label-sm font-semibold transition-colors border border-white/5"
                >
                  {language === "ar-eg" ? "تحديد الميزانية" : "Set Budget"}
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* Sadqa & Barakah Allocation Card (Cultural Pillar Widget) */}
        <section className="w-full rounded-2xl bg-surface-container p-4 shadow-md relative overflow-hidden border border-white/5">
          <div className="absolute -right-6 -bottom-6 w-32 h-32 bg-secondary/10 rounded-full blur-2xl pointer-events-none"></div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-secondary-container/30 text-secondary flex items-center justify-center">
                <span className="material-symbols-outlined text-[18px]">volunteer_activism</span>
              </div>
              <div>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold leading-none">
                  {language === "ar-eg" ? "الصدقة والبركة" : "Sadqa & Barakah"}
                </h3>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {language === "ar-eg" ? "المستهدف الشهري (10%)" : "Monthly Allocation Goal (10%)"}
                </span>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-secondary-fixed/20 text-secondary-fixed-dim font-label-sm text-label-sm font-semibold">
              {sadqaPercent}% {language === "ar-eg" ? "مكتمل" : "Done"}
            </span>
          </div>

          {/* Interactive Progress Info */}
          <div className="flex items-baseline justify-between mt-3 mb-1.5">
            <div className="flex items-baseline gap-1">
              <span className="font-tabular-balance text-tabular-balance text-secondary font-bold">
                {formatAmount(sadqaActual)}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant font-tabular-item">
                / {formatAmount(sadqaGoal)} {currency}
              </span>
            </div>
            <span className="font-label-sm text-label-sm text-secondary-fixed">
              {formatAmount(sadqaRemaining)} {currency} {language === "ar-eg" ? "متبقي" : "remaining"}
            </span>
          </div>

          {/* Amber Glow Bar */}
          <div className="w-full bg-surface-container-lowest rounded-full h-2 overflow-hidden relative border border-white/5">
            <div
              className="h-full bg-secondary rounded-full shadow-[0_0_12px_rgba(255,198,64,0.7)] transition-all duration-700"
              style={{ width: `${sadqaPercent}%` }}
            ></div>
          </div>

          <div className="flex items-center justify-between mt-3 pt-1 text-on-surface-variant text-body-sm">
            <span>{language === "ar-eg" ? "نية الصدقة والبركة مستمرة" : "Blessing your wealth & surplus"}</span>
            <Link
              href="/add"
              className="flex items-center gap-1 font-label-sm text-label-sm text-secondary hover:text-secondary-fixed-dim transition-colors"
            >
              <span>{language === "ar-eg" ? "إخراج صدقة" : "Contribute"}</span>
              <span className="material-symbols-outlined text-[14px]">north_east</span>
            </Link>
          </div>
        </section>

        {/* Interactive Category Breakdown Card */}
        <section className="w-full rounded-2xl bg-surface-container p-6 shadow-md flex flex-col gap-4 border border-white/5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
                {language === "ar-eg" ? "توزيع المصروفات" : "Spend Distribution"}
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                {language === "ar-eg" ? "تحليل الفئات للدورة الحالية" : "Telemetry by spending category"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Link
                href="/master-sheet"
                className="px-3 py-1 rounded-full bg-surface-container-high text-primary font-label-sm text-label-sm hover:bg-surface-bright transition-colors border border-white/5"
              >
                {language === "ar-eg" ? "التقرير الشامل" : "Master Report"}
              </Link>
              <Link
                href="/history"
                className="px-3 py-1 rounded-full bg-surface-container-high text-on-surface font-label-sm text-label-sm hover:bg-surface-bright transition-colors border border-white/5"
              >
                {language === "ar-eg" ? "التفاصيل" : "Insights"}
              </Link>
            </div>
          </div>

          {/* Visual Donut Chart + Legend Split */}
          {displayBreakdown.length === 0 ? (
            <div className="p-6 rounded-xl bg-surface-container-low flex flex-col items-center justify-center text-center gap-2 border border-white/5">
              <span className="material-symbols-outlined text-[32px] text-on-surface-variant/40">pie_chart</span>
              <p className="font-body-md text-body-md text-on-surface font-semibold">
                {t.dashboard.noSpending}
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                {language === "ar-eg" ? "اضغط على زرار المايك وسجّل أول مصروف بالصوت" : "Tap the mic button to log your first voice expense"}
              </p>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-6">
              {/* Inline SVG Donut Chart with Radiant Centers */}
              <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" fill="none" r="48" stroke="#1c2b3c" strokeWidth="12" />
                  {donutSegments.map((seg, i) => (
                    <circle
                      key={i}
                      cx="60"
                      cy="60"
                      fill="none"
                      r="48"
                      stroke={seg.color}
                      strokeDasharray={seg.strokeDasharray}
                      strokeDashoffset={seg.strokeDashoffset}
                      strokeLinecap="round"
                      strokeWidth="12"
                      className="transition-all duration-500"
                    />
                  ))}
                </svg>
                {/* Donut Center Text */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="font-headline-sm text-headline-sm font-bold text-on-surface tracking-tight font-tabular-balance">
                    {formatAmount(donutTotal)}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">
                    {currency} Total
                  </span>
                </div>
              </div>

              {/* Categories Mini Legend with Modern Jewel Tones */}
              <div className="grid grid-cols-2 w-full gap-x-4 gap-y-2">
                {donutSegments.map((item, i) => (
                  <div key={i} className="flex items-center justify-between p-2 rounded-xl bg-surface-container-low border border-white/5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm" style={{ backgroundColor: item.color }}></span>
                      <span className="font-body-sm text-body-sm text-on-surface truncate">
                        {categoryTranslations[item.category] || item.category}
                      </span>
                    </div>
                    <span className="font-label-sm text-label-sm text-on-surface-variant font-semibold font-tabular-item">
                      {item.percent}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Savings Goals Preview (Kinetic Milestone Widget) */}
        <section className="w-full rounded-2xl bg-surface-container p-4 shadow-md border border-white/5" id="goals-section">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-surface-container-highest flex items-center justify-center text-primary-container">
                <span className="material-symbols-outlined text-[20px]">flag</span>
              </div>
              <div>
                <h4 className="font-title-md text-title-md text-on-surface font-semibold leading-none">
                  {language === "ar-eg" ? "أهداف الادخار والتحويش" : "Savings Goals"}
                </h4>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {state.goals.length} {language === "ar-eg" ? "أهداف نشطة" : "active target(s)"}
                </span>
              </div>
            </div>
            <Link
              href="/settings"
              className="flex items-center gap-1 px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label-sm text-label-sm font-semibold hover:opacity-95 transition-opacity shadow-[0_0_16px_rgba(0,245,160,0.3)]"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              <span>{language === "ar-eg" ? "إضافة هدف" : "Quick Add"}</span>
            </Link>
          </div>

          {/* Goal Card Item or Real Empty State */}
          {!primaryGoal ? (
            <div className="p-4 rounded-xl bg-surface-container-high/40 flex flex-col items-center justify-center text-center gap-3 border border-white/5 py-6">
              <div className="w-11 h-11 rounded-2xl bg-surface-container-highest flex items-center justify-center text-primary-container">
                <span className="material-symbols-outlined text-[22px]">savings</span>
              </div>
              <div className="flex flex-col gap-1 max-w-xs">
                <p className="font-title-md text-title-md text-on-surface font-semibold">
                  {t.dashboard.savingsGoalsTitle}
                </p>
                <p className="font-body-sm text-body-sm text-on-surface-variant font-medium">
                  {t.dashboard.noSavingsGoals}
                </p>
              </div>
              <Link
                href="/settings"
                className="px-4 py-1.5 rounded-full bg-primary-container text-on-primary-container font-label-sm text-label-sm font-semibold hover:opacity-95 transition-opacity shadow-[0_0_14px_rgba(0,245,160,0.3)]"
              >
                {t.dashboard.createGoal}
              </Link>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-surface-container-high/70 flex flex-col gap-2 border border-white/5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-surface-container-lowest flex items-center justify-center shrink-0 text-primary-container">
                    <span className="material-symbols-outlined text-[22px]">
                      savings
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="font-tabular-item text-tabular-item text-on-surface truncate leading-tight">
                      {primaryGoal.title}
                    </p>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      {primaryGoal.targetDate ? `Target: ${primaryGoal.targetDate}` : (language === "ar-eg" ? "هدف تحويش نشط" : "Active Target")}
                    </span>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <span className="font-tabular-item text-tabular-item text-primary-container font-bold">
                    {formatAmount(primaryGoal.currentAmount)}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant block">
                    / {formatAmount(primaryGoal.targetAmount)} {currency}
                  </span>
                </div>
              </div>

              {/* Segmented Bar Meter */}
              <div className="w-full bg-surface-container-lowest rounded-full h-2 overflow-hidden relative border border-white/5">
                <div
                  className="h-full bg-primary-container rounded-full shadow-[0_0_10px_rgba(0,245,160,0.5)] transition-all duration-500"
                  style={{ width: `${goalProgress}%` }}
                ></div>
              </div>

              <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-label-sm">
                <span>{goalProgress}% {language === "ar-eg" ? "مكتمل" : "accumulated"}</span>
                <span className="text-primary font-semibold">
                  {formatAmount(Math.max(0, primaryGoal.targetAmount - primaryGoal.currentAmount))} {currency} {language === "ar-eg" ? "متبقية" : "to go"}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
