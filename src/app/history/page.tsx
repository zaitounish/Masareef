"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { listLedger } from "@/lib/actions";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import type { EntryKind, LedgerPage, Transaction } from "@/lib/types";
import { EditTransactionModal } from "@/components/EditTransactionModal";
import {
  categoryLabel,
  displayDate,
  Icon,
  Money,
  PageHeading,
} from "@/components/ui/Daftar";
import {
  ActionLink,
  Blank,
  cycleLabel,
  EntryRow,
  LoadingRows,
  SyncError,
} from "@/components/ui/LedgerViews";

function Ledger() {
  const { isRTL: ar } = useTranslation();
  const {
    overview,
    userId,
    revision,
    error: accountError,
    refresh,
  } = useStore();
  const router = useRouter(),
    path = usePathname(),
    params = useSearchParams();
  const raw = params.toString();
  const query = new URLSearchParams(raw);
  const search = query.get("search") || "",
    cycleId = query.get("cycleId") || "",
    month = query.get("month") || "",
    category = query.get("category") || "";
  const [text, setText] = useState(search);
  const kindRaw = query.get("kind") || "";
  const kind = (
    ["expense", "commitment", "transfer", "receipt"].includes(kindRaw)
      ? kindRaw
      : ""
  ) as EntryKind | "";
  const [result, setResult] = useState<{
    key: string;
    value: LedgerPage;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const token = useRef(0);
  const moreLock = useRef(false);
  const w = (en: string, arabic: string) => (ar ? arabic : en);
  const key = JSON.stringify([userId, revision, raw, retry]);
  useEffect(() => {
    const timer = setTimeout(() => setText(search), 0);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    ++token.current;
    moreLock.current = false;
    const load = async () => {
      setMore(false);
      setMoreError(false);
      setFailure("");
      try {
        const value = await listLedger(
          {
            cycleId: cycleId || undefined,
            month: month || undefined,
            category: category || undefined,
            search: search || undefined,
            kind: kind || undefined,
            limit: 35,
          },
          userId,
        );
        if (alive) setResult({ key, value });
      } catch {
        if (alive) setFailure(key);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [key, userId, cycleId, month, category, search, kind]);
  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(raw);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const search = next.toString();
    router.replace(path + (search ? "?" + search : ""), { scroll: false });
  }
  const data = result?.key === key ? result.value : undefined;
  async function loadMore() {
    if (!userId || !data?.nextCursor || moreLock.current) return;
    const request = token.current;
    moreLock.current = true;
    setMore(true);
    setMoreError(false);
    try {
      const next = await listLedger(
        {
          cycleId: cycleId || undefined,
          month: month || undefined,
          category: category || undefined,
          search: search || undefined,
          kind: kind || undefined,
          limit: 35,
          cursor: data.nextCursor,
        },
        userId,
      );
      if (request === token.current)
        setResult({
          key,
          value: { ...next, items: [...data.items, ...next.items] },
        });
    } catch {
      if (request === token.current) setMoreError(true);
    } finally {
      if (request === token.current) {
        moreLock.current = false;
        setMore(false);
      }
    }
  }
  const grouped = new Map<string, Transaction[]>();
  for (const tx of data?.items || []) {
    const entries = grouped.get(tx.date) || [];
    entries.push(tx);
    grouped.set(tx.date, entries);
  }
  const categories = Array.from(
    new Set([
      ...(overview?.categories.map((c) => c.name) || []),
      "Savings",
      "Bank income",
      ...(category ? [category] : []),
    ]),
  );
  const kindOptions: [EntryKind, string][] = [
    ["expense", w("Expenses", "مصاريف")],
    ["commitment", w("Payments", "مدفوعات")],
    ["transfer", w("Savings transfers", "تحويلات ادخار")],
    ["receipt", w("Money received", "مبالغ مستلمة")],
  ];
  return (
    <main className="page">
      <PageHeading
        title={w("Ledger", "الدفتر")}
        action={
          <div className="row">
            <Link className="btn btn-subtle" href="/pending">
              <Icon name="inbox" size={17} />
              {w("Pending", "قيد المراجعة")}
            </Link>
            <Link className="btn btn-subtle" href="/master-sheet">
              <Icon name="report" size={17} />
              {w("Reports", "التقارير")}
            </Link>
          </div>
        }
      />
      <form
        className="toolbar ledger-tools"
        onSubmit={(e) => {
          e.preventDefault();
          update({ search: text.trim() });
        }}
      >
        <div className="field search-field">
          <label htmlFor="ledger-search">
            {w("Search entries", "ابحث في الدفتر")}
          </label>
          <span className="search-control">
            <input
              id="ledger-search"
              type="search"
              maxLength={300}
              dir="auto"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={w("Description or category", "وصف أو فئة")}
            />
            <button
              type="submit"
              className="icon-btn"
              aria-label={w("Search", "ابحث")}
            >
              <Icon name="search" size={17} />
            </button>
          </span>
        </div>
        <label className="field">
          {w("Budget period", "فترة الميزانية")}
          <select
            aria-label={w("Budget period", "فترة الميزانية")}
            value={cycleId}
            onChange={(e) => update({ cycleId: e.target.value, month: "" })}
          >
            <option value="">{w("All periods", "كل الفترات")}</option>
            {overview?.cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {cycleLabel(c, ar)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {w("Category", "الفئة")}
          <select
            aria-label={w("Category", "الفئة")}
            value={category}
            onChange={(e) => update({ category: e.target.value })}
          >
            <option value="">{w("All categories", "كل الفئات")}</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {categoryLabel(name, ar)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {w("Entry type", "نوع العملية")}
          <select
            aria-label={w("Entry type", "نوع العملية")}
            value={kind}
            onChange={(e) => update({ kind: e.target.value })}
          >
            <option value="">{w("All types", "كل الأنواع")}</option>
            {kindOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </form>
      {month && (
        <div className="row">
          <span>
            {displayDate(month + "-01", ar, { month: "long", year: "numeric" })}
          </span>
          <button
            className="text-link"
            type="button"
            onClick={() => update({ month: "" })}
          >
            {w("Clear month", "إلغاء الشهر")}
          </button>
        </div>
      )}
      {accountError && !overview ? (
        <SyncError retry={() => void refresh()} />
      ) : failure === key ? (
        <SyncError retry={() => setRetry((n) => n + 1)} />
      ) : !data || !overview ? (
        <LoadingRows />
      ) : (
        <>
          <div className="results-bar">
            <span>
              {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                data.totalCount,
              )}{" "}
              {w("entries", "عملية")}
            </span>
            {!kind && data.totalsByKind ? (
              <span className="row">
                <span>
                  {w("Outflows", "المصروفات")}{" "}
                  <strong>
                    <Money
                      amount={data.totalsByKind.spent}
                      currency={overview?.currency}
                    />
                  </strong>
                </span>
                {data.totalsByKind.receipts > 0 && (
                  <span>
                    {w("Receipts", "المستلم")}{" "}
                    <strong className="entry-amount incoming">
                      +<Money
                        amount={data.totalsByKind.receipts}
                        currency={overview?.currency}
                      />
                    </strong>
                  </span>
                )}
                {data.totalsByKind.transfers > 0 && (
                  <span>
                    {w("Savings", "الادخار")}{" "}
                    <strong>
                      <Money
                        amount={data.totalsByKind.transfers}
                        currency={overview?.currency}
                      />
                    </strong>
                  </span>
                )}
              </span>
            ) : (
              <span>
                {w("Value of entries", "إجمالي مبالغ العمليات")}{" "}
                <strong>
                  <Money
                    amount={data.totalAmount}
                    currency={overview?.currency}
                  />
                </strong>
              </span>
            )}
          </div>
          {data.items.length === 0 ? (
            <Blank
              title={w("No entries here", "مفيش عمليات هنا")}
              action={
                raw ? (
                  <button
                    className="text-link"
                    onClick={() => {
                      setText("");
                      router.replace(path, { scroll: false });
                    }}
                  >
                    {w("Clear filters", "إلغاء الفلاتر")}
                  </button>
                ) : (
                  <ActionLink href="/add">
                    {w("Record an expense", "سجّل مصروف")}
                  </ActionLink>
                )
              }
            />
          ) : (
            Array.from(grouped).map(([day, items]) => (
              <section className="day-group" key={day}>
                <h2 className="group-date">
                  <time dateTime={day}>
                    {displayDate(day, ar, {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </time>
                </h2>
                <ul className="entries">
                  {items.map((tx) => (
                    <EntryRow
                      key={tx.id}
                      entry={tx}
                      currency={overview?.currency || "EGP"}
                      edit={() => setEditing(tx)}
                      showDate={false}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
          {moreError && (
            <p role="alert" className="error-message">
              {w(
                "Could not load more entries. Try again.",
                "مقدرناش نحمّل باقي العمليات. جرّب تاني.",
              )}
            </p>
          )}
          {data.nextCursor && (
            <button
              className="btn btn-subtle"
              disabled={more}
              onClick={loadMore}
            >
              {more ? w("Loading…", "بنحمّل…") : w("Load more", "عرض المزيد")}
            </button>
          )}
        </>
      )}
      {editing && (
        <EditTransactionModal
          key={editing.id}
          transaction={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </main>
  );
}
export default function HistoryPage() {
  return (
    <Suspense
      fallback={
        <main className="page">
          <LoadingRows />
        </main>
      }
    >
      <Ledger />
    </Suspense>
  );
}
