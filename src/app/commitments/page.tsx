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
  GoalForm,
  ScheduleForm,
} from "@/components/plan/PlanForms";
import { PaymentSchedule } from "@/components/plan/PaymentSchedule";
import { LedgerForm, useWords } from "@/components/LedgerForm";
import {
  deleteGameya,
  deleteGoal,
  deleteInstallment,
  deleteRecurringExpense,
  payOccurrence,
  receiveGameya,
} from "@/lib/actions";
import { cairoDate } from "@/lib/finance";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import type { BudgetCycle, SavingsGoal, Occurrence } from "@/lib/types";
import { MilestoneConfetti } from "@/components/MilestoneConfetti";
import "../account-plan.css";

type Panel =
  | { type: "budget"; cycle?: BudgetCycle | null }
  | { type: "schedule" }
  | { type: "goal"; goal?: SavingsGoal }
  | { type: "deposit"; goal: SavingsGoal }
  | { type: "pay"; item: Occurrence }
  | { type: "receive"; id: string; name: string; amount: number }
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
    goals,
    installments,
    recurringExpenses,
    gameyas,
  } = overview;
  const cycleLabel = (c: BudgetCycle) => formatCycleLabel(c, ar);
  const accountMoney = (amount: number) => (
    <Money amount={amount} currency={currency} />
  );
  const titleFor = (p: Panel) => {
    switch (p.type) {
      case "budget":
        return p.cycle
          ? w("Edit budget", "تعديل الميزانية")
          : w("Set up a budget", "حدّد الميزانية");
      case "schedule":
        return w("Add a commitment", "إضافة التزام");
      case "goal":
        return p.goal
          ? w("Edit savings goal", "تعديل هدف التحويش")
          : w("New savings goal", "هدف تحويش جديد");
      case "deposit":
        return w("Add to savings", "زوّد تحويشك");
      case "pay":
        return w("Confirm payment", "تأكيد الدفعة");
      case "receive":
        return w("Receive gam'eya payout", "تسجيل قبض الجمعية");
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
      <nav
        aria-label={w("Plan sections", "أقسام الخطة")}
        className="local-links"
      >
        <a href="#payments">{w("Payments", "الدفعات")}</a>
        <a href="#budget">{w("Budget", "الميزانية")}</a>
        <a href="#goals">{w("Savings goals", "أهداف التحويش")}</a>
      </nav>
      <div className="plan-columns">
        <div>
          <section id="payments" className="section">
            <SectionHeading title={w("Payment schedule", "مواعيد الدفعات")} />
            <PaymentSchedule
              dateLabel={dateLabel}
              onPay={(item) => setPanel({ type: "pay", item })}
            />
            <details className="plan-details">
              <summary>
                {w("Manage commitments", "إدارة الالتزامات")}{" "}
                <span>
                  {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                    installments.length +
                      recurringExpenses.length +
                      gameyas.length,
                  )}
                </span>
              </summary>
              <ul className="account-list">
                {[
                  ...installments.map((i) => ({
                    id: i.id,
                    name: i.name,
                    kind: "installment" as const,
                    label: w("Installment", "قسط"),
                  })),
                  ...recurringExpenses.map((i) => ({
                    id: i.id,
                    name: i.name,
                    kind: "recurring" as const,
                    label: w("Recurring bill", "فاتورة متكررة"),
                  })),
                  ...gameyas.map((i) => ({
                    id: i.id,
                    name: i.name,
                    kind: "gameya" as const,
                    label: w("Gam'eya", "جمعية"),
                  })),
                ].map((i) => (
                  <li className="account-line" key={i.kind + i.id}>
                    <div>
                      <strong>
                        <bdi>{i.name}</bdi>
                      </strong>
                      <small>{i.label}</small>
                    </div>
                    <button
                      className="text-action"
                      onClick={() => setPanel({ type: "remove", ...i })}
                    >
                      {w("Remove", "إزالة")}
                    </button>
                  </li>
                ))}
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
                          {w("Turn", "الدور")}{" "}
                          {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                            g.payoutMonth,
                          )}{" "}
                          · {accountMoney(g.payoutAmount)}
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
              return (
                <article className="saving-goal" key={g.id}>
                  <div className="account-line">
                    <div>
                      <h3>
                        <bdi>{g.title}</bdi>
                      </h3>
                      {g.targetDate && (
                        <small>{dateLabel(cairoDate(g.targetDate))}</small>
                      )}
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
                      {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(pct)}%
                    </span>
                  </div>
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
                    <button
                      className="text-action"
                      onClick={() => setPanel({ type: "budget", cycle: c })}
                    >
                      {w("Edit", "تعديل")}
                    </button>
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
          {panel.type === "schedule" && <ScheduleForm done={close} />}
          {panel.type === "goal" && <GoalForm goal={panel.goal} done={close} />}
          {panel.type === "deposit" && (
            <DepositForm goal={panel.goal} done={close} />
          )}
          {panel.type === "pay" && (
            <LedgerForm
              label={w("Confirm payment", "أكّد الدفعة")}
              onSaved={close}
              save={(_, key) =>
                mutate((ledger) =>
                  payOccurrence(
                    panel.item.kind,
                    panel.item.commitmentId,
                    panel.item.dueDate,
                    key,
                    ledger,
                  ),
                )
              }
            >
              <p>
                <bdi>{panel.item.name}</bdi> · {dateLabel(panel.item.dueDate)}
              </p>
              <strong>{accountMoney(panel.item.amount)}</strong>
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
