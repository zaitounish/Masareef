"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getAllTimeMonthlySummary } from "@/lib/actions";
import { cairoDate, cents } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import type { MasterSheetSummary, MonthlyRecord } from "@/lib/types";
import {
  categoryLabel,
  displayDate,
  Icon,
  Money,
  PageHeading,
  SectionHeading,
} from "@/components/ui/Daftar";
import {
  ActionLink,
  Blank,
  LoadingRows,
  SyncError,
} from "@/components/ui/LedgerViews";

function MonthlyBarChart({
  months,
  currency,
}: {
  months: MonthlyRecord[];
  currency: string;
}) {
  const { isRTL: ar } = useTranslation();
  const series = months.slice(0, 12).reverse();
  if (!series.length) return null;
  const maxVal = Math.max(
    1,
    ...series.map((m) => Math.max(m.cashOut, m.budget)),
  );
  const count = series.length;
  const width = 600;
  const height = 160;
  const padTop = 10;
  const padBottom = 26;
  const plotH = height - padTop - padBottom;
  const slotW = width / count;
  const barW = Math.min(20, Math.max(6, (slotW - 14) / 2));

  return (
    <figure className="chart-figure">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="bar-chart-svg"
        role="img"
        aria-label={
          ar
            ? "المصروف الشهري مقارنة بالميزانية"
            : "Monthly spending compared to budget"
        }
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH * (1 - ratio);
          return (
            <line
              key={ratio}
              x1="4"
              y1={y}
              x2={width - 4}
              y2={y}
              stroke="var(--line)"
              strokeWidth="1"
            />
          );
        })}
        {series.map((m, idx) => {
          const pos = ar ? count - 1 - idx : idx;
          const cx = pos * slotW + slotW / 2;
          const budgetH = (m.budget / maxVal) * plotH;
          const spentH = (m.cashOut / maxVal) * plotH;
          const overBudget = m.budget > 0 && m.cashOut > m.budget;
          const monthShort = displayDate(m.month + "-01", ar, {
            month: "short",
          });
          return (
            <g key={m.month}>
              <rect
                x={cx - barW - 1.5}
                y={padTop + plotH - budgetH}
                width={barW}
                height={Math.max(0, budgetH)}
                rx="3"
                fill="var(--control)"
                fillOpacity="0.45"
              >
                <title>
                  {`${monthShort} · ${ar ? "الميزانية" : "Budget"}: ${m.budget} ${currency}`}
                </title>
              </rect>
              <rect
                x={cx + 1.5}
                y={padTop + plotH - spentH}
                width={barW}
                height={Math.max(0, spentH)}
                rx="3"
                fill={overBudget ? "var(--danger)" : "var(--accent)"}
              >
                <title>
                  {`${monthShort} · ${ar ? "المصروف" : "Spent"}: ${m.cashOut} ${currency}`}
                </title>
              </rect>
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fontSize="11"
                fill="var(--muted)"
              >
                {monthShort}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="chart-legend">
        <span>
          <i className="ideal" />
          {ar ? "الميزانية" : "Budget"}
        </span>
        <span>
          <i />
          {ar ? "المصروف" : "Total Spent"}
        </span>
      </figcaption>
    </figure>
  );
}

export default function ReportsPage() {
  const { isRTL: ar, language } = useTranslation();
  const {
    overview,
    userId,
    revision,
    error: accountError,
    refresh,
  } = useStore();
  const [retry, setRetry] = useState(0);
  const [request, setRequest] = useState<{
    key: string;
    data: MasterSheetSummary | null;
  } | null>(null);
  const [yearFilter, setYearFilter] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const w = (en: string, arabic: string) => (ar ? arabic : en);
  const key = [userId, revision, retry].join("/");
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    getAllTimeMonthlySummary(userId)
      .then((data) => {
        if (alive) setRequest({ key, data });
      })
      .catch(() => {
        if (alive) setRequest({ key, data: null });
      });
    return () => {
      alive = false;
    };
  }, [userId, key]);
  async function download() {
    if (exporting || !userId) return;
    setExporting(true);
    setExportError(false);
    try {
      const response = await fetch(
        "/api/transactions/export?" +
          new URLSearchParams({ language, ownerId: userId }),
        { cache: "no-store" },
      );
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("csv")
      )
        throw Error();
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Masareef_" + cairoDate() + ".csv";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }
  const data = request?.key === key ? request.data : undefined;
  const cur = overview?.currency || "EGP";
  const years = data
    ? Array.from(new Set(data.months.map((m) => m.month.slice(0, 4)))).sort(
        (a, b) => b.localeCompare(a),
      )
    : [];
  const activeYear =
    yearFilter && years.includes(yearFilter) ? yearFilter : "";
  const visibleMonths = data
    ? activeYear
      ? data.months.filter((m) => m.month.startsWith(activeYear + "-"))
      : data.months
    : [];
  const momDeltaByMonth = new Map<string, number | null>();
  if (data) {
    for (let i = 0; i < data.months.length; i++) {
      const m = data.months[i];
      const prev = data.months[i + 1];
      if (!prev || prev.cashOut <= 0) {
        momDeltaByMonth.set(m.month, null);
      } else {
        momDeltaByMonth.set(
          m.month,
          Math.round(
            ((cents(m.cashOut) - cents(prev.cashOut)) / cents(prev.cashOut)) *
              100,
          ),
        );
      }
    }
  }
  const formatMomDelta = (delta: number | null | undefined) => {
    if (delta === null || delta === undefined) return "—";
    const num = new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
      Math.abs(delta),
    );
    return (delta > 0 ? "+" : delta < 0 ? "−" : "") + num + "%";
  };
  return (
    <main className="page">
      <PageHeading
        title={w("Reports", "التقارير")}
        detail={w(
          "Your ledger by calendar month.",
          "حركة الدفتر حسب الشهر الميلادي.",
        )}
        action={
          <button
            className="btn btn-subtle"
            disabled={exporting || !userId}
            onClick={download}
          >
            <Icon name="download" size={17} />
            {exporting
              ? w("Exporting…", "بنصدّر…")
              : w("Export ledger CSV", "تصدير الدفتر CSV")}
          </button>
        }
      />
      {exportError && (
        <p className="error-message" role="alert">
          {w(
            "Could not export your ledger. Try again.",
            "مقدرناش نصدّر الدفتر. جرّب تاني.",
          )}
        </p>
      )}
      {accountError && !overview ? (
        <SyncError retry={() => void refresh()} />
      ) : data === null ? (
        <SyncError retry={() => setRetry((n) => n + 1)} />
      ) : !data || !overview ? (
        <LoadingRows />
      ) : (
        <>
          <section className="ledger-sheet">
            <div className="balance-caption">
              <Icon name="report" size={18} />
              {w("Net cash movement", "صافي حركة الفلوس")}
            </div>
            <div
              className={
                "balance-figure" +
                (data.lifetime.allTimeNet < 0 ? " over" : "")
              }
            >
              <Money amount={data.lifetime.allTimeNet} currency={cur} />
            </div>
            <div className="balance-foot">
              <span className="muted">
                {w("Across all recorded months", "لكل الشهور المسجلة")}
              </span>
              <span>
                {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                  data.lifetime.totalTransactions,
                )}{" "}
                {w("entries", "عملية")}
              </span>
            </div>
          </section>
          <dl className="stats">
            <div>
              <dt>{w("Income and receipts", "الدخل والمبالغ المستلمة")}</dt>
              <dd>
                <Money amount={data.lifetime.allTimeIncome} currency={cur} />
              </dd>
            </div>
            <div>
              <dt>{w("Spending (incl. Sadqa)", "المصروفات (شاملة الصدقة)")}</dt>
              <dd>
                <Money amount={data.lifetime.allTimeSpent} currency={cur} />
              </dd>
            </div>
            <div>
              <dt>{w("Avg monthly spend", "متوسط الصرف الشهري")}</dt>
              <dd>
                <Money amount={data.lifetime.avgMonthlySpend} currency={cur} />
              </dd>
            </div>
            <div>
              <dt>{w("Sadqa given", "الصدقة المدفوعة")}</dt>
              <dd>
                <Money amount={data.lifetime.allTimeSadqa} currency={cur} />
              </dd>
            </div>
            {((data.lifetime.allTimeGameyaPaid ?? 0) > 0 ||
              (data.lifetime.allTimeGameyaReceived ?? 0) > 0) && (
              <div>
                <dt>{w("Gam’eya net", "صافي الجمعيات")}</dt>
                <dd>
                  <Money
                    amount={data.lifetime.allTimeGameyaNet ?? 0}
                    currency={cur}
                  />
                </dd>
              </div>
            )}
          </dl>
          <section className="section">
            <SectionHeading
              title={w("Monthly statement", "كشف الشهور")}
              action={
                years.length > 0 ? (
                  <label className="period-select">
                    <Icon name="calendar" size={16} />
                    <span className="sr-only">
                      {w("Filter by year", "تصفية بالسنة")}
                    </span>
                    <select
                      aria-label={w("Filter by year", "تصفية بالسنة")}
                      value={activeYear}
                      onChange={(e) => setYearFilter(e.target.value)}
                    >
                      <option value="">{w("All years", "كل السنين")}</option>
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {ar
                            ? new Intl.NumberFormat("ar-EG", {
                                useGrouping: false,
                              }).format(Number(y))
                            : y}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : undefined
              }
            />
            {visibleMonths.length > 0 && (
              <MonthlyBarChart months={visibleMonths} currency={cur} />
            )}
            {visibleMonths.length ? (
              <>
                <div className="period-table-wrap">
                  <table className="period-table">
                    <caption className="sr-only">
                      {w("Calendar month statements", "كشف الشهور الميلادية")}
                    </caption>
                    <thead>
                      <tr>
                        {[
                          w("Month", "الشهر"),
                          w("Income", "الدخل"),
                          w("Receipts", "المستلم"),
                          w("Budget", "الميزانية"),
                          w("Total Spent", "إجمالي الصرف"),
                          w("Commitments", "الالتزامات"),
                          w("Savings Rate", "نسبة الادخار"),
                          w("Top Category", "أعلى فئة"),
                          w("MoM Delta", "التغيّر الشهري"),
                          w("Net", "الصافي"),
                        ].map((label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleMonths.map((m) => {
                        const discretionary = Math.max(
                          0,
                          (cents(m.cashOut) - cents(m.commitmentsTotal)) / 100,
                        );
                        const delta = momDeltaByMonth.get(m.month) ?? null;
                        return (
                          <tr key={m.month}>
                            <td>
                              <Link
                                className="text-link"
                                href={"/history?month=" + m.month}
                              >
                                {displayDate(m.month + "-01", ar, {
                                  month: "long",
                                  year: "numeric",
                                })}
                              </Link>
                            </td>
                            <td>
                              <Money amount={m.income} currency={cur} />
                            </td>
                            <td>
                              <Money amount={m.receipts} currency={cur} />
                            </td>
                            <td>
                              <Money amount={m.budget} currency={cur} />
                            </td>
                            <td>
                              <Money amount={m.cashOut} currency={cur} />
                            </td>
                            <td>
                              <Money
                                amount={m.commitmentsTotal}
                                currency={cur}
                              />
                              <small className="table-note">
                                {w("Fixed", "ثابت")} ·{" "}
                                <Money amount={discretionary} currency={cur} />{" "}
                                {w("disc.", "متغير")}
                              </small>
                            </td>
                            <td className="numerals">
                              {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                                m.savingsRate,
                              )}
                              %
                            </td>
                            <td>
                              {m.topCategory
                                ? categoryLabel(m.topCategory.name, ar)
                                : "—"}
                            </td>
                            <td
                              className={
                                "numerals" +
                                (delta !== null
                                  ? delta > 0
                                    ? " over"
                                    : delta < 0
                                      ? " good-ink"
                                      : ""
                                  : "")
                              }
                            >
                              {formatMomDelta(delta)}
                            </td>
                            <td
                              className={
                                m.netBalance < 0
                                  ? "over"
                                  : m.netBalance > 0
                                    ? "good-ink"
                                    : undefined
                              }
                            >
                              <Money amount={m.netBalance} currency={cur} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="report-mobile">
                  {visibleMonths.map((m) => {
                    const discretionary = Math.max(
                      0,
                      (cents(m.cashOut) - cents(m.commitmentsTotal)) / 100,
                    );
                    const delta = momDeltaByMonth.get(m.month) ?? null;
                    return (
                      <article key={m.month} className="report-month">
                        <ActionLink href={"/history?month=" + m.month}>
                          {displayDate(m.month + "-01", ar, {
                            month: "long",
                            year: "numeric",
                          })}
                        </ActionLink>
                        <dl>
                          <div>
                            <dt>{w("Income", "الدخل")}</dt>
                            <dd>
                              <Money amount={m.income} currency={cur} />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Receipts", "المستلم")}</dt>
                            <dd>
                              <Money amount={m.receipts} currency={cur} />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Budget", "الميزانية")}</dt>
                            <dd>
                              <Money amount={m.budget} currency={cur} />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Total Spent", "إجمالي الصرف")}</dt>
                            <dd>
                              <Money amount={m.cashOut} currency={cur} />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Fixed commitments", "التزامات ثابتة")}</dt>
                            <dd>
                              <Money
                                amount={m.commitmentsTotal}
                                currency={cur}
                              />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Discretionary", "صرف متغير")}</dt>
                            <dd>
                              <Money amount={discretionary} currency={cur} />
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Savings Rate", "نسبة الادخار")}</dt>
                            <dd className="numerals">
                              {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                                m.savingsRate,
                              )}
                              %
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Top Category", "أعلى فئة")}</dt>
                            <dd>
                              {m.topCategory
                                ? categoryLabel(m.topCategory.name, ar)
                                : "—"}
                            </dd>
                          </div>
                          <div>
                            <dt>{w("MoM Delta", "التغيّر الشهري")}</dt>
                            <dd
                              className={
                                "numerals" +
                                (delta !== null
                                  ? delta > 0
                                    ? " over"
                                    : delta < 0
                                      ? " good-ink"
                                      : ""
                                  : "")
                              }
                            >
                              {formatMomDelta(delta)}
                            </dd>
                          </div>
                          <div>
                            <dt>{w("Net", "الصافي")}</dt>
                            <dd
                              className={
                                m.netBalance < 0
                                  ? "over"
                                  : m.netBalance > 0
                                    ? "good-ink"
                                    : undefined
                              }
                            >
                              <Money amount={m.netBalance} currency={cur} />
                            </dd>
                          </div>
                        </dl>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <Blank
                title={w("No months recorded yet", "لسه مفيش شهور مسجلة")}
                action={
                  <ActionLink href="/add">
                    {w("Record an expense", "سجّل مصروف")}
                  </ActionLink>
                }
              />
            )}
          </section>
        </>
      )}
    </main>
  );
}
