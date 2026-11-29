"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { listPendingBankMessages } from "@/lib/bank-pending";
import type { BankAlertView } from "@/lib/bank-types";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { useWords } from "@/components/LedgerForm";
import { Icon, Money, PageHeading, displayDate } from "@/components/ui/Daftar";
import { LoadingRows, SyncError } from "@/components/ui/LedgerViews";
import { BankDevices } from "@/components/bank/BankDevices";
import { PasteBankMessage } from "@/components/bank/PasteBankMessage";
import { PendingReview } from "@/components/bank/PendingReview";
import "./pending.css";

type Result = Awaited<ReturnType<typeof listPendingBankMessages>>;
type Panel =
  | { kind: "paste" }
  | { kind: "review"; alert: BankAlertView; currency: string };

function BankRow({
  item,
  onReview,
  disabled,
}: {
  item: BankAlertView;
  onReview: () => void;
  disabled: boolean;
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
    <li>
      <button
        type="button"
        onClick={onReview}
        disabled={disabled}
        className="bank-row"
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
  } = useStore();
  const { isRTL: ar } = useTranslation();
  const w = useWords();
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
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const cursor = cursors.at(-1) || "";
  const key = JSON.stringify([userId, search, cursor]);
  const data = snapshot?.key === key ? snapshot.data : undefined;
  const ready = Boolean(userId && overview && overview.ownerId === userId);
  const requestRefresh = () => setTick((n) => n + 1);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    let running = false;
    async function read() {
      if (running || !live) return;
      running = true;
      setRefreshing(true);
      try {
        const value = await listPendingBankMessages(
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
  }, [userId, key, search, cursor, revision, tick]);

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setCursors([]);
    setNotice("");
  }
  function decided(row: BankAlertView, intended?: "approved" | "denied") {
    setPanel(null);
    setShowLedger(row.status === "approved");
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
          <div className="bank-queue-heading">
            <h2 id="bank-queue-heading" tabIndex={-1} ref={queueHeading}>
              {w("For review", "رسائل للمراجعة")}
              {data && (
                <span className="bank-quantity">
                  {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                    data.totalCount,
                  )}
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
                {w("Search pending messages", "ابحث في رسائل المراجعة")}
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
                  {data.items.map((item) => (
                    <BankRow
                      key={item.id}
                      item={item}
                      disabled={!ready}
                      onReview={() => {
                        if (overview)
                          setPanel({
                            kind: "review",
                            alert: item,
                            currency: overview.currency,
                          });
                      }}
                    />
                  ))}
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
                    : w("You’re all caught up", "راجعت كل الرسائل")}
                </h3>
                <p>
                  {search
                    ? w(
                        "Try a different merchant, sender or reference.",
                        "جرّب اسم تاجر أو مرسل أو رقم عملية مختلف.",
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
