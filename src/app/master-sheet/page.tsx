"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getAllTimeMonthlySummary } from "@/lib/actions";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import type { MasterSheetSummary } from "@/lib/types";
import {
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
      anchor.download = "Masareef-ledger.csv";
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
            <SectionHeading title={w("Monthly statement", "كشف الشهور")} />
            {data.months.length ? (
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
                          w("Cash out", "المدفوع"),
                          w("Savings transfers", "تحويلات الادخار"),
                          w("Net", "الصافي"),
                        ].map((label) => (
                          <th key={label} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.months.map((m) => (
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
                          {[
                            m.income,
                            m.receipts,
                            m.cashOut,
                            m.transfers,
                            m.netBalance,
                          ].map((v, i) => (
                            <td
                              key={i}
                              className={
                                i === 4
                                  ? v < 0
                                    ? "over"
                                    : v > 0
                                      ? "good-ink"
                                      : undefined
                                  : undefined
                              }
                            >
                              <Money amount={v} currency={cur} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="report-mobile">
                  {data.months.map((m) => (
                    <article key={m.month} className="report-month">
                      <ActionLink href={"/history?month=" + m.month}>
                        {displayDate(m.month + "-01", ar, {
                          month: "long",
                          year: "numeric",
                        })}
                      </ActionLink>
                      <dl>
                        {[
                          [w("Income", "الدخل"), m.income, false],
                          [w("Receipts", "المستلم"), m.receipts, false],
                          [w("Cash out", "المدفوع"), m.cashOut, false],
                          [
                            w("Savings transfers", "تحويلات الادخار"),
                            m.transfers,
                            false,
                          ],
                          [w("Net", "الصافي"), m.netBalance, true],
                        ].map(([label, v, isNet]) => {
                          const num = Number(v);
                          return (
                            <div key={String(label)}>
                              <dt>{label}</dt>
                              <dd
                                className={
                                  isNet
                                    ? num < 0
                                      ? "over"
                                      : num > 0
                                        ? "good-ink"
                                        : undefined
                                    : undefined
                                }
                              >
                                <Money amount={num} currency={cur} />
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    </article>
                  ))}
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
