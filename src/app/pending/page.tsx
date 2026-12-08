"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  bulkDecideBankMessages,
  denyBankMessage,
  listPendingBankMessages,
  listReviewedBankMessages,
  restoreDeniedBankMessage,
} from "@/lib/bank-pending";
import type { BankAlertView } from "@/lib/bank-types";
import { localizeError } from "@/lib/i18n/error-messages";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { useWords } from "@/components/LedgerForm";
import {
  categoryLabel,
  Icon,
  Money,
  PageHeading,
  displayDate,
} from "@/components/ui/Daftar";
import { LoadingRows, SyncError } from "@/components/ui/LedgerViews";
import { BankDevices } from "@/components/bank/BankDevices";
import { PasteBankMessage } from "@/components/bank/PasteBankMessage";
import { PendingReview } from "@/components/bank/PendingReview";
import "./pending.css";

type Result = Awaited<ReturnType<typeof listPendingBankMessages>>;
type Tab = "pending" | "reviewed";
type Panel =
  | { kind: "paste" }
  | { kind: "review"; alert: BankAlertView; currency: string };

function BankRow({
  item,
  onReview,
  disabled,
  selected,
  onToggleSelect,
  onQuickDeny,
  denying,
}: {
  item: BankAlertView;
  onReview: () => void;
  disabled: boolean;
  selected: boolean;
  onToggleSelect: (checked: boolean) => void;
  onQuickDeny: () => void;
  denying: boolean;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const title =
    item.description || item.sender || w("Bank transaction", "معاملة بنكية");
  const direction =
    item.direction === "income"
      ? w("Money in", "فلوس داخلة")
      : item.direction === "expense"
        ? w("Money out", "فلوس خارجة")
        : w("Type needed", "حدّد نوع المعاملة");
  const day = item.postedOn
    ? displayDate(item.postedOn, ar, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : w("Date needed", "حدّد التاريخ");
  return (
    <li
      className="bank-row-wrap"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.55rem",
      }}
    >
      <input
        type="checkbox"
        checked={selected}
        disabled={disabled || denying}
        aria-label={w(`Select ${title}`, `تحديد ${title}`)}
        onChange={(e) => onToggleSelect(e.target.checked)}
        style={{
          flex: "none",
          width: "1.1rem",
          height: "1.1rem",
          accentColor: "var(--accent)",
        }}
      />
      <button
        type="button"
        onClick={onReview}
        disabled={disabled || denying}
        className="bank-row"
        style={{ flex: "1 1 auto", width: "auto", marginInline: 0 }}
      >
        <span
          className={
            "bank-row-icon" + (item.direction === "income" ? " incoming" : "")
          }
        >
          <Icon
            name={
              item.direction === "income"
                ? "cashIn"
                : item.direction === "expense"
                  ? "cashOut"
                  : "mail"
            }
            size={20}
          />
        </span>
        <span className="bank-row-main">
          <strong>
            <bdi>{title}</bdi>
          </strong>
          <small>
            {item.sender && item.sender !== title && (
              <>
                <bdi>{item.sender}</bdi> ·{" "}
              </>
            )}
            {day}
            {item.suggestedCategory && (
              <> · {categoryLabel(item.suggestedCategory, ar)}</>
            )}
          </small>
          {item.possibleDuplicate && (
            <small className="badge badge-warn">
              {w("Possible duplicate", "ممكن تكون مكررة")}
            </small>
          )}
        </span>
        <span
          className={
            "bank-row-value" + (item.direction === "income" ? " incoming" : "")
          }
        >
          <strong>
            {item.amount === null ? (
              w("Amount needed", "حدّد المبلغ")
            ) : item.currency ? (
              <Money amount={item.amount} currency={item.currency} />
            ) : (
              <bdi>
                {new Intl.NumberFormat(ar ? "ar-EG" : "en", {
                  maximumFractionDigits: 2,
                }).format(item.amount)}
              </bdi>
            )}
          </strong>
          <small>
            {direction}
            {item.amount !== null && !item.currency && (
              <> · {w("Currency needed", "حدّد العملة")}</>
            )}
          </small>
        </span>
        <Icon
          name="chevron"
          size={16}
          className="directional bank-review-arrow"
        />
        <span className="sr-only">{w("Review message", "راجع الرسالة")}</span>
      </button>
      <button
        type="button"
        className="text-action"
        disabled={disabled || denying}
        onClick={onQuickDeny}
        aria-label={w(`Deny ${title}`, `رفض ${title}`)}
        style={{ flex: "none", marginInline: 0 }}
      >
        {denying ? w("…", "…") : w("Deny", "رفض")}
      </button>
    </li>
  );
}

function ReviewedRow({
  item,
  disabled,
  restoring,
  onRestore,
}: {
  item: BankAlertView;
  disabled: boolean;
  restoring: boolean;
  onRestore: () => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const title =
    item.description || item.sender || w("Bank transaction", "معاملة بنكية");
  const day = item.postedOn
    ? displayDate(item.postedOn, ar, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : displayDate(item.createdAt, ar, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
  const badgeClass =
    item.status === "approved"
      ? "badge badge-good"
      : item.status === "denied"
        ? "badge badge-danger"
        : "badge badge-muted";
  const statusLabel =
    item.status === "approved"
      ? w("Approved", "تمت الموافقة")
      : item.status === "denied"
        ? w("Denied", "مرفوضة")
        : w("Reversed", "اتعكست");
  return (
    <li
      className="bank-row-wrap"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
        paddingBlock: "0.7rem",
      }}
    >
      <div style={{ minWidth: 0, display: "grid", gap: "0.18rem" }}>
        <strong>
          <bdi>{title}</bdi>
        </strong>
        <small className="muted">
          {item.sender && item.sender !== title && (
            <>
              <bdi>{item.sender}</bdi> ·{" "}
            </>
          )}
          {day}{" "}
          <span className={badgeClass}>{statusLabel}</span>
        </small>
      </div>
      <div className="line-actions" style={{ flex: "none" }}>
        {item.amount !== null && (
          <strong>
            {item.currency ? (
              <Money amount={item.amount} currency={item.currency} />
            ) : (
              <bdi>
                {new Intl.NumberFormat(ar ? "ar-EG" : "en", {
                  maximumFractionDigits: 2,
                }).format(item.amount)}
              </bdi>
            )}
          </strong>
        )}
        {item.status === "denied" && (
          <button
            type="button"
            className="btn btn-subtle"
            disabled={disabled || restoring}
            onClick={onRestore}
          >
            {restoring
              ? w("Restoring…", "بنستعيد…")
              : w("Restore", "استعادة")}
          </button>
        )}
      </div>
    </li>
  );
}

export default function PendingPage() {
  const {
    userId,
    overview,
    revision,
    error: accountError,
    refresh,
    mutate,
  } = useStore();
  const { isRTL: ar } = useTranslation();
  const w = useWords();
  const [tab, setTab] = useState<Tab>("pending");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [tick, setTick] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    data: Result;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [showLedger, setShowLedger] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [denyingId, setDenyingId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);

  const cursor = cursors.at(-1) || "";
  const key = JSON.stringify([userId, tab, search, cursor]);
  const data = snapshot?.key === key ? snapshot.data : undefined;
  const ready = Boolean(userId && overview && overview.ownerId === userId);
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  const effectiveBulkCategory =
    bulkCategory && activeCategories.some((c) => c.name === bulkCategory)
      ? bulkCategory
      : (activeCategories[0]?.name ?? "");
  const requestRefresh = () => setTick((n) => n + 1);
  const nf = new Intl.NumberFormat(ar ? "ar-EG" : "en");

  useEffect(() => {
    if (!userId) return;
    let live = true;
    let running = false;
    async function read() {
      if (running || !live) return;
      running = true;
      setRefreshing(true);
      try {
        const loader =
          tab === "pending" ? listPendingBankMessages : listReviewedBankMessages;
        const value = await loader(
          {
            search: search || undefined,
            cursor: cursor || undefined,
            limit: 20,
          },
          userId!,
        );
        if (!live) return;
        if (cursor && !value.items.length) setCursors([]);
        else setSnapshot({ key, data: value });
        setFailure("");
      } catch {
        if (live) setFailure(key);
      } finally {
        running = false;
        if (live) setRefreshing(false);
      }
    }
    const whenVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void read();
    };
    void read();
    const timer = window.setInterval(whenVisible, 30000);
    window.addEventListener("online", whenVisible);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("online", whenVisible);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [userId, tab, key, search, cursor, revision, tick]);

  function switchTab(next: Tab) {
    if (next === tab) return;
    setTab(next);
    setCursors([]);
    setSelectedIds([]);
    setNotice("");
    setShowLedger(false);
  }

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setCursors([]);
    setSelectedIds([]);
    setNotice("");
  }

  function decided(row: BankAlertView, intended?: "approved" | "denied") {
    setPanel(null);
    setShowLedger(row.status === "approved");
    setSelectedIds((prev) => prev.filter((id) => id !== row.id));
    if (intended && row.status !== intended) {
      setNotice(
        row.status === "approved"
          ? w(
              "This message was already approved earlier.",
              "الرسالة دي اتوافق عليها قبل كده.",
            )
          : row.status === "denied"
            ? w(
                "This message was already denied earlier.",
                "الرسالة دي اترفضت قبل كده.",
              )
            : w(
                "This message was already reviewed.",
                "الرسالة دي اتراجعت قبل كده.",
              ),
      );
    } else {
      setNotice(
        row.status === "approved"
          ? w(
              "Approved and recorded in your ledger.",
              "اتوافق عليها واتسجّلت في الدفتر.",
            )
          : row.status === "denied"
            ? w("Message denied.", "اترفضت الرسالة.")
            : w(
                "This message was already reviewed.",
                "الرسالة دي اتراجعت قبل كده.",
              ),
      );
    }
    setSnapshot((prev) => {
      if (!prev || !prev.data.items.some((item) => item.id === row.id))
        return prev;
      return {
        ...prev,
        data: {
          ...prev.data,
          items: prev.data.items.filter((item) => item.id !== row.id),
          totalCount: Math.max(0, prev.data.totalCount - 1),
        },
      };
    });
    requestRefresh();
    requestAnimationFrame(() => queueHeading.current?.focus());
  }

  function imported(row: BankAlertView) {
    if (row.status !== "pending") {
      decided(row);
      return;
    }
    setTab("pending");
    setNotice(
      w("Bank message added to Pending.", "رسالة البنك اتضافت للمراجعة."),
    );
    setShowLedger(false);
    setSearchInput("");
    setSearch("");
    setCursors([]);
    requestRefresh();
    setPanel(
      overview
        ? { kind: "review", alert: row, currency: overview.currency }
        : null,
    );
  }

  function batchImported(queued: number, ignored: number) {
    setPanel(null);
    setTab("pending");
    setShowLedger(false);
    setSearchInput("");
    setSearch("");
    setCursors([]);
    setSelectedIds([]);
    setNotice(
      ignored > 0
        ? w(
            `Added ${nf.format(queued)} message(s) to Pending (${nf.format(ignored)} ignored).`,
            `اتضافت ${nf.format(queued)} رسالة للمراجعة (وتجاهلنا ${nf.format(ignored)}).`,
          )
        : w(
            `Added ${nf.format(queued)} message(s) to Pending.`,
            `اتضافت ${nf.format(queued)} رسالة لقائمة المراجعة.`,
          ),
    );
    requestRefresh();
  }

  async function handleQuickDeny(item: BankAlertView) {
    if (!ready || denyingId) return;
    setDenyingId(item.id);
    setNotice("");
    try {
      const result = await mutate((ledger) =>
        denyBankMessage(item.id, crypto.randomUUID(), ledger),
      );
      decided(result, "denied");
    } catch (err) {
      setNotice(localizeError(err, ar));
    } finally {
      setDenyingId(null);
    }
  }

  async function handleBulk(action: "approve" | "deny") {
    if (!ready || bulkBusy || !selectedIds.length) return;
    if (action === "approve" && !effectiveBulkCategory) return;
    setBulkBusy(true);
    setNotice("");
    setShowLedger(false);
    try {
      const opKey = crypto.randomUUID();
      const res = await mutate((ledger) =>
        bulkDecideBankMessages(
          selectedIds,
          action,
          action === "approve" ? { category: effectiveBulkCategory } : {},
          opKey,
          ledger,
        ),
      );
      setSelectedIds([]);
      setShowLedger(action === "approve" && res.count > 0);
      setNotice(
        action === "approve"
          ? w(
              `Approved ${nf.format(res.count)} message(s).`,
              `تمت الموافقة على ${nf.format(res.count)} رسالة.`,
            )
          : w(
              `Denied ${nf.format(res.count)} message(s).`,
              `تم رفض ${nf.format(res.count)} رسالة.`,
            ),
      );
      requestRefresh();
    } catch (err) {
      setNotice(
        localizeError(
          err,
          ar,
          w(
            "Some selected alerts need individual review (missing details or foreign currency).",
            "بعض الرسائل المختارة محتاجة مراجعة فردية (بيانات ناقصة أو عملة أجنبية).",
          ),
        ),
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleRestore(id: string) {
    if (!ready || restoringId) return;
    setRestoringId(id);
    setNotice("");
    try {
      await mutate((ledger) => restoreDeniedBankMessage(id, ledger));
      setNotice(
        w("Message restored to Pending.", "الرسالة رجعت لقائمة المراجعة."),
      );
      requestRefresh();
    } catch (err) {
      setNotice(localizeError(err, ar));
    } finally {
      setRestoringId(null);
    }
  }

  const pageIds = data?.items.map((item) => item.id) ?? [];
  const allPageSelected =
    tab === "pending" &&
    pageIds.length > 0 &&
    pageIds.every((id) => selectedIds.includes(id));

  return (
    <main className="page bank-page">
      <PageHeading
        title={w("Pending", "قيد المراجعة")}
        detail={w(
          "Review bank messages before recording them in your ledger.",
          "راجع رسائل البنك قبل ما تسجّلها في الدفتر.",
        )}
        action={
          <button
            className="btn btn-primary"
            type="button"
            disabled={!ready}
            onClick={() => setPanel({ kind: "paste" })}
          >
            <Icon name="plus" size={17} />
            {w("Paste bank SMS", "الصق رسالة البنك")}
          </button>
        }
      />
      <nav
        className="bank-links"
        aria-label={w("Bank message settings", "إعدادات رسايل البنك")}
      >
        <Link className="text-link" href="/pending/formats">
          <Icon name="receipt" size={16} />
          {w("Bank formats", "صيغ رسائل البنوك")}
        </Link>
        <a className="bank-phone-jump text-link" href="#devices">
          <Icon name="phone" size={16} />
          {w("Connected phones", "الموبايلات المربوطة")}
        </a>
      </nav>
      {accountError && <SyncError retry={() => void refresh()} />}
      <div className="bank-columns">
        <section
          className="section bank-queue"
          id="review"
          aria-labelledby="bank-queue-heading"
        >
          <div
            className="tabs row"
            role="tablist"
            aria-label={w("Message lists", "قوائم الرسائل")}
            style={{ marginBottom: "0.75rem" }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "pending"}
              className={
                tab === "pending" ? "btn btn-primary" : "btn btn-subtle"
              }
              onClick={() => switchTab("pending")}
            >
              {w("Pending", "قيد المراجعة")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "reviewed"}
              className={
                tab === "reviewed" ? "btn btn-primary" : "btn btn-subtle"
              }
              onClick={() => switchTab("reviewed")}
            >
              {w("Reviewed", "تمت مراجعتها")}
            </button>
          </div>
          <div className="bank-queue-heading">
            <h2 id="bank-queue-heading" tabIndex={-1} ref={queueHeading}>
              {tab === "pending"
                ? w("For review", "رسائل للمراجعة")
                : w("Reviewed messages", "رسائل تمت مراجعتها")}
              {data && (
                <span className="bank-quantity">
                  {nf.format(data.totalCount)}
                </span>
              )}
            </h2>
            <button
              type="button"
              className="text-link"
              disabled={!userId || refreshing}
              onClick={requestRefresh}
            >
              <Icon name="repeat" size={15} />
              {w("Refresh", "تحديث")}
            </button>
          </div>
          {notice && (
            <p className="notice" role="status">
              {notice}{" "}
              {showLedger && (
                <Link href="/history" className="text-link">
                  {w("Open ledger", "افتح الدفتر")}
                </Link>
              )}
            </p>
          )}
          {(Boolean(data?.totalCount) || search || searchInput) && (
            <form className="bank-search" role="search" onSubmit={applySearch}>
              <label htmlFor="bank-search" className="sr-only">
                {w("Search bank messages", "ابحث في رسائل البنك")}
              </label>
              <input
                id="bank-search"
                type="search"
                maxLength={160}
                autoComplete="off"
                dir="auto"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={w(
                  "Search merchant, sender or reference",
                  "ابحث بالتاجر أو المرسل أو رقم العملية",
                )}
              />
              <button
                type="submit"
                className="icon-btn"
                aria-label={w("Search", "بحث")}
              >
                <Icon name="search" size={17} />
              </button>
            </form>
          )}
          {tab === "pending" && data && data.items.length > 0 && (
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                marginBottom: "0.65rem",
              }}
            >
              <label className="bank-check">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds((prev) => [
                        ...new Set([...prev, ...pageIds]),
                      ]);
                    } else {
                      setSelectedIds((prev) =>
                        prev.filter((id) => !pageIds.includes(id)),
                      );
                    }
                  }}
                />
                <span>{w("Select all on page", "تحديد الكل في الصفحة")}</span>
              </label>
            </div>
          )}
          {tab === "pending" && selectedIds.length > 0 && (
            <div
              className="bulk-bar notice stack"
              role="region"
              aria-label={w("Bulk actions", "إجراءات جماعية")}
              style={{ marginBottom: "0.75rem" }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>
                  {w(
                    `${nf.format(selectedIds.length)} selected`,
                    `تم تحديد ${nf.format(selectedIds.length)}`,
                  )}
                </strong>
                <button
                  type="button"
                  className="text-action"
                  disabled={bulkBusy}
                  onClick={() => setSelectedIds([])}
                >
                  {w("Clear", "إلغاء التحديد")}
                </button>
              </div>
              <div className="row" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <select
                  aria-label={w(
                    "Category for bulk approve",
                    "فئة الموافقة الجماعية",
                  )}
                  value={effectiveBulkCategory}
                  disabled={bulkBusy}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  style={{ flex: "1 1 11rem" }}
                >
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {categoryLabel(c.name, ar)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={bulkBusy || !effectiveBulkCategory}
                  onClick={() => void handleBulk("approve")}
                >
                  {w("Bulk approve", "موافقة جماعية")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={bulkBusy}
                  onClick={() => void handleBulk("deny")}
                >
                  {w("Bulk deny", "رفض جماعي")}
                </button>
              </div>
            </div>
          )}
          {failure === key && (
            <p role="alert" className="notice">
              {w("Couldn’t refresh Pending.", "مقدرناش نحدّث قائمة المراجعة.")}{" "}
              <button
                type="button"
                className="text-link"
                onClick={requestRefresh}
              >
                {w("Retry", "حاول تاني")}
              </button>
            </p>
          )}
          {!data && failure !== key ? (
            <LoadingRows />
          ) : (
            data &&
            (data.items.length ? (
              <>
                <ul className="bank-rows">
                  {data.items.map((item) =>
                    tab === "pending" ? (
                      <BankRow
                        key={item.id}
                        item={item}
                        disabled={!ready}
                        selected={selectedIds.includes(item.id)}
                        onToggleSelect={(checked) =>
                          setSelectedIds((prev) =>
                            checked
                              ? [...new Set([...prev, item.id])]
                              : prev.filter((id) => id !== item.id),
                          )
                        }
                        onQuickDeny={() => void handleQuickDeny(item)}
                        denying={denyingId === item.id}
                        onReview={() => {
                          if (overview)
                            setPanel({
                              kind: "review",
                              alert: item,
                              currency: overview.currency,
                            });
                        }}
                      />
                    ) : (
                      <ReviewedRow
                        key={item.id}
                        item={item}
                        disabled={!ready}
                        restoring={restoringId === item.id}
                        onRestore={() => void handleRestore(item.id)}
                      />
                    ),
                  )}
                </ul>
                {(cursors.length > 0 || data.nextCursor) && (
                  <nav
                    className="bank-paging"
                    aria-label={w("Pending pages", "صفحات المراجعة")}
                  >
                    <button
                      type="button"
                      className="btn btn-subtle"
                      disabled={!cursors.length || refreshing}
                      onClick={() =>
                        setCursors((values) => values.slice(0, -1))
                      }
                    >
                      {w("Previous", "السابق")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-subtle"
                      disabled={!data.nextCursor || refreshing}
                      onClick={() => {
                        if (data.nextCursor)
                          setCursors((values) => [...values, data.nextCursor!]);
                      }}
                    >
                      {w("Next", "التالي")}
                    </button>
                  </nav>
                )}
              </>
            ) : (
              <div className="bank-empty">
                <Icon name={search ? "search" : "inbox"} size={28} />
                <h3>
                  {search
                    ? w("No matching messages", "مفيش رسائل مطابقة")
                    : tab === "reviewed"
                      ? w("No reviewed messages yet", "لسه مفيش رسائل متراجعة")
                      : w("You’re all caught up", "راجعت كل الرسائل")}
                </h3>
                <p>
                  {search
                    ? w(
                        "Try a different merchant, sender or reference.",
                        "جرّب اسم تاجر أو مرسل أو رقم عملية مختلف.",
                      )
                    : tab === "reviewed"
                      ? w(
                          "Approved and denied bank messages appear here so you can inspect or restore denied ones.",
                          "الرسائل اللي وافقت عليها أو رفضتها بتظهر هنا عشان تراجعها أو تستعيد المرفوضة.",
                        )
                      : w(
                          "New bank alerts from your phone will appear here. You can also paste a message.",
                          "رسائل البنك الجديدة من موبايلك هتظهر هنا. وتقدر تلصق رسالة بنفسك.",
                        )}
                </p>
                {search && (
                  <button
                    className="text-link"
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                      setCursors([]);
                    }}
                  >
                    {w("Clear search", "امسح البحث")}
                  </button>
                )}
              </div>
            ))
          )}
        </section>
        <BankDevices />
      </div>
      {panel?.kind === "paste" && (
        <PasteBankMessage
          onClose={() => setPanel(null)}
          onImported={imported}
          onBatchImported={batchImported}
        />
      )}
      {panel?.kind === "review" && (
        <PendingReview
          key={panel.alert.id}
          alert={panel.alert}
          currency={panel.currency}
          onClose={() => setPanel(null)}
          onDecided={decided}
        />
      )}
    </main>
  );
}
