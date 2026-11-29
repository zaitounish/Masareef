"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getFinanceOverview } from "@/lib/actions";
import { cairoDate } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import type { FinanceOverview } from "@/lib/types";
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
  const { overview, error, refresh, userId, revision } = useStore();
  const [selected, setSelected] = useState("");
  const [archive, setArchive] = useState<{
    id: string;
    revision: number;
    data: FinanceOverview | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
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
  const available = numbers?.available ?? 0;
  const due = current?.occurrences.filter((o) => !o.paid).slice(0, 3) || [];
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
          {cycle ? (
            <>
              <section
                className="ledger-sheet"
                aria-label={w("Period balance", "رصيد الفترة")}
              >
                <div className="balance-body">
                  <div className="balance-caption">
                    <Icon name="wallet" size={17} />
                    {w("Available to spend", "المتاح للصرف")}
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
                      {w("Daily allowance", "المتاح في اليوم")}{" "}
                      <strong>
                        <Money
                          amount={numbers.safeDaily}
                          currency={current.currency}
                        />
                      </strong>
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
              <div>
                <h2>{w("Set up your budget", "ظبّط ميزانيتك")}</h2>
                <p className="muted">
                  {w(
                    "Choose a month or payday cycle to see what is available after expenses and upcoming payments.",
                    "اختار شهر أو دورة من يوم القبض علشان تعرف المتاح بعد المصاريف والمدفوعات الجاية.",
                  )}
                </p>
                <ActionLink href="/commitments#budget">
                  {w("Set up a period", "إعداد الفترة")}
                </ActionLink>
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
                                </span>
                                <span className="category-row-values">
                                  <span className="category-pct">
                                    {new Intl.NumberFormat(
                                      ar ? "ar-EG" : "en",
                                    ).format(pct)}
                                    %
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
                  <ul className="due-list">
                    {due.map((o) => (
                      <li key={o.commitmentId + o.dueDate}>
                        <div className="entry-main">
                          <strong dir="auto">{o.name}</strong>
                          <small>
                            {displayDate(o.dueDate, ar, {
                              day: "numeric",
                              month: "short",
                            })}
                          </small>
                        </div>
                        <Money amount={o.amount} currency={current.currency} />
                      </li>
                    ))}
                  </ul>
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
    </main>
  );
}
