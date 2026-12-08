"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getFinanceOverview, payOccurrence, repeatLastCycle } from "@/lib/actions";
import { addDays, cairoDate, cents } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { useStore } from "@/lib/store";
import type { FinanceOverview, Occurrence, Transaction } from "@/lib/types";
import { EditTransactionModal } from "@/components/EditTransactionModal";
import { LedgerForm } from "@/components/LedgerForm";
import {
  categoryLabel,
  Dialog,
  displayDate,
  Icon,
  Money,
  PageHeading,
  SectionHeading,
} from "@/components/ui/Daftar";
import {
  ActionLink,
  Blank,
  cycleLabel,
  EntryRow,
  LoadingRows,
  SyncError,
} from "@/components/ui/LedgerViews";

function Pacing({
  points,
  currency,
}: {
  points: FinanceOverview["pacing"];
  currency: string;
}) {
  const { isRTL: ar } = useTranslation();
  const high = points.reduce(
    (max, p) => Math.max(max, p.ideal, p.remaining ?? 0),
    0,
  );
  const low = points.reduce(
    (min, p) => Math.min(min, p.ideal, p.remaining ?? 0),
    0,
  );
  const range = high - low || 1;
  const x = (i: number) =>
    (ar
      ? 1 - i / Math.max(points.length - 1, 1)
      : i / Math.max(points.length - 1, 1)) *
      392 +
    4;
  const y = (v: number) => 95 - ((v - low) / range) * 88;
  const line = (ideal: boolean) =>
    points
      .map((p, i) => {
        const value = ideal ? p.ideal : p.remaining;
        return value === null ? "" : x(i) + "," + y(value);
      })
      .filter(Boolean)
      .join(" ");
  const label = ar
    ? "المتبقي الفعلي مقارنة بالميزانية المخططة"
    : "Actual and planned budget remaining";
  const actual = points.filter((p) => p.remaining !== null);
  const latest = actual.at(-1);
  return (
    <figure className="chart-figure">
      <svg
        viewBox="0 0 400 102"
        className="pacing-svg"
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id="pacing-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[8, 51, 95].map((h) => (
          <line
            key={h}
            x1="3"
            y1={h}
            x2="397"
            y2={h}
            stroke="var(--line)"
            strokeWidth="1"
          />
        ))}
        <polyline
          points={line(true)}
          fill="none"
          stroke="var(--control)"
          strokeWidth="2.1"
          strokeDasharray="5 5"
        />
        {actual.length > 0 && (
          <>
            {actual.length > 1 && (
              <polygon
                points={`${x(points.indexOf(actual[0]))},95 ${line(false)} ${x(points.indexOf(latest!))},95`}
                fill="url(#pacing-fill)"
              />
            )}
            <polyline
              points={line(false)}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle
              cx={x(points.indexOf(latest!))}
              cy={y(latest!.remaining!)}
              r="7.5"
              fill="currentColor"
              fillOpacity="0.18"
            />
            <circle
              cx={x(points.indexOf(latest!))}
              cy={y(latest!.remaining!)}
              r="3.8"
              fill="currentColor"
            />
          </>
        )}
      </svg>
      <div className="chart-axis">
        <span>
          {displayDate(points[0].day, ar, { day: "numeric", month: "short" })}
        </span>
        <span>
          {displayDate(points[points.length - 1].day, ar, {
            day: "numeric",
            month: "short",
          })}
        </span>
      </div>
      <figcaption className="chart-legend">
        {latest && (
          <span className="sr-only">{displayDate(latest.day, ar)}</span>
        )}
        <span>
          <i />
          {ar ? "الفعلي" : "Actual"}
          {latest?.remaining != null && (
            <Money amount={latest.remaining} currency={currency} />
          )}
        </span>
        <span>
          <i className="ideal" />
          {ar ? "المخطط" : "Planned"}
          {latest && <Money amount={latest.ideal} currency={currency} />}
        </span>
      </figcaption>
    </figure>
  );
}

export default function Home() {
  const { isRTL: ar } = useTranslation();
  const {
    overview,
    error,
    refresh,
    mutate,
    userId,
    revision,
    isOfflineSnapshot,
    queuedCount,
    syncingQueue,
    syncNow,
  } = useStore();
  const [selected, setSelected] = useState("");
  const [archive, setArchive] = useState<{
    id: string;
    revision: number;
    data: FinanceOverview | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [paying, setPaying] = useState<Occurrence | null>(null);
  const [repeating, setRepeating] = useState(false);
  const [repeatError, setRepeatError] = useState("");
  const repeatKey = useRef("");
  const w = (en: string, arabic: string) => (ar ? arabic : en);
  useEffect(() => {
    if (!selected || !userId) return;
    let alive = true;
    getFinanceOverview(selected)
      .then((data) => {
        if (alive)
          setArchive({
            id: selected,
            revision,
            data: data.ownerId === userId ? data : null,
          });
      })
      .catch(() => {
        if (alive) setArchive({ id: selected, revision, data: null });
      });
    return () => {
      alive = false;
    };
  }, [selected, userId, revision, attempt]);
  const current = selected
    ? archive?.id === selected && archive.revision === revision
      ? archive.data
      : undefined
    : overview;
  const failed = selected
    ? current === null && archive?.id === selected
    : Boolean(error && !overview);
  const cycle = current?.selectedCycle;
  const numbers = current?.totals;
  const historic = current?.selectedCycle?.id !== current?.activeCycle?.id;
  const ledgerLink = cycle
    ? "/history?cycleId=" + encodeURIComponent(cycle.id)
    : "/history";
  const today = cairoDate();
  const available = numbers?.available ?? 0;
  const overdue = !historic ? (current?.overdueOccurrences ?? []) : [];
  const unpaid = current?.occurrences.filter((o) => !o.paid) || [];
  const due = unpaid.slice(0, 3);
  const moreDueCount = Math.max(0, unpaid.length - 3);
  const remPref = current?.reminderPreference;
  const daysBefore = remPref?.daysBefore ?? 3;
  const dueHorizon = addDays(today, daysBefore);
  const dueSoon = !historic
    ? unpaid.filter((o) => o.dueDate >= today && o.dueDate <= dueHorizon)
    : [];
  const categoryLimits = new Map(
    (current?.categories ?? [])
      .filter((c) => !c.archived && c.monthlyLimit && c.monthlyLimit > 0)
      .map((c) => [c.name, c.monthlyLimit!]),
  );
  const capAlerts =
    !historic && remPref?.dailyBudgetAlert !== false
      ? (current?.breakdown ?? []).filter((b) => {
          const limit = categoryLimits.get(b.category);
          return Boolean(
            limit && limit > 0 && cents(b.total) * 100 >= cents(limit) * 80,
          );
        })
      : [];
  const nf = new Intl.NumberFormat(ar ? "ar-EG" : "en");
  const handleRepeatLastMonth = async () => {
    if (repeating) return;
    setRepeating(true);
    setRepeatError("");
    repeatKey.current ||= crypto.randomUUID();
    try {
      await mutate((ledger) =>
        repeatLastCycle(
          { mode: "monthly", month: today.slice(0, 7) },
          { carryOverSurplus: false },
          repeatKey.current,
          ledger,
        ),
      );
      repeatKey.current = "";
    } catch (err) {
      setRepeatError(
        localizeError(
          err,
          ar,
          w(
            "Could not repeat last month. Check your cycles in Plan.",
            "مقدرناش نكرر الشهر اللي فات. راجع الفترات في الخطة.",
          ),
        ),
      );
    } finally {
      setRepeating(false);
    }
  };
  const categoryColors = new Map(
    current?.categories.map((c) => [c.name, c.color]),
  );
  const retry = () => {
    if (selected) {
      setArchive(null);
      setAttempt((n) => n + 1);
    } else void refresh();
  };
  const headingDetail = displayDate(cairoDate(), ar, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <main className="page">
      <div className="today-heading">
        <PageHeading
          title={w("Today", "النهارده")}
          detail={headingDetail}
          action={
            overview?.cycles.length ? (
              <label className="period-select">
                <Icon name="calendar" size={16} />
                <span className="sr-only">
                  {w("Budget period", "فترة الميزانية")}
                </span>
                <select
                  aria-label={w("Budget period", "فترة الميزانية")}
                  value={selected || overview.activeCycle?.id || ""}
                  onChange={(e) =>
                    setSelected(
                      e.target.value === overview.activeCycle?.id
                        ? ""
                        : e.target.value,
                    )
                  }
                >
                  {!overview.activeCycle && (
                    <option value="">
                      {w("Select a period", "اختار فترة")}
                    </option>
                  )}
                  {overview.cycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {cycleLabel(c, ar)}
                    </option>
                  ))}
                </select>
              </label>
            ) : undefined
          }
        />
        <nav
          className="capture-actions"
          aria-label={w("Record an expense", "سجّل مصروف")}
        >
          <Link href="/add?mode=manual">
            <Icon name="type" size={17} />
            {w("Type expense", "اكتب مصروف")}
          </Link>
          <Link href="/add?mode=voice">
            <Icon name="mic" size={17} />
            {w("Voice note", "تسجيل صوتي")}
          </Link>
        </nav>
      </div>
      {failed ? (
        <SyncError retry={retry} />
      ) : !current || !numbers ? (
        <LoadingRows />
      ) : (
        <>
          {error && <SyncError retry={() => void refresh()} />}
          {(isOfflineSnapshot || queuedCount > 0) && (
            <div className="notice offline-banner" role="status">
              <div className="stack" style={{ gap: "0.2rem" }}>
                {isOfflineSnapshot && (
                  <strong>
                    {w(
                      "Offline mode — showing your last saved snapshot.",
                      "أنت أوفلاين — بنعرض آخر نسخة محفوظة على جهازك.",
                    )}
                  </strong>
                )}
                {queuedCount > 0 && (
                  <p>
                    {w(
                      `${nf.format(queuedCount)} queued ${queuedCount === 1 ? "entry" : "entries"} waiting to sync.`,
                      `عندك ${nf.format(queuedCount)} ${queuedCount === 1 ? "عملية متأجلة" : "عمليات متأجلة"} في انتظار المزامنة.`,
                    )}
                  </p>
                )}
              </div>
              {queuedCount > 0 && (
                <button
                  type="button"
                  className="btn btn-subtle"
                  disabled={syncingQueue}
                  onClick={() => void syncNow()}
                >
                  {syncingQueue
                    ? w("Syncing…", "بنزامن…")
                    : w("Sync now", "زامن دلوقتي")}
                </button>
              )}
            </div>
          )}
          {remPref?.inAppEnabled !== false &&
            (dueSoon.length > 0 || capAlerts.length > 0) && (
              <section
                className="notice stack"
                role="status"
                style={{ marginBottom: "1rem" }}
              >
                <div className="row space-between">
                  <strong>
                    {w("Reminders", "تذكيرات مهمة")}
                  </strong>
                  <Link className="text-link" href="/settings#reminders">
                    {w("Settings", "الإعدادات")}
                  </Link>
                </div>
                <p>
                  {dueSoon.length > 0 && (
                    <span>
                      {w(
                        `${nf.format(dueSoon.length)} payment(s) due within ${nf.format(daysBefore)} day(s).`,
                        `عندك ${nf.format(dueSoon.length)} التزام مستحق خلال ${nf.format(daysBefore)} يوم.`,
                      )}
                    </span>
                  )}
                  {dueSoon.length > 0 && capAlerts.length > 0 && " · "}
                  {capAlerts.length > 0 && (
                    <span>
                      {w(
                        `${nf.format(capAlerts.length)} category budget(s) reached 80%+.`,
                        `${nf.format(capAlerts.length)} فئة وصلت ٨٠٪ أو أكتر من حدها الشهري.`,
                      )}
                    </span>
                  )}
                </p>
              </section>
            )}
          {overdue.length > 0 && (
            <section
              className="notice stack"
              role="region"
              aria-label={w("Overdue payments", "التزامات متأخرة")}
              style={{ marginBottom: "1rem" }}
            >
              <div className="row space-between">
                <strong>
                  {w(
                    `${overdue.length} overdue payment${overdue.length > 1 ? "s" : ""} from previous periods`,
                    `عندك ${new Intl.NumberFormat("ar-EG").format(overdue.length)} ${overdue.length === 1 ? "التزام متأخر" : "التزامات متأخرة"} من فترات فاتت`,
                  )}
                </strong>
                <Link className="text-link" href="/commitments#payments">
                  {w("View in Plan", "عرض في الخطة")}
                </Link>
              </div>
              <ul className="due-list">
                {overdue.slice(0, 4).map((o) => (
                  <li
                    key={o.kind + o.commitmentId + o.dueDate}
                    className="due-row"
                  >
                    <div className="entry-main">
                      <strong dir="auto">{o.name}</strong>
                      <small className="row">
                        <span>
                          {displayDate(o.dueDate, ar, {
                            day: "numeric",
                            month: "short",
                          })}
                        </span>
                        <span className="badge badge-danger">
                          {w("Overdue", "متأخر")}
                        </span>
                      </small>
                    </div>
                    <div className="row" style={{ flexShrink: 0 }}>
                      <Money amount={o.amount} currency={current.currency} />
                      <button
                        type="button"
                        className="btn btn-subtle"
                        onClick={() => setPaying(o)}
                      >
                        {w("Pay", "ادفع")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {cycle ? (
            <>
              <section
                className="ledger-sheet"
                aria-label={w("Period balance", "رصيد الفترة")}
              >
                <div className="balance-body">
                  <div className="balance-caption">
                    <Icon name="wallet" size={17} />
                    <span>{w("Available to spend", "المتاح للصرف")}</span>
                    {numbers.daysLeft !== null && !historic && (
                      <span className="badge badge-accent days-pill">
                        {numbers.daysLeft === 1
                          ? w("1 day left", "فاضل يوم واحد")
                          : numbers.daysLeft === 2
                            ? w("2 days left", "فاضل يومين")
                            : w(
                                `${numbers.daysLeft} days left`,
                                `فاضل ${new Intl.NumberFormat("ar-EG").format(numbers.daysLeft)} ${numbers.daysLeft <= 10 ? "أيام" : "يوم"}`,
                              )}
                      </span>
                    )}
                    {numbers.receipts > 0 && (
                      <span className="badge badge-good receipts-badge">
                        {w("Receipts", "مستلم")} +
                        <Money
                          amount={numbers.receipts}
                          currency={current.currency}
                        />
                      </span>
                    )}
                  </div>
                  <div
                    className={
                      "balance-figure" + (available < 0 ? " over" : "")
                    }
                  >
                    <Money amount={available} currency={current.currency} />
                  </div>
                </div>
                {numbers.budget > 0 && (
                  <div
                    className="budget-trail"
                    aria-hidden="true"
                  >
                    <span
                      style={{
                        width: `${Math.min(100, Math.max(0, (numbers.spent / numbers.budget) * 100))}%`,
                      }}
                    />
                    <span
                      style={{
                        width: `${Math.min(
                          Math.max(0, 100 - (numbers.spent / numbers.budget) * 100),
                          Math.max(0, ((numbers.reserved + numbers.savingsTransfers) / numbers.budget) * 100),
                        )}%`,
                      }}
                    />
                  </div>
                )}
                <div className="balance-foot">
                  <span className="muted">{cycleLabel(cycle, ar)}</span>
                  {numbers.safeDaily !== null && !historic && (
                    <span>
                      {w("Spent today", "مصروف النهارده")}{" "}
                      <strong
                        className={
                          numbers.spentToday > numbers.safeDaily
                            ? "over"
                            : undefined
                        }
                      >
                        <Money
                          amount={numbers.spentToday}
                          currency={current.currency}
                        />
                      </strong>{" "}
                      <span className="muted">
                        /{" "}
                        <Money
                          amount={numbers.safeDaily}
                          currency={current.currency}
                        />{" "}
                        {w("daily", "متاح يومياً")}
                      </span>
                    </span>
                  )}
                </div>
              </section>
              <dl className="stats">
                {[
                  [w("Budget", "الميزانية"), numbers.budget],
                  [w("Spent", "المصروف"), numbers.spent],
                  [w("Due payments", "مدفوعات مستحقة"), numbers.reserved],
                  [
                    w("Moved to savings", "تحويل للادخار"),
                    numbers.savingsTransfers,
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <Money
                        amount={Number(value)}
                        currency={current.currency}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <section className="ledger-sheet first-cycle">
              <div className="stack">
                <h2>{w("Set up your budget", "ظبّط ميزانيتك")}</h2>
                <p className="muted">
                  {w(
                    "Choose a month or payday cycle to see what is available after expenses and upcoming payments.",
                    "اختار شهر أو دورة من يوم القبض علشان تعرف المتاح بعد المصاريف والمدفوعات الجاية.",
                  )}
                </p>
                {repeatError && (
                  <p className="error-message" role="alert">
                    {repeatError}
                  </p>
                )}
                <div className="row">
                  {overview && overview.cycles.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={repeating}
                      onClick={() => void handleRepeatLastMonth()}
                    >
                      <Icon name="repeat" size={16} />
                      {repeating
                        ? w("Repeating…", "بنجهّز…")
                        : w("Repeat last month", "كرّر الشهر اللي فات")}
                    </button>
                  )}
                  <ActionLink href="/commitments#budget">
                    {w("Set up a period", "إعداد الفترة")}
                  </ActionLink>
                </div>
              </div>
              <div className="paper-mark" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
            </section>
          )}
          <div className="dashboard-grid">
            <div>
              <section className="section">
                <SectionHeading
                  title={w("Recent entries", "آخر العمليات")}
                  action={
                    <ActionLink href={ledgerLink}>
                      {w("Ledger", "الدفتر")}
                    </ActionLink>
                  }
                />
                {current.recent.length ? (
                  <ul className="entries">
                    {current.recent.slice(0, 5).map((tx) => (
                      <EntryRow
                        key={tx.id}
                        entry={tx}
                        currency={current.currency}
                        edit={() => setEditing(tx)}
                      />
                    ))}
                  </ul>
                ) : (
                  <Blank title={w("Your ledger is ready", "دفترك جاهز")}>
                    {w(
                      "Your first entry will appear here.",
                      "أول عملية تسجّلها هتظهر هنا.",
                    )}
                  </Blank>
                )}
              </section>
              {cycle && (
                <section className="section">
                  <SectionHeading
                    title={w("Spending by category", "الصرف حسب الفئة")}
                  />
                  {current.breakdown.length ? (
                    <ul className="category-list">
                      {current.breakdown.map((c) => {
                        const pct = Math.min(100, Math.round(c.percent * 100));
                        const dotColor = categoryColors.get(c.category);
                        const limit = categoryLimits.get(c.category);
                        const capPct =
                          limit && limit > 0
                            ? Math.round((cents(c.total) / cents(limit)) * 100)
                            : null;
                        const capOver = Boolean(
                          limit && limit > 0 && cents(c.total) > cents(limit),
                        );
                        const capWarn = Boolean(
                          !capOver && capPct !== null && capPct >= 80,
                        );
                        return (
                          <li key={c.category}>
                            <Link
                              href={
                                ledgerLink +
                                "&category=" +
                                encodeURIComponent(c.category)
                              }
                            >
                              <div className="category-row-head">
                                <span className="category-name">
                                  <i
                                    className="category-dot"
                                    style={{ backgroundColor: dotColor }}
                                  />
                                  {categoryLabel(c.category, ar)}
                                  {capOver && (
                                    <span className="badge badge-danger cap-over">
                                      {w(
                                        `Over cap (${nf.format(capPct!)}%)`,
                                        `تجاوز الحد (${nf.format(capPct!)}%)`,
                                      )}
                                    </span>
                                  )}
                                  {capWarn && (
                                    <span className="badge badge-warn cap-warn">
                                      {w(
                                        `${nf.format(capPct!)}% of cap`,
                                        `${nf.format(capPct!)}% من الحد`,
                                      )}
                                    </span>
                                  )}
                                </span>
                                <span className="category-row-values">
                                  <span className="category-pct">
                                    {nf.format(pct)}%
                                  </span>
                                  <Money
                                    amount={c.total}
                                    currency={current.currency}
                                  />
                                </span>
                              </div>
                              <div
                                className="category-bar-track"
                                aria-hidden="true"
                              >
                                <div
                                  className="category-bar-fill"
                                  style={{
                                    width: `${Math.max(2, pct)}%`,
                                    backgroundColor: dotColor || "var(--accent)",
                                  }}
                                />
                              </div>
                              {limit && limit > 0 && capPct !== null && (
                                <div className="cap-bar" aria-hidden="true">
                                  <div
                                    className={
                                      "cap-fill" +
                                      (capOver
                                        ? " cap-over"
                                        : capWarn
                                          ? " cap-warn"
                                          : "")
                                    }
                                    style={{
                                      width: `${Math.min(100, Math.max(2, capPct))}%`,
                                    }}
                                  />
                                </div>
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="muted">
                      {w(
                        "No spending in this period yet.",
                        "مفيش مصاريف في الفترة دي لسه.",
                      )}
                    </p>
                  )}
                </section>
              )}
            </div>
            <div>
              {cycle && current.pacing.length > 1 && numbers.budget > 0 && (
                <section className="section">
                  <SectionHeading title={w("Budget pace", "معدل الصرف")} />
                  <Pacing points={current.pacing} currency={current.currency} />
                  {numbers.paceDelta !== null && !historic && (
                    <p
                      className={
                        "pace-status badge " +
                        (numbers.paceDelta >= -1 ? "badge-good" : "badge-warn")
                      }
                    >
                      {Math.abs(numbers.paceDelta) < 1 ? (
                        w("Right on track", "ماشي على الميزانية بالظبط")
                      ) : numbers.paceDelta > 0 ? (
                        <>
                          {w("Ahead of budget by", "أقل من المخطط بـ")}{" "}
                          <Money
                            amount={numbers.paceDelta}
                            currency={current.currency}
                          />
                        </>
                      ) : (
                        <>
                          {w("Behind pace by", "أسرع من المخطط بـ")}{" "}
                          <Money
                            amount={Math.abs(numbers.paceDelta)}
                            currency={current.currency}
                          />
                        </>
                      )}
                    </p>
                  )}
                </section>
              )}
              <section className="section">
                <SectionHeading
                  title={w("Payments due", "مدفوعات مستحقة")}
                  action={
                    <ActionLink href="/commitments#payments">
                      {w("Plan", "الخطة")}
                    </ActionLink>
                  }
                />
                {due.length ? (
                  <>
                    <ul className="due-list">
                      {due.map((o) => (
                        <li
                          key={o.commitmentId + o.dueDate}
                          className="due-row"
                        >
                          <div className="entry-main">
                            <strong dir="auto">{o.name}</strong>
                            <small className="row">
                              <span>
                                {displayDate(o.dueDate, ar, {
                                  day: "numeric",
                                  month: "short",
                                })}
                              </span>
                              {o.dueDate < today && (
                                <span className="badge badge-danger">
                                  {w("Overdue", "متأخر")}
                                </span>
                              )}
                              {o.dueDate === today && (
                                <span className="badge badge-warn">
                                  {w("Due today", "مستحق النهارده")}
                                </span>
                              )}
                            </small>
                          </div>
                          <div className="row" style={{ flexShrink: 0 }}>
                            <Money
                              amount={o.amount}
                              currency={current.currency}
                            />
                            <button
                              type="button"
                              className="btn btn-subtle"
                              onClick={() => setPaying(o)}
                            >
                              {w("Pay", "ادفع")}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {moreDueCount > 0 && (
                      <ActionLink href="/commitments#payments">
                        {w(
                          `+${moreDueCount} more`,
                          `+${new Intl.NumberFormat("ar-EG").format(moreDueCount)} تانيين`,
                        )}
                      </ActionLink>
                    )}
                  </>
                ) : (
                  <p className="muted">
                    {w(
                      "No unpaid commitments for this period.",
                      "مفيش التزامات غير مدفوعة للفترة دي.",
                    )}
                  </p>
                )}
              </section>
              {cycle && (
                <section className="section">
                  <SectionHeading
                    title={w("Sadqa", "الصدقة")}
                    action={
                      <ActionLink href="/add?category=Sadqa">
                        {w("Record", "تسجيل")}
                      </ActionLink>
                    }
                  />
                  <p>
                    <Money
                      amount={numbers.sadqaSpent}
                      currency={current.currency}
                    />{" "}
                    <span className="muted">
                      {w("given this period", "خرجت في الفترة دي")}
                    </span>
                  </p>
                  {numbers.sadqaGoal > 0 && (
                    <>
                      <div
                        className="progress-track"
                        role="progressbar"
                        aria-label={w("Sadqa", "الصدقة")}
                        aria-valuenow={Math.min(numbers.sadqaSpent, numbers.sadqaGoal)}
                        aria-valuemin={0}
                        aria-valuemax={numbers.sadqaGoal}
                      >
                        <div
                          className="progress-fill good"
                          style={{
                            width: `${Math.min(100, Math.round((numbers.sadqaSpent / numbers.sadqaGoal) * 100))}%`,
                          }}
                        />
                      </div>
                      <p className="muted">
                        {w("Target", "المستهدف")}{" "}
                        <Money
                          amount={numbers.sadqaGoal}
                          currency={current.currency}
                        />
                      </p>
                    </>
                  )}
                </section>
              )}
              {current.goals.length > 0 && (
                <section className="section">
                  <SectionHeading
                    title={w("Savings goals", "أهداف الادخار")}
                    action={
                      <ActionLink href="/commitments#goals">
                        {w("View", "عرض")}
                      </ActionLink>
                    }
                  />
                  <ul className="due-list">
                    {current.goals.slice(0, 3).map((g) => {
                      const pct =
                        g.targetAmount > 0
                          ? Math.min(
                              100,
                              Math.round((g.currentAmount / g.targetAmount) * 100),
                            )
                          : 0;
                      return (
                        <li key={g.id}>
                          <div className="due-goal">
                            <div className="due-goal-head">
                              <span dir="auto">{g.title}</span>
                              <span>
                                <Money
                                  amount={g.currentAmount}
                                  currency={current.currency}
                                />
                                {g.targetAmount > 0 && (
                                  <span className="muted">
                                    {" / "}
                                    <Money
                                      amount={g.targetAmount}
                                      currency={current.currency}
                                    />
                                  </span>
                                )}
                              </span>
                            </div>
                            {g.targetAmount > 0 && (
                              <div className="progress-track" aria-hidden="true">
                                <div
                                  className="progress-fill"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </>
      )}
      {editing && (
        <EditTransactionModal
          key={editing.id}
          transaction={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {paying && (
        <Dialog
          title={w("Confirm payment", "تأكيد الدفعة")}
          onClose={() => setPaying(null)}
        >
          <LedgerForm
            label={w("Confirm payment", "أكّد الدفعة")}
            onSaved={() => setPaying(null)}
            save={(_, key) =>
              mutate((ledger) =>
                payOccurrence(
                  paying.kind,
                  paying.commitmentId,
                  paying.dueDate,
                  key,
                  ledger,
                ),
              )
            }
          >
            <p>
              <bdi>{paying.name}</bdi> ·{" "}
              {displayDate(paying.dueDate, ar, {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </p>
            <strong>
              <Money amount={paying.amount} currency={current?.currency} />
            </strong>
          </LedgerForm>
        </Dialog>
      )}
    </main>
  );
}
