"use client";

import React, { useMemo, useState } from "react";
import { useStore, useTransactionsForMonth, useCycles, useActiveCycle, useCycleTransactions } from "@/lib/store";
import {
  CATEGORY_COLORS,
  Category,
  DEFAULT_CATEGORIES,
  formatAmount,
  monthKey,
  monthLabel,
  BudgetCycle,
  formatDate,
} from "@/lib/types";
import { EditTransactionModal } from "@/components/EditTransactionModal";
import type { Transaction } from "@/lib/types";

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return (
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
    ", " +
    d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
  );
}

export default function HistoryPage() {
  const { state, deleteTransaction } = useStore();
  const cycles = useCycles();
  const activeCycle = useActiveCycle();
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"All" | Category>("All");
  const [search, setSearch] = useState("");
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // Derived selection — no effect needed (initial useState runs before async store load)

  const cycleId = selectedCycleId ?? activeCycle?.id ?? "";
  const transactions = useCycleTransactions(cycleId);
  const selectedCycle = cycles.find((c: BudgetCycle) => c.id === cycleId);

  // Determine which categories to show in filter chips (Always include "All" reset)
  const filterCategories: ("All" | Category)[] =
    state.categories.length > 0 ? ["All", ...state.categories] : (["All", ...DEFAULT_CATEGORIES] as ("All" | Category)[]);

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

  const total = useMemo(() => filtered.reduce((s, t) => s + t.amount, 0), [filtered]);

  const countFor = (cat: "All" | Category) =>
    cat === "All" ? transactions.length : transactions.filter((t) => t.category === cat).length;

  return (
    <>
      <main className="flex-1 px-container-padding pt-md pb-[100px] flex flex-col gap-xl relative z-10 w-full">
        {/* Page Title */}
        <section>
          <h2 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface mb-2">
            History
          </h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {selectedCycle && selectedCycle.mode === "monthly" 
              ? monthLabel(selectedCycle.month!)
              : selectedCycle && selectedCycle.mode === "custom"
                ? `${formatDate(selectedCycle.startDate!)} – ${selectedCycle.endDate ? formatDate(selectedCycle.endDate) : "Ongoing"}`
                : "No cycle selected"} · {filtered.length} transaction{filtered.length === 1 ? "" : "s"} ·{" "}
            <span className="text-on-surface font-medium">{formatAmount(total)} {state.currency}</span>
          </p>
          {/* Search */}
          <div className="relative mt-3">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 material-symbols-outlined text-[20px] text-on-surface-variant pointer-events-none">
              search
            </span>
            <input
              type="search"
              placeholder="Search transactions…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-surface-container-high border border-outline-variant rounded-xl pl-10 pr-4 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all placeholder:font-body-sm placeholder:text-on-surface-variant"
            />
          </div>
        </section>

        {/* Cycle Selector + Filter Chips */}
        <section className="flex flex-col gap-sm">
          <select
            value={cycleId ?? ""}
            onChange={(e) => e.target.value && setSelectedCycleId(e.target.value)}
            className="w-fit bg-surface-container border border-outline-variant rounded-lg px-3 py-1 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          >
            {cycles.map((cycle: BudgetCycle) => (
              <option key={cycle.id} value={cycle.id}>
                {cycle.mode === "monthly" 
                  ? monthLabel(cycle.month!)
                  : `${formatDate(cycle.startDate!)} – ${cycle.endDate ? formatDate(cycle.endDate) : "Ongoing"}`}
                {cycle.isActive && " (Active)"}
              </option>
            ))}
          </select>
          <div className="flex gap-sm overflow-x-auto scrollbar-hide py-1 -mx-container-padding px-container-padding">
            {filterCategories.map((cat) => {
              const active = filter === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setFilter(cat)}
                  className={`flex-shrink-0 px-4 py-2 rounded-full font-label-caps text-label-caps transition-transform active:scale-95 ${
                    active
                      ? "bg-primary-container text-on-primary-container"
                      : "border border-outline-variant bg-surface-container hover:bg-surface-variant text-on-surface"
                  }`}
                >
                  {cat} · {countFor(cat)}
                </button>
              );
            })}
          </div>
        </section>

        {/* Transaction List */}
        {filtered.length === 0 ? (
          <section className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <span className="material-symbols-outlined text-[48px] text-on-surface-variant/40">
              receipt_long
            </span>
            <p className="font-title-md text-title-md text-on-surface-variant">
              No expenses yet
            </p>
            <p className="font-body-sm text-body-sm text-on-surface-variant/70 max-w-[240px]">
              Tap the mic or the + button to record your first expense.
            </p>
          </section>
        ) : (
          <section className="flex flex-col gap-stack-gap">
            {filtered.map((tx) => (
              <div
                key={tx.id}
                className="group bg-surface-container rounded-lg p-md relative overflow-hidden flex justify-between items-center shadow-[0_4px_10px_-4px_rgba(0,0,0,0.3)] border-t border-white/5 hover:bg-surface-container-high transition-colors"
              >
                <div
                  className="absolute left-0 top-0 bottom-0 w-1"
                  style={{ backgroundColor: CATEGORY_COLORS[tx.category] }}
                />
                <div className="flex flex-col gap-base pl-2 min-w-0">
                  <h3 className="font-title-md text-title-md text-on-surface truncate">
                    {tx.description}
                  </h3>
                  <div className="flex gap-2 items-center flex-wrap mt-1">
                    <span
                      className="inline-flex items-center justify-center font-label-caps text-label-caps px-2 py-0.5 rounded"
                      style={{
                        backgroundColor: `${CATEGORY_COLORS[tx.category]}1a`,
                        color: CATEGORY_COLORS[tx.category],
                      }}
                    >
                      {tx.category}
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant text-[12px]">
                      {formatDateTime(tx.date)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0 pl-4">
                  <span className="font-mono-data text-mono-data text-on-surface">
                    -{formatAmount(tx.amount)} {state.currency}
                  </span>
                  <button
                    onClick={() => setEditingTx(tx)}
                    aria-label="Edit transaction"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant/60 hover:text-primary hover:bg-primary/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  <button
                    onClick={async () => {
                      if (confirm(`Delete "${tx.description}"?`)) {
                        await deleteTransaction(tx.id);
                      }
                    }}
                    aria-label="Delete transaction"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant/60 hover:text-error hover:bg-error/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>

      {editingTx && (
        <EditTransactionModal
          transaction={editingTx}
          onClose={() => setEditingTx(null)}
        />
      )}
    </>
  );
}