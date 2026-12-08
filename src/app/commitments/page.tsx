"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Dialog,
  displayDate,
  Icon,
  Money,
  PageHeading,
  SectionHeading,
} from "@/components/ui/Daftar";
import {
  cycleLabel as formatCycleLabel,
  LoadingRows,
  SyncError,
} from "@/components/ui/LedgerViews";
import {
  BudgetForm,
  DepositForm,
  EditGameyaForm,
  EditInstallmentForm,
  EditRecurringForm,
  GoalForm,
  ScheduleForm,
  WithdrawGoalForm,
} from "@/components/plan/PlanForms";
import { PaymentSchedule } from "@/components/plan/PaymentSchedule";
import { DebtSection } from "@/components/plan/DebtSection";
import { AmountField, LedgerForm, fieldText, useWords } from "@/components/LedgerForm";
import {
  deleteBudgetCycle,
  deleteGameya,
  deleteGoal,
  deleteInstallment,
  deleteRecurringExpense,
  payOccurrence,
  payOffInstallment,
  receiveGameya,
  updateGameya,
  updateInstallment,
  updateRecurringExpense,
} from "@/lib/actions";
import { recordWalletTransfer } from "@/lib/wallets";
import { cairoDate, cents, dayDifference } from "@/lib/finance";
import { localizeError } from "@/lib/i18n/error-messages";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import type {
  BudgetCycle,
  Gameya,
  Installment,
  Occurrence,
  RecurringExpense,
  SavingsGoal,
  WalletType,
} from "@/lib/types";
import { MilestoneConfetti } from "@/components/MilestoneConfetti";
import "../account-plan.css";

type Panel =
  | { type: "budget"; cycle?: BudgetCycle | null }
  | { type: "deleteCycle"; cycle: BudgetCycle }
  | { type: "schedule" }
  | { type: "editInstallment"; item: Installment }
  | { type: "editRecurring"; item: RecurringExpense }
  | { type: "editGameya"; item: Gameya }
  | { type: "payOff"; item: Installment; remaining: number }
  | { type: "goal"; goal?: SavingsGoal }
  | { type: "deposit"; goal: SavingsGoal }
  | { type: "withdraw"; goal: SavingsGoal }
  | { type: "pay"; item: Occurrence }
  | { type: "receive"; id: string; name: string; amount: number }
  | { type: "walletTransfer" }
  | {
      type: "remove";
      kind: "gameya" | "installment" | "recurring" | "goal";
      id: string;
      name: string;
    };

export default function PlanPage() {
  const { overview, error, refresh, mutate } = useStore();
  const { isRTL: ar } = useTranslation();
  const w = useWords();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState("");
  const close = () => setPanel(null);
  const dateLabel = (day: string) =>
    displayDate(day, ar, { dateStyle: "medium" });
  const title = w("Plan", "الخطة");

  if (!overview)
    return (
      <main className="page">
        <PageHeading title={title} />
        {error ? <SyncError retry={refresh} /> : <LoadingRows />}
      </main>
    );

  const {
    activeCycle: active,
    totals,
    currency,
    categories,
    goals,
    installments,
    recurringExpenses,
    gameyas,
    wallets = [],
    debts = [],
    overdueOccurrences = [],
  } = overview;
  const walletTypeLabel = (type: WalletType) => {
    switch (type) {
      case "cash":
        return w("Cash", "كاش");
      case "bank":
        return w("Bank", "بنك");
      case "credit_card":
        return w("Credit card", "كارت ائتمان");
      case "instapay":
        return w("InstaPay", "إنستاباي");
      case "vodafone_cash":
        return w("Vodafone Cash", "فودافون كاش");
    }
  };
  const billingCycleLabel = (cycle: RecurringExpense["billingCycle"]) => {
    switch (cycle) {
      case "weekly":
        return w("weekly", "أسبوعي");
      case "biweekly":
        return w("biweekly", "كل أسبوعين");
      case "monthly":
        return w("monthly", "شهري");
      case "quarterly":
        return w("quarterly", "كل ٣ شهور");
      case "semiannual":
        return w("semiannual", "كل ٦ شهور");
      case "yearly":
        return w("yearly", "سنوي");
    }
  };
  const today = cairoDate();
  const cycleLabel = (c: BudgetCycle) => formatCycleLabel(c, ar);
  const accountMoney = (amount: number) => (
    <Money amount={amount} currency={currency} />
  );
  const nf = new Intl.NumberFormat(ar ? "ar-EG" : "en");

  const remainingForInstallment = (i: Installment) => {
    if (i.status === "completed") return 0;
    const paidCents = Math.min(
      cents(i.totalAmount),
      i.paidMonths * cents(i.monthlyAmount),
    );
    return Math.max(0, (cents(i.totalAmount) - paidCents) / 100);
  };

  async function togglePause(
    key: string,
    action: (ledger: { ownerId: string; currency: string }) => Promise<unknown>,
  ) {
    setToggleError("");
    setTogglingKey(key);
    try {
      await mutate(action);
    } catch (err) {
      setToggleError(localizeError(err, ar));
    } finally {
      setTogglingKey(null);
    }
  }

  const titleFor = (p: Panel) => {
    switch (p.type) {
      case "budget":
        return p.cycle
          ? w("Edit budget", "تعديل الميزانية")
          : w("Set up a budget", "حدّد الميزانية");
      case "deleteCycle":
        return w("Delete budget period?", "تحذف فترة الميزانية؟");
      case "schedule":
        return w("Add a commitment", "إضافة التزام");
      case "editInstallment":
        return w("Edit installment", "تعديل القسط");
      case "editRecurring":
        return w("Edit recurring bill", "تعديل الفاتورة المتكررة");
      case "editGameya":
        return w("Edit gam'eya", "تعديل الجمعية");
      case "payOff":
        return w("Pay off installment early", "سداد القسط بالكامل");
      case "goal":
        return p.goal
          ? w("Edit savings goal", "تعديل هدف التحويش")
          : w("New savings goal", "هدف تحويش جديد");
      case "deposit":
        return w("Add to savings", "زوّد تحويشك");
      case "withdraw":
        return w("Withdraw from goal", "اسحب من الهدف");
      case "pay":
        return w("Confirm payment", "تأكيد الدفعة");
      case "receive":
        return w("Receive gam'eya payout", "تسجيل قبض الجمعية");
      case "walletTransfer":
        return w("Transfer between wallets", "تحويل بين المحافظ");
      case "remove":
        return w("Remove from plan?", "تشيله من الخطة؟");
    }
  };

  return (
    <main className="page plan-page">
      <MilestoneConfetti goals={goals} />
      <PageHeading
        title={title}
        detail={
          active
            ? cycleLabel(active)
            : w(
                "Budgets, commitments and savings",
                "الميزانية والالتزامات والتحويش",
              )
        }
        action={
          <button
            className="btn btn-primary"
            onClick={() => setPanel({ type: "schedule" })}
          >
            <Icon name="plus" />
            {w("Add a commitment", "إضافة التزام")}
          </button>
        }
      />
      {!overview.currencyLocked && (
        <p className="section-note">
          {w("Ledger currency", "عملة الدفتر")} · <bdi>{currency}</bdi>{" "}
          <Link className="text-action" href="/settings#currency">
            {w("Change currency", "غيّر العملة")}
          </Link>
        </p>
      )}
      {error && (
        <div className="notice" role="status">
          {w("Showing your last confirmed plan.", "دي آخر خطة اتأكد حفظها.")}{" "}
          <button className="text-action" onClick={refresh}>
            {w("Retry", "حاول تاني")}
          </button>
        </div>
      )}
      {overdueOccurrences.length > 0 && (
        <div className="notice stack" role="region" aria-label={w("Overdue commitments", "التزامات متأخرة")}>
          <strong>
            {w(
              `${nf.format(overdueOccurrences.length)} overdue commitment(s) from the last 90 days`,
              `عندك ${nf.format(overdueOccurrences.length)} التزامات متأخرة من آخر ٩٠ يوم`,
            )}
          </strong>
          <ul className="account-list">
            {overdueOccurrences.slice(0, 5).map((o) => (
              <li
                key={`overdue-${o.kind}-${o.commitmentId}-${o.dueDate}`}
                className="account-line"
              >
                <div>
                  <strong>
                    <bdi>{o.name}</bdi>
                  </strong>
                  <small>
                    {dateLabel(o.dueDate)} ·{" "}
                    <span className="badge badge-danger">
                      {w("Overdue", "متأخر")}
                    </span>
                  </small>
                </div>
                <div className="line-actions">
                  {accountMoney(o.amount)}
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => setPanel({ type: "pay", item: o })}
                  >
                    {w("Pay", "ادفع")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <nav
        aria-label={w("Plan sections", "أقسام الخطة")}
        className="local-links"
      >
        <a href="#payments">{w("Payments", "الدفعات")}</a>
        <a href="#budget">{w("Budget", "الميزانية")}</a>
        <a href="#goals">{w("Savings goals", "أهداف التحويش")}</a>
        <a href="#debts">{w("Debts", "الديون")}</a>
        {wallets.length > 0 && <a href="#wallets">{w("Wallets", "المحافظ")}</a>}
      </nav>
      <div className="plan-columns">
        <div>
          <section id="payments" className="section">
            <SectionHeading title={w("Payment schedule", "مواعيد الدفعات")} />
            <PaymentSchedule
              dateLabel={dateLabel}
              onPay={(item) => setPanel({ type: "pay", item })}
            />
            {toggleError && (
              <p className="notice" role="alert">
                {toggleError}
              </p>
            )}
            <details className="plan-details">
              <summary>
                {w("Manage commitments", "إدارة الالتزامات")}{" "}
                <span>
                  {nf.format(
                    installments.length +
                      recurringExpenses.length +
                      gameyas.length,
                  )}
                </span>
              </summary>
              <ul className="account-list">
                {installments.map((i) => {
                  const remaining = remainingForInstallment(i);
                  const key = "installment-" + i.id;
                  return (
                    <li className="account-line" key={key}>
                      <div>
                        <strong>
                          <bdi>{i.name}</bdi>
                        </strong>
                        <small>
                          {w("Installment", "قسط")}
                          {i.provider ? ` · ${i.provider}` : ""} ·{" "}
                          {nf.format(i.paidMonths)} /{" "}
                          {nf.format(i.totalMonths)} {w("months", "شهر")} ·{" "}
                          {w("Remaining", "متبقي")} {accountMoney(remaining)}
                          {i.status !== "active" && (
                            <>
                              {" "}
                              ·{" "}
                              <span
                                className={
                                  "badge " +
                                  (i.status === "completed"
                                    ? "badge-good"
                                    : "badge-muted")
                                }
                              >
                                {i.status === "completed"
                                  ? w("Completed", "مكتمل")
                                  : w("Paused", "متوقف")}
                              </span>
                            </>
                          )}
                        </small>
                      </div>
                      <div className="line-actions">
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({ type: "editInstallment", item: i })
                          }
                        >
                          {w("Edit", "تعديل")}
                        </button>
                        {i.status !== "completed" && (
                          <>
                            <button
                              type="button"
                              className="text-action"
                              disabled={togglingKey === key}
                              onClick={() =>
                                void togglePause(key, (ledger) =>
                                  updateInstallment(
                                    i.id,
                                    {
                                      status:
                                        i.status === "paused"
                                          ? "active"
                                          : "paused",
                                    },
                                    ledger,
                                  ),
                                )
                              }
                            >
                              {i.status === "paused"
                                ? w("Resume", "تشغيل")
                                : w("Pause", "إيقاف")}
                            </button>
                            <button
                              type="button"
                              className="text-action"
                              onClick={() =>
                                setPanel({
                                  type: "payOff",
                                  item: i,
                                  remaining,
                                })
                              }
                            >
                              {w("Pay off early", "سداد كامل")}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({
                              type: "remove",
                              kind: "installment",
                              id: i.id,
                              name: i.name,
                            })
                          }
                        >
                          {w("Remove", "إزالة")}
                        </button>
                      </div>
                    </li>
                  );
                })}
                {recurringExpenses.map((r) => {
                  const key = "recurring-" + r.id;
                  return (
                    <li className="account-line" key={key}>
                      <div>
                        <strong>
                          <bdi>{r.name}</bdi>
                        </strong>
                        <small>
                          {w("Recurring bill", "فاتورة متكررة")} ·{" "}
                          {accountMoney(r.amount)} ·{" "}
                          {billingCycleLabel(r.billingCycle)}
                          {!r.isActive && (
                            <>
                              {" "}
                              ·{" "}
                              <span className="badge badge-muted">
                                {w("Paused", "متوقفة")}
                              </span>
                            </>
                          )}
                        </small>
                      </div>
                      <div className="line-actions">
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({ type: "editRecurring", item: r })
                          }
                        >
                          {w("Edit", "تعديل")}
                        </button>
                        <button
                          type="button"
                          className="text-action"
                          disabled={togglingKey === key}
                          onClick={() =>
                            void togglePause(key, (ledger) =>
                              updateRecurringExpense(
                                r.id,
                                { isActive: !r.isActive },
                                ledger,
                              ),
                            )
                          }
                        >
                          {r.isActive
                            ? w("Pause", "إيقاف")
                            : w("Resume", "تشغيل")}
                        </button>
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({
                              type: "remove",
                              kind: "recurring",
                              id: r.id,
                              name: r.name,
                            })
                          }
                        >
                          {w("Remove", "إزالة")}
                        </button>
                      </div>
                    </li>
                  );
                })}
                {gameyas.map((g) => {
                  const key = "gameya-" + g.id;
                  return (
                    <li className="account-line" key={key}>
                      <div>
                        <strong>
                          <bdi>{g.name}</bdi>
                        </strong>
                        <small>
                          {w("Gam'eya", "جمعية")} · {nf.format(g.paidMonths)} /{" "}
                          {nf.format(g.totalMonths)} {w("months", "شهر")}
                          {!g.isActive && (
                            <>
                              {" "}
                              ·{" "}
                              <span className="badge badge-muted">
                                {w("Paused", "متوقفة")}
                              </span>
                            </>
                          )}
                        </small>
                      </div>
                      <div className="line-actions">
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({ type: "editGameya", item: g })
                          }
                        >
                          {w("Edit", "تعديل")}
                        </button>
                        <button
                          type="button"
                          className="text-action"
                          disabled={togglingKey === key}
                          onClick={() =>
                            void togglePause(key, (ledger) =>
                              updateGameya(
                                g.id,
                                { isActive: !g.isActive },
                                ledger,
                              ),
                            )
                          }
                        >
                          {g.isActive
                            ? w("Pause", "إيقاف")
                            : w("Resume", "تشغيل")}
                        </button>
                        <button
                          type="button"
                          className="text-action"
                          onClick={() =>
                            setPanel({
                              type: "remove",
                              kind: "gameya",
                              id: g.id,
                              name: g.name,
                            })
                          }
                        >
                          {w("Remove", "إزالة")}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
            {gameyas.length > 0 && (
              <div className="section">
                <h3>{w("Gam'eya payouts", "قبض الجمعيات")}</h3>
                <ul className="account-list">
                  {gameyas.map((g) => (
                    <li key={g.id} className="account-line">
                      <div>
                        <strong>
                          <bdi>{g.name}</bdi>
                        </strong>
                        <small>
                          {w("Turn", "الدور")} {nf.format(g.payoutMonth)} ·{" "}
                          {accountMoney(g.payoutAmount)}
                        </small>
                      </div>
                      {g.isReceived ? (
                        <span className="badge badge-good">
                          {w("Received", "اتقبضت")}
                        </span>
                      ) : (
                        <button
                          className="btn btn-subtle"
                          onClick={() =>
                            setPanel({
                              type: "receive",
                              id: g.id,
                              name: g.name,
                              amount: g.payoutAmount,
                            })
                          }
                        >
                          {w("Mark received", "سجّل القبض")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <section id="goals" className="section">
            <SectionHeading
              title={w("Savings goals", "أهداف التحويش")}
              action={
                <button
                  className="text-action"
                  onClick={() => setPanel({ type: "goal" })}
                >
                  {w("Add goal", "إضافة هدف")}
                </button>
              }
            />
            {goals.length === 0 && (
              <p className="muted">
                {w(
                  "Add a goal to start setting money aside.",
                  "ضيف هدف عشان تبدأ تحوّش له.",
                )}
              </p>
            )}
            {goals.map((g) => {
              const pct =
                g.targetAmount > 0
                  ? Math.min(
                      100,
                      Math.round((g.currentAmount / g.targetAmount) * 100),
                    )
                  : 0;
              const targetDay = g.targetDate ? cairoDate(g.targetDate) : null;
              const remainingGoalCents = Math.max(
                0,
                cents(g.targetAmount) - cents(g.currentAmount),
              );
              const monthsLeft =
                targetDay && targetDay > today
                  ? Math.max(1, Math.ceil(dayDifference(today, targetDay) / 30))
                  : null;
              const perMonth =
                monthsLeft && remainingGoalCents > 0
                  ? Math.ceil(remainingGoalCents / monthsLeft) / 100
                  : null;
              return (
                <article className="saving-goal" key={g.id}>
                  <div className="account-line">
                    <div>
                      <h3>
                        <bdi>{g.title}</bdi>
                      </h3>
                      {targetDay && <small>{dateLabel(targetDay)}</small>}
                    </div>
                    <button
                      className="text-action"
                      onClick={() => setPanel({ type: "goal", goal: g })}
                    >
                      {w("Edit", "تعديل")}
                    </button>
                  </div>
                  <div className="saving-goal-meta">
                    <p>
                      {accountMoney(g.currentAmount)}{" "}
                      <span className="muted">
                        {w("of", "من")} {accountMoney(g.targetAmount)}
                      </span>
                    </p>
                    <span className="badge badge-accent">
                      {nf.format(pct)}%
                    </span>
                  </div>
                  {perMonth !== null && (
                    <p className="muted">
                      {w("Save", "حوّش")} {accountMoney(perMonth)}{" "}
                      {w("/ month to reach your goal", "/ شهر عشان توصل للهدف")}
                    </p>
                  )}
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label={g.title}
                    aria-valuenow={g.currentAmount}
                    aria-valuemin={0}
                    aria-valuemax={g.targetAmount}
                  >
                    <div
                      className={
                        "progress-fill" + (pct >= 100 ? " good" : "")
                      }
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="line-actions">
                    <button
                      className="btn btn-subtle"
                      onClick={() => setPanel({ type: "deposit", goal: g })}
                    >
                      {w("Add money", "إضافة مبلغ")}
                    </button>
                    {g.currentAmount > 0 && (
                      <button
                        className="btn btn-subtle"
                        onClick={() => setPanel({ type: "withdraw", goal: g })}
                      >
                        {w("Withdraw", "سحب")}
                      </button>
                    )}
                    <button
                      className="text-action"
                      onClick={() =>
                        setPanel({
                          type: "remove",
                          kind: "goal",
                          id: g.id,
                          name: g.title,
                        })
                      }
                    >
                      {w("Archive", "أرشفة")}
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
          <DebtSection
            debts={debts}
            wallets={wallets}
            categories={categories}
            currency={currency}
            dateLabel={dateLabel}
          />
          {wallets.length > 0 && (
            <section id="wallets" className="section">
              <SectionHeading
                title={w("Wallets", "المحافظ والحسابات")}
                action={
                  <div className="row">
                    {wallets.length >= 2 && (
                      <button
                        type="button"
                        className="btn btn-subtle"
                        onClick={() => setPanel({ type: "walletTransfer" })}
                      >
                        <Icon name="repeat" size={16} />
                        {w("Transfer between wallets", "تحويل بين المحافظ")}
                      </button>
                    )}
                    <Link className="text-action" href="/settings#wallets">
                      {w("Manage wallets", "إدارة المحافظ")}
                    </Link>
                  </div>
                }
              />
              <div className="wallet-grid">
                {wallets.map((wl) => (
                  <article className="wallet-card" key={wl.id}>
                    <div className="row space-between">
                      <strong dir="auto">{wl.name}</strong>
                      <span className="badge badge-muted">
                        {walletTypeLabel(wl.type)}
                      </span>
                    </div>
                    <p className={wl.balance < 0 ? "over" : undefined}>
                      <strong>{accountMoney(wl.balance)}</strong>
                      {wl.isDefault && (
                        <>
                          {" "}
                          <span className="badge badge-accent">
                            {w("Default", "أساسية")}
                          </span>
                        </>
                      )}
                    </p>
                    {wl.type === "credit_card" &&
                      (wl.statementBalance !== null || wl.dueDay !== null) && (
                        <small className="muted">
                          {wl.statementBalance !== null && (
                            <>
                              {w("Statement:", "كشف الحساب:")}{" "}
                              {accountMoney(wl.statementBalance)}
                            </>
                          )}
                          {wl.statementBalance !== null &&
                            wl.dueDay !== null &&
                            " · "}
                          {wl.dueDay !== null && (
                            <>
                              {w("Due day", "يوم السداد")} {nf.format(wl.dueDay)}
                            </>
                          )}
                        </small>
                      )}
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
        <aside id="budget" className="section plan-budget">
          <SectionHeading
            title={w("Period budget", "ميزانية الفترة")}
            action={
              active ? (
                <button
                  className="text-action"
                  onClick={() => setPanel({ type: "budget", cycle: active })}
                >
                  {w("Edit", "تعديل")}
                </button>
              ) : undefined
            }
          />
          {active ? (
            <>
              <dl className="statement-lines">
                <div>
                  <dt>{w("Income", "الدخل")}</dt>
                  <dd>{accountMoney(totals.income)}</dd>
                </div>
                <div>
                  <dt>{w("Spending budget", "ميزانية الصرف")}</dt>
                  <dd>{accountMoney(totals.budget)}</dd>
                </div>
                <div>
                  <dt>{w("Spent", "اللي اتصرف")}</dt>
                  <dd>{accountMoney(totals.spent)}</dd>
                </div>
                <div>
                  <dt>{w("Unpaid commitments", "التزامات لسه مستحقة")}</dt>
                  <dd>{accountMoney(totals.reserved)}</dd>
                </div>
                <div>
                  <dt>{w("Moved to savings", "اتحوّل للتحويش")}</dt>
                  <dd>{accountMoney(totals.savingsTransfers)}</dd>
                </div>
                <div
                  className={
                    "statement-total" + (totals.available < 0 ? " over" : "")
                  }
                >
                  <dt>{w("Left to spend", "فاضل للصرف")}</dt>
                  <dd>{accountMoney(totals.available)}</dd>
                </div>
              </dl>
              <p className="section-note">
                {w("Sadqa", "الصدقة")} · {accountMoney(totals.sadqaSpent)}{" "}
                {w("of", "من")} {accountMoney(totals.sadqaGoal)}
              </p>
            </>
          ) : (
            <p className="muted">
              {w(
                "Set a spending limit whenever you’re ready. You can already record expenses.",
                "حدّد ميزانيتك وقت ما تحب. تقدر تسجّل مصاريفك من دلوقتي.",
              )}
            </p>
          )}
          <button className="btn" onClick={() => setPanel({ type: "budget" })}>
            {active
              ? w("Add a period", "إضافة فترة")
              : w("Set up budget", "حدّد الميزانية")}
          </button>
          {overview.cycles.length > 0 && (
            <details className="plan-details">
              <summary>{w("Budget periods", "فترات الميزانية")}</summary>
              <ul className="account-list">
                {overview.cycles.map((c) => (
                  <li className="account-line" key={c.id}>
                    <Link href={"/history?cycleId=" + encodeURIComponent(c.id)}>
                      {cycleLabel(c)}
                    </Link>
                    <div className="line-actions">
                      <button
                        className="text-action"
                        onClick={() => setPanel({ type: "budget", cycle: c })}
                      >
                        {w("Edit", "تعديل")}
                      </button>
                      <button
                        className="text-action"
                        onClick={() =>
                          setPanel({ type: "deleteCycle", cycle: c })
                        }
                      >
                        {w("Delete", "حذف")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>
      {panel && (
        <Dialog title={titleFor(panel)} onClose={close}>
          {panel.type === "budget" && (
            <BudgetForm cycle={panel.cycle} done={close} />
          )}
          {panel.type === "deleteCycle" && (
            <LedgerForm
              label={w("Delete period", "احذف الفترة")}
              onSaved={close}
              save={() =>
                mutate((ledger) => deleteBudgetCycle(panel.cycle.id, ledger))
              }
            >
              <p>
                <strong>{cycleLabel(panel.cycle)}</strong>
              </p>
              <p className="muted">
                {w(
                  "Transactions in this period stay in your ledger.",
                  "المعاملات المسجلة في الفترة دي بتفضل موجودة في الدفتر.",
                )}
              </p>
            </LedgerForm>
          )}
          {panel.type === "schedule" && <ScheduleForm done={close} />}
          {panel.type === "editInstallment" && (
            <EditInstallmentForm item={panel.item} done={close} />
          )}
          {panel.type === "editRecurring" && (
            <EditRecurringForm item={panel.item} done={close} />
          )}
          {panel.type === "editGameya" && (
            <EditGameyaForm item={panel.item} done={close} />
          )}
          {panel.type === "payOff" && (
            <LedgerForm
              label={w("Confirm early payoff", "أكّد السداد الكامل")}
              onSaved={close}
              save={(data, key) => {
                const amount = Number(data.get("amount"));
                const paidOn = fieldText(data, "paidOn") || undefined;
                return mutate((ledger) =>
                  payOffInstallment(panel.item.id, key, ledger, {
                    amount,
                    paidOn,
                  }),
                );
              }}
            >
              <p>
                <bdi>{panel.item.name}</bdi>
              </p>
              <AmountField
                name="amount"
                label={w("Payoff amount", "مبلغ السداد")}
                value={panel.remaining > 0 ? panel.remaining : 0.01}
              />
              <label className="field">
                {w("Payment date", "تاريخ الدفع")}
                <input
                  type="date"
                  name="paidOn"
                  defaultValue={today}
                  required
                />
              </label>
            </LedgerForm>
          )}
          {panel.type === "goal" && <GoalForm goal={panel.goal} done={close} />}
          {panel.type === "deposit" && (
            <DepositForm goal={panel.goal} done={close} />
          )}
          {panel.type === "withdraw" && (
            <WithdrawGoalForm goal={panel.goal} done={close} />
          )}
          {panel.type === "pay" && (
            <LedgerForm
              label={w("Confirm payment", "أكّد الدفعة")}
              onSaved={close}
              save={(data, key) => {
                const amount = Number(data.get("amount"));
                const paidOn = fieldText(data, "paidOn") || undefined;
                return mutate((ledger) =>
                  payOccurrence(
                    panel.item.kind,
                    panel.item.commitmentId,
                    panel.item.dueDate,
                    key,
                    ledger,
                    { amount, paidOn },
                  ),
                );
              }}
            >
              <p>
                <bdi>{panel.item.name}</bdi> · {dateLabel(panel.item.dueDate)}
              </p>
              <AmountField
                name="amount"
                label={w("Payment amount", "قيمة الدفعة")}
                value={panel.item.amount}
              />
              <label className="field">
                {w("Payment date", "تاريخ الدفع")}
                <input
                  type="date"
                  name="paidOn"
                  defaultValue={today}
                  required
                />
              </label>
            </LedgerForm>
          )}
          {panel.type === "receive" && (
            <LedgerForm
              label={w("Confirm receipt", "أكّد القبض")}
              onSaved={close}
              save={(_, key) =>
                mutate((ledger) => receiveGameya(panel.id, key, ledger))
              }
            >
              <p>
                <bdi>{panel.name}</bdi> · {accountMoney(panel.amount)}
              </p>
              <p className="muted">
                {w(
                  "This records cash received separately from your everyday budget.",
                  "المبلغ هيتسجل كفلوس استلمتها بشكل منفصل عن ميزانية الصرف.",
                )}
              </p>
            </LedgerForm>
          )}
          {panel.type === "walletTransfer" && wallets.length >= 2 && (
            <LedgerForm
              label={w("Record transfer", "تأكيد التحويل")}
              onSaved={close}
              save={(data, key) => {
                const fromWalletId = fieldText(data, "fromWalletId");
                const toWalletId = fieldText(data, "toWalletId");
                const amount = Number(fieldText(data, "amount"));
                const date = fieldText(data, "date") || today;
                const description = fieldText(data, "description") || undefined;
                return mutate((ledger) =>
                  recordWalletTransfer(
                    { fromWalletId, toWalletId, amount, date, description },
                    key,
                    ledger,
                  ),
                );
              }}
            >
              <label className="field">
                {w("From wallet", "من محفظة")}
                <select name="fromWalletId" defaultValue={wallets[0].id} required>
                  {wallets.map((wl) => (
                    <option key={wl.id} value={wl.id}>
                      {wl.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                {w("To wallet", "إلى محفظة")}
                <select name="toWalletId" defaultValue={wallets[1].id} required>
                  {wallets.map((wl) => (
                    <option key={wl.id} value={wl.id}>
                      {wl.name}
                    </option>
                  ))}
                </select>
              </label>
              <AmountField
                name="amount"
                label={w("Transfer amount", "مبلغ التحويل")}
              />
              <label className="field">
                {w("Date", "التاريخ")}
                <input type="date" name="date" defaultValue={today} required />
              </label>
              <label className="field">
                {w("Note (optional)", "وصف (اختياري)")}
                <input name="description" maxLength={500} />
              </label>
            </LedgerForm>
          )}
          {panel.type === "remove" && (
            <LedgerForm
              label={w("Confirm", "تأكيد")}
              onSaved={close}
              save={() =>
                mutate((ledger) =>
                  ({
                    gameya: deleteGameya,
                    installment: deleteInstallment,
                    recurring: deleteRecurringExpense,
                    goal: deleteGoal,
                  })[panel.kind](panel.id, ledger),
                )
              }
            >
              <p>
                <bdi>{panel.name}</bdi>
              </p>
              <p className="muted">
                {w(
                  "Past payments stay in your ledger.",
                  "الدفعات القديمة بتفضل موجودة في الدفتر.",
                )}
              </p>
            </LedgerForm>
          )}
        </Dialog>
      )}
    </main>
  );
}
