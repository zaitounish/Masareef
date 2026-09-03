"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";
import {
  useDashboardData,
  useStore,
  useCycles,
  useActiveCycle,
  useCycleDashboardData,
} from "@/lib/store";
import {
  CATEGORY_COLORS,
  formatAmount,
  monthKey,
  monthLabel,
  BudgetCycle,
  formatDate,
} from "@/lib/types";

const RING_CIRCUMFERENCE = 2 * Math.PI * 45;

export default function Dashboard() {
  const { state } = useStore();
  const cycles = useCycles();
  const activeCycle = useActiveCycle();
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);

  // Derived selection — no effect needed (initial useState runs before async store load)

  // Default to active cycle if none selected
  const cycleId = selectedCycleId ?? activeCycle?.id;
  const { totals, breakdown, pacing, trends } = useCycleDashboardData(cycleId ?? "");
  const selectedCycle = cycles.find((c: BudgetCycle) => c.id === cycleId);

  const hasSpending = totals.spent > 0;
  const donutTotal = breakdown.reduce((s, b) => s + b.total, 0);
  const visibleGoals = state.goals.slice(0, 3);

  const segments = React.useMemo(() => {
    const offsets = breakdown.map((_, i) =>
      breakdown.slice(0, i).reduce((sum, b) => sum + b.percent, 0)
    );
    return breakdown.map((b, i) => ({ ...b, offset: offsets[i] }));
  }, [breakdown]);

  return (
    <main className="flex-1 w-full flex flex-col gap-xl px-container-padding py-6 pb-28">
      {/* Budget exceeded warning */}
      {totals.budget > 0 && totals.remaining < 0 && (
        <div className="bg-error/10 border border-error/30 rounded-xl px-4 py-3 flex items-start gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
          <span className="material-symbols-outlined text-error mt-0.5 flex-shrink-0">
            warning
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-label-caps text-label-caps text-error leading-snug">
              You&apos;ve overspent by{" "}
              <span className="font-mono-data">{formatAmount(Math.abs(totals.remaining))} {state.currency}</span>
            </p>
            <p className="font-body-sm text-body-sm text-error/70 mt-0.5">
              {totals.budget > 0
                ? `Budget was ${formatAmount(totals.budget)} ${state.currency} · review in History`
                : "Review your recent expenses."}
            </p>
          </div>
          <a
            href="/history"
            className="flex-shrink-0 px-3 py-1.5 rounded-full bg-error/15 text-error font-label-caps text-label-caps hover:bg-error/25 transition-colors text-nowrap"
          >
            Review
          </a>
        </div>
      )}

      {/* Cycle selector */}
      <section className="flex items-center justify-between">
        <div>
          <h2 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface">
            {selectedCycle && selectedCycle.mode === "monthly" 
              ? monthLabel(selectedCycle.month!)
              : selectedCycle && selectedCycle.mode === "custom"
                ? `${formatDate(selectedCycle.startDate!)} – ${selectedCycle.endDate ? formatDate(selectedCycle.endDate) : "Ongoing"}`
                : "No cycle selected"}
          </h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {new Date().toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
        </div>
        <select
          value={cycleId ?? ""}
          onChange={(e) => e.target.value && setSelectedCycleId(e.target.value)}
          className="bg-surface-container border border-outline-variant rounded-lg px-3 py-1 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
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
      </section>

      {/* Summary Dashboard (Bento Grid Style) */}
      <section className="grid grid-cols-2 gap-stack-gap">
        <div className="col-span-2 glass-card rounded-xl p-md flex flex-col justify-between h-32 relative overflow-hidden group hover:shadow-[0px_10px_25px_-5px_rgba(0,0,0,0.5)] transition-all">
          <div className="absolute -right-4 -top-4 w-24 h-24 bg-primary/10 rounded-full blur-xl group-hover:bg-primary/20 transition-colors"></div>
          <div className="flex items-center gap-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[18px]">
              account_balance
            </span>
            <h3 className="text-[12px] leading-[16px] tracking-[0.05em] font-semibold">
              Month&apos;s Income
            </h3>
          </div>
          <div className="mt-auto">
            <p className="text-[14px] leading-[20px] font-medium text-on-surface-variant">
              {state.currency}
            </p>
            <p className="text-[24px] leading-[32px] font-bold text-on-surface">
              {formatAmount(totals.income)}
            </p>
          </div>
        </div>

        <div className="col-span-1 glass-card rounded-xl p-md flex flex-col justify-between h-32 relative overflow-hidden group hover:shadow-[0px_10px_25px_-5px_rgba(0,0,0,0.5)] transition-all border-l-4 border-l-error">
          <div className="flex items-center gap-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[18px] text-error">
              trending_down
            </span>
            <h3 className="text-[12px] leading-[16px] tracking-[0.05em] font-semibold text-error">
              Total Spent
            </h3>
          </div>
          <div className="mt-auto">
            <p className="text-[14px] leading-[20px] font-medium text-error/80">{state.currency}</p>
            <p className="text-[20px] leading-[28px] font-semibold text-error">
              {formatAmount(totals.spent)}
            </p>
          </div>
        </div>

        <div className="col-span-1 glass-card rounded-xl p-md flex flex-col justify-between h-32 relative overflow-hidden group hover:shadow-[0px_10px_25px_-5px_rgba(0,0,0,0.5)] transition-all border-l-4 border-l-secondary">
          <div className="flex items-center gap-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[18px] text-secondary">
              account_balance_wallet
            </span>
            <h3 className="text-[12px] leading-[16px] tracking-[0.05em] font-semibold text-secondary">
              Remaining
            </h3>
          </div>
          <div className="mt-auto">
            <p className="text-[14px] leading-[20px] font-medium text-secondary/80">
              {state.currency}
            </p>
            <p
              className={`text-[20px] leading-[28px] font-semibold ${
                totals.remaining < 0 ? "text-error" : "text-secondary"
              }`}
            >
              {formatAmount(totals.remaining)}
            </p>
          </div>
        </div>
      </section>

      {/* Complex Layout Row */}
      <div className="flex flex-col gap-xl">
        {/* Category Breakdown Donut */}
        <section className="glass-card rounded-xl p-lg flex flex-col gap-md">
          <h2 className="text-[20px] leading-[28px] font-semibold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">pie_chart</span>
            Category Breakdown
          </h2>
          {!hasSpending ? (
            <EmptyChart label="No spending recorded this month yet." />
          ) : (
            <div className="flex flex-row items-center justify-between mt-4">
              <div className="relative w-32 h-32 flex-shrink-0">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    fill="transparent"
                    r="40"
                    stroke="var(--color-surface-container-high)"
                    strokeWidth="15"
                  ></circle>
                  {segments.map((b) => (
                    <circle
                      key={b.category}
                      cx="50"
                      cy="50"
                      fill="transparent"
                      r="40"
                      stroke={CATEGORY_COLORS[b.category]}
                      strokeWidth="15"
                      strokeDasharray={`${b.percent} ${100 - b.percent}`}
                      strokeDashoffset={-b.offset}
                      pathLength={100}
                      className="transition-all duration-500"
                    ></circle>
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[12px] leading-[16px] tracking-[0.05em] font-semibold text-on-surface-variant">
                    Total
                  </span>
                  <span className="text-[14px] leading-[20px] font-medium text-on-surface">
                    {formatAmount(donutTotal)}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-stack-gap flex-1 ml-lg">
                {breakdown.map((b) => (
                  <div key={b.category} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[b.category] }}
                      ></div>
                      <span className="text-[14px] leading-[20px] font-normal text-on-surface-variant">
                        {b.category}
                      </span>
                    </div>
                    <span className="text-[14px] leading-[20px] font-medium text-on-surface">
                      {b.percent}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Savings Goals Rings */}
        <section className="glass-card rounded-xl p-lg flex flex-col gap-md">
          <h2 className="text-[20px] leading-[28px] font-semibold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-tertiary">savings</span>
            Savings Goals
          </h2>
          {visibleGoals.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                No savings goals yet.
              </p>
              <Link
                href="/settings"
                className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                Create one
              </Link>
            </div>
          ) : (
            <div className="flex gap-lg justify-around items-center mt-4 h-full">
              {visibleGoals.map((goal) => {
                const percent =
                  goal.targetAmount > 0
                    ? Math.min(100, (goal.currentAmount / goal.targetAmount) * 100)
                    : 0;
                const dashoffset = RING_CIRCUMFERENCE * (1 - percent / 100);
                const done = percent >= 100;
                return (
                  <Link
                    key={goal.id}
                    href="/settings"
                    className="flex flex-col items-center gap-sm"
                  >
                    <div className="relative w-24 h-24">
                      <svg
                        className="w-full h-full transform -rotate-90"
                        viewBox="0 0 100 100"
                      >
                        <circle
                          cx="50"
                          cy="50"
                          fill="transparent"
                          r="45"
                          stroke="var(--color-surface-container-high)"
                          strokeWidth="8"
                        ></circle>
                        <circle
                          className="progress-ring"
                          cx="50"
                          cy="50"
                          fill="transparent"
                          r="45"
                          stroke={done ? "#fbbf24" : "var(--color-secondary)"}
                          strokeDasharray={RING_CIRCUMFERENCE}
                          strokeDashoffset={dashoffset}
                          strokeLinecap="round"
                          strokeWidth="8"
                        ></circle>
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span
                          className="material-symbols-outlined"
                          style={{
                            color: done ? "#fbbf24" : "var(--color-secondary)",
                            fontVariationSettings: "'FILL' 1",
                            fontSize: "24px",
                          }}
                        >
                          {done ? "celebration" : "savings"}
                        </span>
                      </div>
                    </div>
                    <div className="text-center mt-2 max-w-[110px]">
                      <p className="text-[14px] leading-[20px] font-normal text-on-surface truncate">
                        {goal.title}
                      </p>
                      <p
                        className={`text-[14px] leading-[20px] font-medium ${
                          done ? "text-tertiary" : "text-secondary"
                        }`}
                      >
                        {Math.round(percent)}%
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Sadqa Progress */}
        <section className="glass-card rounded-xl p-lg flex flex-col gap-md">
          <h2 className="text-[20px] leading-[28px] font-semibold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-tertiary">volunteer_activism</span>
            Sadqa Tracker
          </h2>
          {totals.sadqaGoal > 0 ? (
            <div className="flex flex-col gap-4 mt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: CATEGORY_COLORS.Sadqa }}></div>
                  <span className="text-[14px] leading-[20px] font-normal text-on-surface-variant">Sadqa Goal</span>
                </div>
                <span className="text-[14px] leading-[20px] font-medium text-on-surface">
                  {formatAmount(totals.sadqaSpent)} / {formatAmount(totals.sadqaGoal)} {state.currency}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-surface/70 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, (totals.sadqaSpent / totals.sadqaGoal) * 100)}%`,
                    background: "linear-gradient(90deg, #fbbf24, #ffb783)",
                  }}
                ></div>
              </div>
              <p className={`font-body-sm text-body-sm ${totals.sadqaSpent > totals.sadqaGoal ? "text-tertiary" : "text-on-surface-variant"}`}>
                {totals.sadqaSpent >= totals.sadqaGoal
                  ? `Goal achieved! ${formatAmount(totals.sadqaSpent - totals.sadqaGoal)} over`
                  : `${formatAmount(totals.sadqaGoal - totals.sadqaSpent)} remaining to reach goal`}
              </p>
            </div>
          ) : (
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-4">
              Set a Sadqa goal in Settings to track progress.
            </p>
          )}
        </section>

        {/* Budget Pacing */}
        <section className="glass-card rounded-xl p-lg flex flex-col gap-md">
          <h2 className="text-[20px] leading-[28px] font-semibold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">show_chart</span>
            Budget Pacing
          </h2>
          {totals.budget === 0 ? (
            <EmptyChart
              label="Set your monthly income in Settings to see pacing."
              actionHref="/settings"
              actionLabel="Set income"
            />
          ) : (
            <>
              {pacing.paceDelta !== null && (
                <div className="flex flex-col gap-0.5">
                  <p className={`font-label-caps text-label-caps ${pacing.paceDelta >= 0 ? "text-secondary" : "text-error"}`}>
                    {pacing.paceDelta >= 0
                      ? `${formatAmount(pacing.paceDelta)} ${state.currency} under pace`
                      : `${formatAmount(-pacing.paceDelta)} ${state.currency} over pace`}
                  </p>
                  {pacing.safeDailySpend !== null && (
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      Safe to spend ≈{" "}
                      <span className="font-mono-data text-mono-data text-on-surface">
                        {formatAmount(pacing.safeDailySpend)} {state.currency}
                      </span>{" "}
                      / day for the rest of the month.
                    </p>
                  )}
                </div>
              )}
              <div className="h-48 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={pacing.points}
                    margin={{ top: 5, right: 0, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--color-outline-variant)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="day"
                      stroke="var(--color-on-surface-variant)"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      stroke="var(--color-on-surface-variant)"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, totals.budget]}
                      tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--color-surface-container-high)",
                        borderColor: "var(--color-outline-variant)",
                        borderRadius: "8px",
                      }}
                      itemStyle={{ color: "var(--color-on-surface)" }}
                      formatter={(value, name) =>
                        value === null || value === undefined
                          ? null
                          : [
                              `${formatAmount(Number(value))} ${state.currency}`,
                              name === "ideal" ? "Ideal remaining" : "Actual remaining",
                            ]
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="ideal"
                      stroke="var(--color-outline)"
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="remaining"
                      stroke="var(--color-primary)"
                      strokeWidth={3}
                      dot={{ r: 4, fill: "var(--color-primary)" }}
                      connectNulls={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </section>

        {/* Daily Trends */}
        <section className="glass-card rounded-xl p-lg flex flex-col gap-md">
          <h2 className="text-[20px] leading-[28px] font-semibold text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-secondary">bar_chart</span>
            Daily Trends
          </h2>
          {!hasSpending ? (
            <EmptyChart label="Spending this month will appear here." />
          ) : (
            <div className="h-48 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={trends}
                  margin={{ top: 5, right: 0, left: -20, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--color-outline-variant)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="day"
                    stroke="var(--color-on-surface-variant)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="var(--color-on-surface-variant)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--color-surface-container-high)" }}
                    contentStyle={{
                      backgroundColor: "var(--color-surface-container-high)",
                      borderColor: "var(--color-outline-variant)",
                      borderRadius: "8px",
                    }}
                    itemStyle={{ color: "var(--color-on-surface)" }}
                    formatter={(value, name) => [
                      `${formatAmount(Number(value))} ${state.currency}`,
                      name === "spent" ? "Spent" : name,
                    ]}
                  />
                  <Bar
                    dataKey="spent"
                    fill="var(--color-secondary)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function EmptyChart({
  label,
  actionHref,
  actionLabel,
}: {
  label: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 text-center min-h-[160px]">
      <span className="material-symbols-outlined text-[40px] text-on-surface-variant/40">
        query_stats
      </span>
      <p className="font-body-sm text-body-sm text-on-surface-variant max-w-[220px]">
        {label}
      </p>
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
