"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { formatAmount } from "@/lib/types";
import { getAllTimeMonthlySummary, MasterSheetSummary, MonthlyRecord } from "@/lib/actions";

export default function MasterSheetPage() {
  const { state } = useStore();
  const { t, language } = useTranslation();
  const [summary, setSummary] = useState<MasterSheetSummary | null>(null);
  const [, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const loadSummary = async () => {
    try {
      setLoading(true);
      const data = await getAllTimeMonthlySummary();
      setSummary(data);
    } catch (err) {
      console.error("Failed to load master sheet summary:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
  }, [state.transactions.length, state.monthlySettings]);

  // Client fallback aggregation if offline or unauthenticated
  const clientFallback = useMemo<MasterSheetSummary>(() => {
    const txs = state.transactions;
    const monthsMap = new Map<string, typeof txs>();

    for (const tx of txs) {
      const m = tx.date.slice(0, 7);
      if (!monthsMap.has(m)) monthsMap.set(m, []);
      monthsMap.get(m)!.push(tx);
    }

    let totalSpentSum = 0;
    let totalSadqaSum = 0;
    let totalIncomeSum = 0;
    const records: MonthlyRecord[] = [];

    const allMonths = Array.from(
      new Set([...Array.from(monthsMap.keys()), ...Object.keys(state.monthlySettings)])
    ).sort().reverse();

    for (const m of allMonths) {
      const monthTxs = monthsMap.get(m) || [];
      const spent = monthTxs.reduce((sum, tx) => sum + tx.amount, 0);
      const sadqa = monthTxs
        .filter((tx) => tx.category === "Sadqa" || tx.category.includes("صدقة"))
        .reduce((sum, tx) => sum + tx.amount, 0);

      const setting = state.monthlySettings[m] || { income: 0, budget: 0, sadqaGoal: 0 };
      const inc = setting.income || 0;
      const bud = setting.budget || inc;
      const sadqaGoal = setting.sadqaGoal || 0;
      const net = inc - spent;

      totalSpentSum += spent;
      totalSadqaSum += sadqa;
      totalIncomeSum += inc;

      // Find top category
      const catTotals: Record<string, number> = {};
      for (const tx of monthTxs) {
        catTotals[tx.category] = (catTotals[tx.category] || 0) + tx.amount;
      }
      let topCat: { name: string; amount: number } | null = null;
      for (const [catName, amt] of Object.entries(catTotals)) {
        if (!topCat || amt > topCat.amount) {
          topCat = { name: catName, amount: amt };
        }
      }

      records.push({
        month: m,
        monthNameAr: m,
        monthNameEn: m,
        income: inc,
        budget: bud,
        sadqaGoal,
        totalSpent: spent,
        netBalance: net,
        savingsRate: inc > 0 ? Math.round(((inc - spent) / inc) * 100) : 0,
        transactionCount: monthTxs.length,
        topCategory: topCat,
        categoryBreakdown: catTotals,
        commitmentsTotal: 0,
      });
    }

    const totalMonthsCount = records.length || 1;
    return {
      lifetime: {
        allTimeSpent: totalSpentSum,
        allTimeIncome: totalIncomeSum,
        allTimeNet: totalIncomeSum - totalSpentSum,
        allTimeSadqa: totalSadqaSum,
        totalMonthsCount: records.length,
        avgMonthlySpend: Math.round(totalSpentSum / totalMonthsCount),
        totalTransactions: txs.length,
      },
      months: records,
      allCategories: {},
    };
  }, [state.transactions, state.monthlySettings]);

  const activeData = summary && summary.months.length > 0 ? summary : clientFallback;

  // Filtered transactions for selected month drilldown
  const selectedMonthTransactions = useMemo(() => {
    if (!selectedMonth) return [];
    return state.transactions
      .filter((tx) => tx.date.startsWith(selectedMonth))
      .filter((tx) =>
        searchQuery
          ? tx.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
            tx.category.toLowerCase().includes(searchQuery.toLowerCase())
          : true
      )
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [selectedMonth, state.transactions, searchQuery]);

  // Export Complete Master Sheet to CSV with UTF-8 BOM
  const exportCSV = () => {
    const BOM = "\uFEFF";
    const headers =
      language === "ar-eg"
        ? ["التاريخ", "الوصف", "الفئة", "المبلغ", "العملة", "الشهر"]
        : ["Date", "Description", "Category", "Amount", "Currency", "Month"];

    const rows = state.transactions.map((tx) => [
      tx.date.split("T")[0],
      `"${tx.description.replace(/"/g, '""')}"`,
      `"${tx.category}"`,
      tx.amount,
      state.currency,
      tx.date.slice(0, 7),
    ]);

    const csvContent =
      BOM + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `Masareef_Master_Sheet_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-6 px-4 pt-20 pb-32 relative z-10">
      {/* Header with Title & Export Button */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="material-symbols-outlined text-primary text-[28px]">
              table_chart
            </span>
            <h2 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
              {t.masterSheet.title}
            </h2>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {t.masterSheet.subtitle}
          </p>
        </div>

        <button
          onClick={exportCSV}
          disabled={state.transactions.length === 0}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-surface-container-high hover:bg-surface-variant border border-outline-variant/40 text-on-surface transition-all active:scale-95 shadow-sm text-sm font-semibold disabled:opacity-50"
          title={t.masterSheet.exportCsv}
        >
          <span className="material-symbols-outlined text-[18px] text-primary">
            file_download
          </span>
          <span>{t.masterSheet.exportCsv}</span>
        </button>
      </section>

      {/* Lifetime Stats KPI Grid (Stitch Aesthetic) */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Total Spent */}
        <div className="bg-surface-container rounded-2xl p-4 border border-outline-variant/30 flex flex-col gap-1 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs text-on-surface-variant font-semibold">
              {t.masterSheet.allTimeSpent}
            </span>
            <span className="w-7 h-7 rounded-lg bg-surface-container-high text-primary flex items-center justify-center text-sm material-symbols-outlined">
              payments
            </span>
          </div>
          <div className="mt-2">
            <span className="font-mono-data text-xl md:text-2xl font-bold text-on-surface">
              {formatAmount(activeData.lifetime.allTimeSpent)}
            </span>
            <span className="text-xs text-on-surface-variant ms-1 font-semibold">
              {state.currency}
            </span>
          </div>
        </div>

        {/* Total Income */}
        <div className="bg-surface-container rounded-2xl p-4 border border-outline-variant/30 flex flex-col gap-1 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs text-on-surface-variant font-semibold">
              {t.masterSheet.allTimeIncome}
            </span>
            <span className="w-7 h-7 rounded-lg bg-surface-container-high text-primary flex items-center justify-center text-sm material-symbols-outlined">
              account_balance
            </span>
          </div>
          <div className="mt-2">
            <span className="font-mono-data text-xl md:text-2xl font-bold text-on-surface">
              {formatAmount(activeData.lifetime.allTimeIncome)}
            </span>
            <span className="text-xs text-on-surface-variant ms-1 font-semibold">
              {state.currency}
            </span>
          </div>
        </div>

        {/* Net Savings */}
        <div className="bg-surface-container rounded-2xl p-4 border border-outline-variant/30 flex flex-col gap-1 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs text-on-surface-variant font-semibold">
              {t.masterSheet.allTimeNet}
            </span>
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm material-symbols-outlined ${
                activeData.lifetime.allTimeNet >= 0
                  ? "bg-secondary/15 text-secondary"
                  : "bg-error/15 text-error"
              }`}
            >
              {activeData.lifetime.allTimeNet >= 0 ? "savings" : "trending_down"}
            </span>
          </div>
          <div className="mt-2">
            <span
              className={`font-mono-data text-xl md:text-2xl font-bold ${
                activeData.lifetime.allTimeNet >= 0 ? "text-secondary" : "text-error"
              }`}
            >
              {formatAmount(activeData.lifetime.allTimeNet)}
            </span>
            <span className="text-xs text-on-surface-variant ms-1 font-semibold">
              {state.currency}
            </span>
          </div>
        </div>

        {/* Total Sadaqah */}
        <div className="bg-surface-container rounded-2xl p-4 border border-outline-variant/30 flex flex-col gap-1 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs text-secondary font-semibold">
              {t.masterSheet.allTimeSadqa}
            </span>
            <span className="w-7 h-7 rounded-lg bg-secondary/15 text-secondary flex items-center justify-center text-sm material-symbols-outlined">
              volunteer_activism
            </span>
          </div>
          <div className="mt-2">
            <span className="font-mono-data text-xl md:text-2xl font-bold text-secondary">
              {formatAmount(activeData.lifetime.allTimeSadqa)}
            </span>
            <span className="text-xs text-on-surface-variant ms-1 font-semibold">
              {state.currency}
            </span>
          </div>
        </div>
      </section>

      {/* Month-by-Month Matrix */}
      <section className="bg-surface-container rounded-2xl p-4 md:p-6 border border-outline-variant/30 shadow-md flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[22px]">
              calendar_month
            </span>
            <h3 className="font-title-md text-title-md text-on-surface font-bold">
              {language === "ar-eg" ? "سجل الشهور المالي" : "Monthly Breakdown Matrix"}
            </h3>
          </div>
          <span className="text-xs text-on-surface-variant font-medium">
            {activeData.months.length}{" "}
            {t.masterSheet.monthsTracked}
          </span>
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-outline-variant/40 text-xs text-on-surface-variant font-semibold">
                <th className="py-3 px-3 text-start">{t.masterSheet.monthHeader}</th>
                <th className="py-3 px-3 text-start">{t.masterSheet.incomeHeader}</th>
                <th className="py-3 px-3 text-start">{language === "ar-eg" ? "الميزانية" : "Budget"}</th>
                <th className="py-3 px-3 text-start">{t.masterSheet.spentHeader}</th>
                <th className="py-3 px-3 text-start">{t.masterSheet.balanceHeader}</th>
                <th className="py-3 px-3 text-start">{t.masterSheet.topCategoryHeader}</th>
                <th className="py-3 px-3 text-center">{language === "ar-eg" ? "العمليات" : "Tx Count"}</th>
                <th className="py-3 px-3 text-center">{language === "ar-eg" ? "عرض" : "Details"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20 text-sm">
              {activeData.months.map((m) => {
                const isSelected = selectedMonth === m.month;
                const spendRatio = m.budget > 0 ? (m.totalSpent / m.budget) * 100 : 0;
                const displayMonth = language === "ar-eg" ? m.monthNameAr : m.monthNameEn;
                return (
                  <tr
                    key={m.month}
                    className={`hover:bg-surface-variant/20 transition-colors ${
                      isSelected ? "bg-primary/10" : ""
                    }`}
                  >
                    <td className="py-3.5 px-3 font-semibold text-on-surface">
                      {displayMonth || m.month}
                    </td>
                    <td className="py-3.5 px-3 font-mono-data text-on-surface">
                      {m.income > 0 ? formatAmount(m.income) : "-"}
                    </td>
                    <td className="py-3.5 px-3 font-mono-data text-on-surface">
                      {m.budget > 0 ? formatAmount(m.budget) : "-"}
                    </td>
                    <td className="py-3.5 px-3 font-mono-data font-bold text-on-surface">
                      <div className="flex flex-col">
                        <span>{formatAmount(m.totalSpent)}</span>
                        {m.budget > 0 && (
                          <div className="w-20 h-1.5 bg-surface-container-high rounded-full overflow-hidden mt-1">
                            <div
                              className={`h-full rounded-full ${
                                spendRatio > 100 ? "bg-error" : "bg-primary"
                              }`}
                              style={{ width: `${Math.min(100, spendRatio)}%` }}
                            ></div>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 font-mono-data font-semibold">
                      <span
                        className={
                          m.netBalance >= 0 ? "text-secondary" : "text-error font-bold"
                        }
                      >
                        {m.income > 0 ? `${formatAmount(m.netBalance)}` : "-"}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-on-surface-variant text-xs">
                      {m.topCategory ? (
                        <span className="px-2 py-0.5 rounded-md bg-surface-container-high border border-outline-variant/30 text-on-surface font-medium">
                          {m.topCategory.name}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono-data text-on-surface-variant">
                      {m.transactionCount}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <button
                        onClick={() =>
                          setSelectedMonth(isSelected ? null : m.month)
                        }
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-surface-container-high hover:bg-surface-variant text-on-surface border border-outline-variant/30 transition-all"
                      >
                        {isSelected
                          ? language === "ar-eg"
                            ? "إخفاء"
                            : "Hide"
                          : language === "ar-eg"
                          ? "تفاصيل"
                          : "View"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Accordion Cards View */}
        <div className="flex flex-col gap-3 md:hidden">
          {activeData.months.map((m) => {
            const isSelected = selectedMonth === m.month;
            const spendRatio = m.budget > 0 ? (m.totalSpent / m.budget) * 100 : 0;
            const displayMonth = language === "ar-eg" ? m.monthNameAr : m.monthNameEn;
            return (
              <div
                key={m.month}
                className={`bg-surface rounded-xl p-4 border border-outline-variant/30 flex flex-col gap-3 shadow-sm transition-all ${
                  isSelected ? "border-primary ring-1 ring-primary/40" : ""
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      calendar_today
                    </span>
                    <span className="font-bold text-on-surface text-base">
                      {displayMonth || m.month}
                    </span>
                  </div>
                  <button
                    onClick={() => setSelectedMonth(isSelected ? null : m.month)}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-surface-container text-on-surface border border-outline-variant/30"
                  >
                    {isSelected
                      ? language === "ar-eg"
                        ? "إخفاء"
                        : "Hide"
                      : language === "ar-eg"
                      ? "التفاصيل"
                      : "Details"}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-surface-container-high/60 p-2 rounded-lg">
                    <span className="text-on-surface-variant block mb-0.5">
                      {t.masterSheet.spentHeader}
                    </span>
                    <span className="font-mono-data font-bold text-on-surface">
                      {formatAmount(m.totalSpent)}
                    </span>
                  </div>
                  <div className="bg-surface-container-high/60 p-2 rounded-lg">
                    <span className="text-on-surface-variant block mb-0.5">
                      {t.masterSheet.incomeHeader}
                    </span>
                    <span className="font-mono-data text-on-surface">
                      {m.income > 0 ? formatAmount(m.income) : "-"}
                    </span>
                  </div>
                  <div className="bg-surface-container-high/60 p-2 rounded-lg">
                    <span className="text-on-surface-variant block mb-0.5">
                      {t.masterSheet.balanceHeader}
                    </span>
                    <span
                      className={`font-mono-data font-semibold ${
                        m.netBalance >= 0 ? "text-secondary" : "text-error"
                      }`}
                    >
                      {m.income > 0 ? formatAmount(m.netBalance) : "-"}
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                {m.budget > 0 && (
                  <div className="w-full h-1.5 bg-surface-container-high rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        spendRatio > 100 ? "bg-error" : "bg-primary"
                      }`}
                      style={{ width: `${Math.min(100, spendRatio)}%` }}
                    ></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Selected Month Details Drawer / Drilldown */}
      {selectedMonth && (
        <section className="bg-surface-container rounded-2xl p-4 md:p-6 border border-primary/40 shadow-xl flex flex-col gap-4 animate-in fade-in slide-in-from-top-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-outline-variant/30 pb-3">
            <div>
              <h3 className="font-title-md text-title-md text-on-surface font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">
                  receipt_long
                </span>
                <span>
                  {language === "ar-eg" ? "عمليات شهر" : "Transactions for"}{" "}
                  {selectedMonth}
                </span>
              </h3>
              <span className="text-xs text-on-surface-variant">
                {selectedMonthTransactions.length}{" "}
                {language === "ar-eg" ? "عملية مسجلة" : "recorded operations"}
              </span>
            </div>

            {/* Quick Search in Month */}
            <input
              type="text"
              placeholder={
                language === "ar-eg" ? "بحث في هذا الشهر..." : "Search transactions..."
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-surface border border-outline-variant text-xs text-on-surface focus:outline-none focus:border-primary max-w-xs"
            />
          </div>

          {selectedMonthTransactions.length > 0 ? (
            <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
              {selectedMonthTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className="bg-surface rounded-xl p-3 border border-outline-variant/30 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-surface-container-high text-primary flex items-center justify-center text-sm material-symbols-outlined flex-shrink-0">
                      receipt
                    </span>
                    <div className="flex flex-col min-w-0">
                      <span className="font-bold text-on-surface truncate text-sm">
                        {tx.description}
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        {tx.date.split("T")[0]} • {tx.category}
                      </span>
                    </div>
                  </div>

                  <span className="font-mono-data font-bold text-sm text-primary flex-shrink-0">
                    {formatAmount(tx.amount)} {state.currency}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-6 text-on-surface-variant text-sm">
              {language === "ar-eg"
                ? "لا توجد عمليات مسجلة لهذا الشهر"
                : "No transactions recorded for this month"}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
