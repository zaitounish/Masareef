"use client";

import React, { useMemo, useState } from "react";
import { useStore, useCycles, useActiveCycle, useCycleTransactions } from "@/lib/store";
import {
  Category,
  DEFAULT_CATEGORIES,
  formatAmount,
  BudgetCycle,
} from "@/lib/types";
import { EditTransactionModal } from "@/components/EditTransactionModal";
import type { Transaction } from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";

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

const categoryIcons: Record<string, string> = {
  Food: "restaurant",
  Transportation: "local_taxi",
  Lifestyle: "local_cafe",
  "Not a necessity": "celebration",
  Sadqa: "volunteer_activism",
  "Not Settled": "pending",
  Instalments: "credit_card",
  Bills: "receipt",
  "Gam'eya": "groups",
  Pharmacy: "medication",
  Groceries: "shopping_cart",
};

export default function HistoryPage() {
  const { state, deleteTransaction } = useStore();
  const { t, language } = useTranslation();
  const cycles = useCycles();
  const activeCycle = useActiveCycle();
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"All" | Category>("All");
  const [search, setSearch] = useState("");
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const cycleId = selectedCycleId ?? activeCycle?.id ?? "";
  const transactions = useCycleTransactions(cycleId);

  const filterCategories: ("All" | Category)[] = useMemo(() => {
    const list = state.categories.length > 0 ? state.categories : DEFAULT_CATEGORIES;
    return ["All", ...(list as Category[])];
  }, [state.categories]);

  const filtered = useMemo(() => {
    let result =
      filter === "All"
        ? transactions
        : transactions.filter((t) => t.category === filter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter((t) => t.description.toLowerCase().includes(q));
    }
    return result;
  }, [transactions, filter, search]);

  const totalSpent = useMemo(() => filtered.reduce((s, t) => s + t.amount, 0), [filtered]);

  const sadqaTotal = useMemo(() => {
    return transactions
      .filter((t) => t.category === "Sadqa")
      .reduce((s, t) => s + t.amount, 0);
  }, [transactions]);

  const countFor = (cat: "All" | Category) =>
    cat === "All" ? transactions.length : transactions.filter((t) => t.category === cat).length;

  // Group transactions by date relative labels
  const groupedByDate = useMemo(() => {
    const groups: Record<string, { label: string; sub: string; items: Transaction[]; total: number }> = {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    filtered.forEach((tx) => {
      const txDate = new Date(tx.date);
      txDate.setHours(0, 0, 0, 0);

      let key = tx.date.split("T")[0];
      let label = "";
      let sub = "";

      const formattedSub = new Date(tx.date).toLocaleDateString(language === "ar-eg" ? "ar-EG" : "en-US", {
        day: "numeric",
        month: "long",
      });

      if (txDate.getTime() === today.getTime()) {
        label = language === "ar-eg" ? "اليوم" : "Today";
        sub = `· ${formattedSub}`;
      } else if (txDate.getTime() === yesterday.getTime()) {
        label = language === "ar-eg" ? "أمس" : "Yesterday";
        sub = `· ${formattedSub}`;
      } else {
        label = new Date(tx.date).toLocaleDateString(language === "ar-eg" ? "ar-EG" : "en-US", {
          weekday: "long",
        });
        sub = `· ${formattedSub}`;
      }

      if (!groups[key]) {
        groups[key] = { label, sub, items: [], total: 0 };
      }
      groups[key].items.push(tx);
      groups[key].total += tx.amount;
    });

    return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered, language]);

  const formatTime = (iso: string) => {
    return new Date(iso).toLocaleTimeString(language === "ar-eg" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  return (
    <>
      <main className="flex flex-col relative w-full pt-20 pb-32 bg-surface select-none">
        <div className="flex flex-col w-full px-4 gap-4">
          {/* Month Telemetry & Activity Ledger Hero */}
          <div className="relative overflow-hidden rounded-2xl bg-surface-container p-4 shadow-xl border border-white/5">
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-primary-container/10 rounded-full blur-2xl pointer-events-none"></div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-primary-container animate-pulse"></span>
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  {language === "ar-eg" ? "سجل المعاملات" : "Activity Ledger"}
                </span>
              </div>
              <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high border border-white/5">
                <span className="material-symbols-outlined text-[14px] text-primary-container">sync_alt</span>
                <span className="font-label-sm text-label-sm text-primary font-semibold">
                  {transactions.length} {language === "ar-eg" ? "مسجلة" : "logged"}
                </span>
              </div>
            </div>

            <div className="mt-3 flex items-baseline justify-between">
              <div>
                <p className="font-label-sm text-label-sm text-on-surface-variant">
                  {language === "ar-eg" ? "إجمالي المنصرف" : "Total Debits"}
                </p>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="font-display-hero-mobile text-display-hero-mobile text-on-surface font-bold tracking-tight font-tabular-balance">
                    {formatAmount(totalSpent)}
                  </span>
                  <span className="font-label-md text-label-md text-primary-container font-semibold">
                    {state.currency}
                  </span>
                </div>
              </div>

              {/* Pacing Velocity Sparkline Histogram */}
              <div className="flex flex-col items-end">
                <span className="font-label-sm text-label-sm text-on-surface-variant mb-1">
                  {language === "ar-eg" ? "حركة الإنفاق" : "Pacing Velocity"}
                </span>
                <div className="flex items-end gap-1 h-6 px-2 py-1 rounded-lg bg-surface-container-low border border-white/5">
                  <span className="w-1.5 h-2 rounded-full bg-surface-bright"></span>
                  <span className="w-1.5 h-3.5 rounded-full bg-surface-bright"></span>
                  <span className="w-1.5 h-5 rounded-full bg-primary-container shadow-[0_0_8px_rgba(0,245,160,0.6)]"></span>
                  <span className="w-1.5 h-4 rounded-full bg-primary"></span>
                  <span className="w-1.5 h-4.5 rounded-full bg-secondary"></span>
                </div>
              </div>
            </div>

            {/* Sadqa Reserved Row */}
            <div className="mt-3 pt-2.5 border-t border-white/5 flex items-center justify-between text-on-surface-variant bg-surface-container-low/60 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-secondary" style={{ fontVariationSettings: "'FILL' 1" }}>
                  volunteer_activism
                </span>
                <span className="font-body-sm text-body-sm text-on-surface font-medium">
                  {language === "ar-eg" ? "الصدقات المخرجة" : "Sadqa Reserved"}
                </span>
              </div>
              <span className="font-tabular-item text-tabular-item text-secondary font-bold">
                {formatAmount(sadqaTotal)} {state.currency}
              </span>
            </div>
          </div>

          {/* Smart Search Input */}
          <div className="relative flex items-center">
            <span className="material-symbols-outlined absolute left-3.5 text-on-surface-variant text-[20px] pointer-events-none">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={language === "ar-eg" ? "ابحث في المعاملات، الأماكن، والملاحظات..." : "Search transactions, merchants, notes..."}
              className="w-full h-11 pl-11 pr-10 rounded-2xl bg-surface-container-low text-on-surface placeholder:text-on-surface-variant font-body-md text-body-md border border-white/5 focus:outline-none focus:ring-1 focus:ring-primary-container transition-all"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-3 w-6 h-6 rounded-full bg-surface-container-highest flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
                aria-label="Clear search"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
          </div>

          {/* Filter Chips Ribbon */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 no-scrollbar">
            {filterCategories.map((cat) => {
              const isSelected = filter === cat;
              const count = countFor(cat);
              const icon = cat === "All" ? null : (categoryIcons[cat] || "sell");

              return (
                <button
                  key={cat}
                  onClick={() => setFilter(cat)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full font-label-md text-label-md whitespace-nowrap transition-all border border-white/5 ${
                    isSelected
                      ? "bg-primary-container text-on-primary-container font-semibold shadow-[0_0_16px_-4px_rgba(0,245,160,0.35)]"
                      : "bg-surface-container text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
                  }`}
                >
                  {icon && (
                    <span className="material-symbols-outlined text-[15px]">{icon}</span>
                  )}
                  <span>{cat === "All" ? (language === "ar-eg" ? "الكل" : "All") : (categoryTranslations[cat] || cat)}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[11px] ${isSelected ? "bg-on-primary-container/20 text-on-primary-container font-bold" : "bg-surface-container-high text-on-surface"}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Transaction Feed */}
          {groupedByDate.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center text-on-surface-variant gap-2">
              <span className="material-symbols-outlined text-4xl text-on-surface-variant/40">receipt_long</span>
              <p className="font-body-md text-body-md">
                {language === "ar-eg" ? "لا توجد معاملات مطابقة للبحث" : "No transactions match your search"}
              </p>
            </div>
          ) : (
            groupedByDate.map(([dateKey, group]) => (
              <div key={dateKey} className="flex flex-col gap-2 mt-1">
                {/* Date Header */}
                <div className="flex items-center justify-between px-1 py-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-label-md text-label-md text-primary-container font-semibold">
                      {group.label}
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      {group.sub}
                    </span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {group.items.length} {language === "ar-eg" ? "معاملة" : "items"} ·{" "}
                    <span className="text-on-surface font-semibold font-tabular-item">
                      -{formatAmount(group.total)} {state.currency}
                    </span>
                  </span>
                </div>

                {/* Items */}
                {group.items.map((tx) => {
                  const icon = categoryIcons[tx.category] || "receipt";
                  const isSadqa = tx.category === "Sadqa";

                  return (
                    <div
                      key={tx.id}
                      className="group relative overflow-hidden rounded-2xl bg-surface-container-low p-4 shadow-md transition-all active:scale-[0.99] border border-white/5 hover:bg-surface-container"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-white/5 ${
                            isSadqa
                              ? "bg-secondary/15 text-secondary"
                              : "bg-surface-container-high text-primary"
                          }`}>
                            <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: isSadqa ? "'FILL' 1" : "'FILL' 0" }}>
                              {icon}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <p className="font-tabular-item text-tabular-item text-on-surface font-semibold truncate">
                              {tx.description}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className={`font-label-sm text-label-sm ${isSadqa ? "text-secondary font-semibold" : "text-primary"}`}>
                                {categoryTranslations[tx.category] || tx.category}
                              </span>
                              <span className="text-on-surface-variant text-[8px]">•</span>
                              <span className="font-body-sm text-body-sm text-on-surface-variant">
                                {formatTime(tx.date)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-end">
                            <span className="font-tabular-item text-tabular-item text-error font-bold">
                              -{formatAmount(tx.amount)}
                            </span>
                            <span className="font-label-sm text-label-sm text-on-surface-variant ms-0.5">
                              {state.currency}
                            </span>
                          </div>

                          <button
                            onClick={() => setEditingTx(tx)}
                            className="w-8 h-8 rounded-full bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors border border-white/5"
                            aria-label="Options"
                          >
                            <span className="material-symbols-outlined text-[18px]">more_vert</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </main>

      {/* Edit Modal */}
      {editingTx && (
        <EditTransactionModal
          transaction={editingTx}
          onClose={() => setEditingTx(null)}
        />
      )}
    </>
  );
}