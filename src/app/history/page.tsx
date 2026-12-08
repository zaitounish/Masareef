"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  bulkDeleteTransactions,
  bulkUpdateTransactions,
  listLedger,
  restoreDeletedTransaction,
} from "@/lib/actions";
import { cairoDate, cents, isCashOut } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { useStore } from "@/lib/store";
import type { EntryKind, LedgerPage, LedgerQuery, Transaction } from "@/lib/types";
import { CsvImportModal } from "@/components/CsvImportModal";
import { EditTransactionModal } from "@/components/EditTransactionModal";
import {
  categoryLabel,
  Dialog,
  displayDate,
  Icon,
  Money,
  PageHeading,
} from "@/components/ui/Daftar";
import { useToast } from "@/components/ui/Toast";
import {
  ActionLink,
  Blank,
  cycleLabel,
  EntryRow,
  LoadingRows,
  SyncError,
} from "@/components/ui/LedgerViews";

function Ledger() {
  const { isRTL: ar, language } = useTranslation();
  const { showToast } = useToast();
  const {
    overview,
    userId,
    revision,
    mutate,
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
    from = query.get("from") || "",
    to = query.get("to") || "",
    category = query.get("category") || "",
    sortRaw = query.get("sort") || "";
  const [text, setText] = useState(search);
  const prevSearch = useRef(search);
  const kindRaw = query.get("kind") || "";
  const kind = (
    [
      "expense",
      "commitment",
      "transfer",
      "receipt",
      "refund",
      "wallet_transfer",
    ].includes(kindRaw)
      ? kindRaw
      : ""
  ) as EntryKind | "";
  const sort = (
    ["newest", "oldest", "highest", "lowest"].includes(sortRaw)
      ? sortRaw
      : "newest"
  ) as NonNullable<LedgerQuery["sort"]>;
  const hasFilters = Boolean(
    search ||
      cycleId ||
      month ||
      from ||
      to ||
      category ||
      kind ||
      (sortRaw && sortRaw !== "newest"),
  );
  const [result, setResult] = useState<{
    key: string;
    value: LedgerPage;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const token = useRef(0);
  const moreLock = useRef(false);
  const w = (en: string, arabic: string) => (ar ? arabic : en);
  const key = JSON.stringify([userId, revision, raw, retry]);
  const update = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(raw);
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      const nextSearch = next.toString();
      router.replace(path + (nextSearch ? "?" + nextSearch : ""), {
        scroll: false,
      });
    },
    [path, raw, router],
  );
  useEffect(() => {
    if (search === prevSearch.current) return;
    prevSearch.current = search;
    const timer = setTimeout(() => setText(search), 0);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === search) return;
    const timer = window.setTimeout(() => {
      update({ search: trimmed });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [text, search, update]);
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
            from: from || undefined,
            to: to || undefined,
            category: category || undefined,
            search: search || undefined,
            kind: kind || undefined,
            sort,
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
  }, [key, userId, cycleId, month, from, to, category, search, kind, sort]);
  const data = result?.key === key ? result.value : undefined;
  async function exportFilteredCsv() {
    if (exporting || !userId) return;
    setExporting(true);
    setExportError(false);
    try {
      const q = new URLSearchParams({ language, ownerId: userId });
      if (cycleId) q.set("cycleId", cycleId);
      if (month) q.set("month", month);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      if (category) q.set("category", category);
      if (kind) q.set("kind", kind);
      if (search) q.set("search", search);
      const response = await fetch("/api/transactions/export?" + q.toString(), {
        cache: "no-store",
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("csv")
      )
        throw new Error("Export failed");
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
          from: from || undefined,
          to: to || undefined,
          category: category || undefined,
          search: search || undefined,
          kind: kind || undefined,
          sort,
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
    ["receipt", w("Money received", "مبالغ مستلمة")],
    ["refund", w("Refunds", "استرداد")],
    ["commitment", w("Payments", "مدفوعات")],
    ["transfer", w("Savings transfers", "تحويلات ادخار")],
    ["wallet_transfer", w("Wallet transfers", "تحويلات المحافظ")],
  ];
  const activeCategoryNames = (overview?.categories ?? [])
    .filter((c) => !c.archived)
    .map((c) => c.name);
  const chosenBulkCategory =
    bulkCategory && activeCategoryNames.includes(bulkCategory)
      ? bulkCategory
      : (activeCategoryNames[0] ?? "");
  const visibleIds = (data?.items ?? []).map((tx) => tx.id);
  const selectedSet = new Set(selectedIds.filter((id) => visibleIds.includes(id)));
  const selectedCount = selectedSet.size;
  const toggleSelected = (id: string) => {
    setBulkError("");
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };
  async function applyBulkCategory() {
    if (bulkBusy || !selectedCount || !chosenBulkCategory) return;
    setBulkBusy(true);
    setBulkError("");
    try {
      const ids = [...selectedSet];
      await mutate((ledger) =>
        bulkUpdateTransactions(ids, { category: chosenBulkCategory }, ledger),
      );
      setSelectedIds([]);
      showToast({
        message: w(
          `Updated ${ids.length} entries to ${chosenBulkCategory}.`,
          `تم تحديث ${new Intl.NumberFormat("ar-EG").format(ids.length)} عملية إلى ${categoryLabel(chosenBulkCategory, true)}.`,
        ),
      });
    } catch (err) {
      setBulkError(
        localizeError(
          err,
          ar,
          w(
            "Could not update selected entries. Linked commitments and transfers cannot be recategorized here.",
            "مقدرناش نحدّث العمليات المختارة. الالتزامات والتحويلات المرتبطة ما بتتغيرش فئتها من هنا.",
          ),
        ),
      );
    } finally {
      setBulkBusy(false);
    }
  }
  async function runBulkDelete() {
    if (bulkBusy || !selectedCount) return;
    setBulkBusy(true);
    setBulkError("");
    try {
      const ids = [...selectedSet];
      const res = await mutate((ledger) => bulkDeleteTransactions(ids, ledger));
      const deletedRows = res.deleted ?? [];
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      setBulkMode(false);
      const restorable = deletedRows.filter(
        (tx) =>
          tx.kind === "expense" ||
          tx.kind === "receipt" ||
          tx.kind === "refund" ||
          tx.kind === "commitment",
      );
      showToast({
        message: w(
          `Deleted ${res.count} entries.`,
          `تم حذف ${new Intl.NumberFormat("ar-EG").format(res.count)} عملية.`,
        ),
        ...(restorable.length > 0
          ? {
              onUndo: async () => {
                await mutate(async (ledger) => {
                  for (const tx of restorable) {
                    await restoreDeletedTransaction(tx, ledger);
                  }
                });
              },
            }
          : {}),
      });
    } catch (err) {
      setBulkError(
        localizeError(
          err,
          ar,
          w("Could not delete selected entries.", "مقدرناش نحذف العمليات المختارة."),
        ),
      );
    } finally {
      setBulkBusy(false);
    }
  }
  return (
    <main className="page">
      <PageHeading
        title={w("Ledger", "الدفتر")}
        action={
          <div className="row">
            <button
              type="button"
              className={"btn " + (bulkMode ? "btn-primary" : "btn-subtle")}
              disabled={!userId || !data?.items.length}
              onClick={() => {
                setBulkMode((prev) => !prev);
                setSelectedIds([]);
                setBulkError("");
              }}
            >
              <Icon name="check" size={17} />
              {bulkMode
                ? w("Done", "تم")
                : w("Select", "تحديد")}
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              disabled={!userId || !overview}
              onClick={() => setShowImport(true)}
            >
              <Icon name="plus" size={17} />
              {w("Import CSV", "استيراد CSV")}
            </button>
            <button
              type="button"
              className="btn btn-subtle"
              disabled={exporting || !userId}
              onClick={exportFilteredCsv}
            >
              <Icon name="download" size={17} />
              {exporting
                ? w("Exporting…", "بنصدّر…")
                : w("Export CSV", "تصدير CSV")}
            </button>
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
      {exportError && (
        <p className="error-message" role="alert">
          {w(
            "Could not export your ledger. Try again.",
            "مقدرناش نصدّر الدفتر. جرّب تاني.",
          )}
        </p>
      )}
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
              placeholder={w(
                "Description, category or amount",
                "وصف، فئة أو مبلغ",
              )}
            />
            {text && (
              <button
                type="button"
                className="icon-btn search-clear"
                aria-label={w("Clear search", "مسح البحث")}
                onClick={() => {
                  setText("");
                  update({ search: "" });
                }}
              >
                <Icon name="close" size={16} />
              </button>
            )}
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
            onChange={(e) =>
              update({ cycleId: e.target.value, month: "", from: "", to: "" })
            }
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
          {w("From date", "من تاريخ")}
          <input
            type="date"
            aria-label={w("From date", "من تاريخ")}
            value={from}
            onChange={(e) =>
              update({ from: e.target.value, cycleId: "", month: "" })
            }
          />
        </label>
        <label className="field">
          {w("To date", "لحد تاريخ")}
          <input
            type="date"
            aria-label={w("To date", "لحد تاريخ")}
            value={to}
            onChange={(e) =>
              update({ to: e.target.value, cycleId: "", month: "" })
            }
          />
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
        <label className="field">
          {w("Sort by", "الترتيب")}
          <select
            aria-label={w("Sort by", "الترتيب")}
            value={sort}
            onChange={(e) =>
              update({
                sort: e.target.value === "newest" ? "" : e.target.value,
              })
            }
          >
            <option value="newest">{w("Newest first", "الأحدث أولاً")}</option>
            <option value="oldest">{w("Oldest first", "الأقدم أولاً")}</option>
            <option value="highest">
              {w("Highest amount", "الأعلى مبلغاً")}
            </option>
            <option value="lowest">{w("Lowest amount", "الأقل مبلغاً")}</option>
          </select>
        </label>
        {hasFilters && (
          <button
            type="button"
            className="btn btn-subtle clear-filters-btn"
            onClick={() => {
              setText("");
              router.replace(path, { scroll: false });
            }}
          >
            <Icon name="close" size={16} />
            {w("Clear filters", "إلغاء الفلاتر")}
          </button>
        )}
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
                {data.totalsByKind.refunds > 0 && (
                  <span>
                    {w("Refunds", "استرداد")}{" "}
                    <strong className="entry-amount incoming">
                      +<Money
                        amount={data.totalsByKind.refunds}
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
            Array.from(grouped).map(([day, items]) => {
              const dayOutflowCents = items.reduce((sum, tx) => {
                if (isCashOut(tx)) return sum + cents(tx.amount);
                if ((tx.kind as string) === "refund")
                  return sum - cents(tx.amount);
                return sum;
              }, 0);
              return (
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
                    {dayOutflowCents > 0 && (
                      <span className="day-subtotal">
                        −
                        <Money
                          amount={dayOutflowCents / 100}
                          currency={overview?.currency || "EGP"}
                        />
                      </span>
                    )}
                  </h2>
                  {bulkMode ? (
                    <div className="stack" style={{ gap: "0.2rem" }}>
                      {items.map((tx) => (
                        <div
                          key={tx.id}
                          className="row"
                          style={{ flexWrap: "nowrap", alignItems: "center" }}
                        >
                          <input
                            type="checkbox"
                            aria-label={w(
                              `Select ${tx.description}`,
                              `تحديد ${tx.description}`,
                            )}
                            checked={selectedSet.has(tx.id)}
                            onChange={() => toggleSelected(tx.id)}
                            style={{ width: "1.15rem", height: "1.15rem", flexShrink: 0 }}
                          />
                          <ul
                            className="entries"
                            style={{ flex: 1, minWidth: 0, margin: 0 }}
                          >
                            <EntryRow
                              entry={tx}
                              currency={overview?.currency || "EGP"}
                              showDate={false}
                            />
                          </ul>
                        </div>
                      ))}
                    </div>
                  ) : (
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
                  )}
                </section>
              );
            })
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
          {bulkMode && (
            <div className="bulk-bar" role="region" aria-label={w("Bulk actions", "إجراءات جماعية")}>
              <div className="row">
                <strong>
                  {w(
                    `${selectedCount} selected`,
                    `محدد ${new Intl.NumberFormat("ar-EG").format(selectedCount)}`,
                  )}
                </strong>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    setSelectedIds(
                      selectedCount === visibleIds.length ? [] : visibleIds,
                    )
                  }
                >
                  {selectedCount === visibleIds.length
                    ? w("Clear all", "إلغاء الكل")
                    : w("Select visible", "تحديد المعروض")}
                </button>
              </div>
              <div className="row">
                <select
                  aria-label={w("New category for selected", "الفئة الجديدة للمحدد")}
                  value={chosenBulkCategory}
                  disabled={bulkBusy || !selectedCount}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  style={{ width: "auto", minWidth: "9rem" }}
                >
                  {activeCategoryNames.map((name) => (
                    <option key={name} value={name}>
                      {categoryLabel(name, ar)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-subtle"
                  disabled={bulkBusy || !selectedCount || !chosenBulkCategory}
                  onClick={() => void applyBulkCategory()}
                >
                  {w("Apply category", "تغيير الفئة")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={bulkBusy || !selectedCount}
                  onClick={() => setConfirmBulkDelete(true)}
                >
                  <Icon name="trash" size={16} />
                  {w("Delete", "حذف")}
                </button>
              </div>
              {bulkError && (
                <p className="error-message" role="alert" style={{ flexBasis: "100%" }}>
                  {bulkError}
                </p>
              )}
            </div>
          )}
        </>
      )}
      {confirmBulkDelete && (
        <Dialog
          title={w("Delete selected entries?", "حذف العمليات المحددة؟")}
          onClose={() => {
            if (!bulkBusy) setConfirmBulkDelete(false);
          }}
        >
          <div className="stack">
            <p>
              {w(
                `This will delete ${selectedCount} selected entries. Linked commitment or savings entries will also update their source balances.`,
                `هيتم حذف ${new Intl.NumberFormat("ar-EG").format(selectedCount)} عملية محددة. والالتزامات أو تحويلات الادخار المرتبطة هتتحدّث في سجلاتها.`,
              )}
            </p>
            <div className="row space-between">
              <button
                type="button"
                className="btn btn-subtle"
                disabled={bulkBusy}
                onClick={() => setConfirmBulkDelete(false)}
              >
                {w("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={bulkBusy}
                onClick={() => void runBulkDelete()}
              >
                {bulkBusy
                  ? w("Deleting…", "بنحذف…")
                  : w("Confirm delete", "تأكيد الحذف")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {showImport && (
        <CsvImportModal
          onClose={() => setShowImport(false)}
          onImported={(count) => {
            setShowImport(false);
            showToast({
              message: w(
                `Imported ${count} entries.`,
                `تم استيراد ${new Intl.NumberFormat("ar-EG").format(count)} عملية.`,
              ),
            });
          }}
        />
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
