"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import {
  createGameya,
  createGoal,
  createInstallment,
  createRecurringExpense,
  depositGoal,
  getFinanceOverview,
  saveBudgetCycle,
  sweepGoal,
  updateGameya,
  updateGoal,
  updateInstallment,
  updateRecurringExpense,
  withdrawGoal,
} from "@/lib/actions";
import type {
  BudgetCycle,
  Gameya,
  Installment,
  RecurringExpense,
  SavingsGoal,
} from "@/lib/types";
import { cairoDate, monthDay, periodBounds } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { categoryLabel, Money } from "@/components/ui/Daftar";
import { cycleLabel } from "@/components/ui/LedgerViews";
import {
  AmountField,
  InputError,
  LedgerForm,
  fieldText,
  useWords,
} from "@/components/LedgerForm";

function today() {
  return cairoDate();
}

const BILLING_CYCLES: RecurringExpense["billingCycle"][] = [
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "semiannual",
  "yearly",
];

function billingCycleLabel(
  cycle: RecurringExpense["billingCycle"],
  w: (en: string, ar: string) => string,
) {
  switch (cycle) {
    case "weekly":
      return w("Week", "أسبوع");
    case "biweekly":
      return w("Every 2 weeks", "كل أسبوعين");
    case "monthly":
      return w("Month", "شهر");
    case "quarterly":
      return w("Quarter (3 months)", "كل ٣ شهور");
    case "semiannual":
      return w("6 months", "كل ٦ شهور");
    case "yearly":
      return w("Year", "سنة");
  }
}

export function BudgetForm({
  cycle,
  done,
}: {
  cycle?: BudgetCycle | null;
  done: () => void;
}) {
  const w = useWords();
  const { overview, mutate } = useStore();
  const [mode, setMode] = useState<"monthly" | "custom">(
    cycle?.mode ?? "monthly",
  );
  const usedMonths = new Set(
    overview?.cycles.filter((c) => c.mode === "monthly").map((c) => c.month),
  );
  let suggestedMonth = today().slice(0, 7);
  while (usedMonths.has(suggestedMonth))
    suggestedMonth = monthDay(suggestedMonth, 1, 1).slice(0, 7);
  return (
    <LedgerForm
      label={w("Save budget", "احفظ الميزانية")}
      onSaved={done}
      save={(data, key) => {
        const start = fieldText(data, "start");
        const end = fieldText(data, "end");
        if (
          mode === "monthly" &&
          !cycle &&
          usedMonths.has(fieldText(data, "month"))
        )
          throw new InputError(
            w(
              "This month already has a budget. Open it from Budget periods to edit it.",
              "الشهر ده ليه ميزانية بالفعل. افتحها من فترات الميزانية عشان تعدّلها.",
            ),
          );
        if (mode === "custom" && end && end < start)
          throw new InputError(
            w(
              "The end date must follow the start date.",
              "تاريخ النهاية لازم يكون بعد البداية.",
            ),
          );
        return mutate((ledger) =>
          saveBudgetCycle(
            {
              mode,
              month: mode === "monthly" ? fieldText(data, "month") : undefined,
              startDate: mode === "custom" ? start : undefined,
              endDate: mode === "custom" && end ? end : undefined,
              income: Number(data.get("income")),
              budget: Number(data.get("budget")),
              sadqaGoal: Number(data.get("sadqa") || 0),
            },
            cycle?.id,
            key,
            ledger,
          ),
        );
      }}
    >
      <label className="field">
        {w("Budget period", "فترة الميزانية")}
        <select
          value={mode}
          disabled={Boolean(cycle)}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="monthly">{w("Calendar month", "شهر ميلادي")}</option>
          <option value="custom">{w("Payday cycle", "من يوم القبض")}</option>
        </select>
      </label>
      {mode === "monthly" ? (
        <label className="field">
          {w("Month", "الشهر")}
          <input
            type="month"
            name="month"
            required
            readOnly={Boolean(cycle)}
            defaultValue={cycle?.month ?? suggestedMonth}
          />
        </label>
      ) : (
        <div className="form-grid">
          <label className="field">
            {w("Payday / first day", "يوم القبض / البداية")}
            <input
              type="date"
              name="start"
              required
              readOnly={Boolean(cycle)}
              defaultValue={cycle?.startDate?.slice(0, 10) || today()}
            />
          </label>
          <label className="field">
            {w("Last day (optional)", "آخر يوم (اختياري)")}
            <input
              type="date"
              name="end"
              defaultValue={cycle?.endDate?.slice(0, 10) ?? ""}
            />
          </label>
        </div>
      )}
      <AmountField
        name="income"
        label={w("Income received", "الدخل المستلم")}
        value={cycle?.income}
        allowZero
      />
      <AmountField
        name="budget"
        label={
          mode === "monthly"
            ? w("Monthly spending budget", "ميزانية المصاريف الشهرية")
            : w("Cycle spending budget", "ميزانية مصاريف الفترة")
        }
        value={cycle?.budget}
        allowZero
      />
      <p className="muted">
        {mode === "monthly"
          ? w(
              "Total budget for the whole month (your daily pace is calculated from this).",
              "إجمالي ميزانية المصاريف للشهر كله (بنحسبلك منها حد الصرف اليومي).",
            )
          : w(
              "Total budget for this whole payday cycle (your daily pace is calculated from this).",
              "إجمالي ميزانية المصاريف للفترة كلها (بنحسبلك منها حد الصرف اليومي).",
            )}
      </p>
      <AmountField
        name="sadqa"
        label={w("Separate Sadqa target", "هدف الصدقة المنفصل")}
        value={cycle?.sadqaGoal ?? 0}
        required={false}
        allowZero
      />
    </LedgerForm>
  );
}

export function GoalForm({
  goal,
  done,
}: {
  goal?: SavingsGoal;
  done: () => void;
}) {
  const w = useWords();
  const { mutate } = useStore();
  return (
    <LedgerForm
      label={w("Save goal", "احفظ الهدف")}
      onSaved={done}
      save={(data, key) => {
        const title = fieldText(data, "title");
        const targetAmount = Number(data.get("target"));
        const savedRaw = fieldText(data, "saved");
        const currentAmount = savedRaw === "" ? 0 : Number(savedRaw);
        const targetDate = fieldText(data, "date") || null;
        if (goal)
          return mutate((ledger) =>
            updateGoal(
              goal.id,
              { title, targetAmount, currentAmount, targetDate },
              ledger,
            ),
          );
        return mutate((ledger) =>
          createGoal(
            {
              title,
              targetAmount,
              currentAmount,
              targetDate: targetDate ?? undefined,
            },
            key,
            ledger,
          ),
        );
      }}
    >
      <label className="field">
        {w("Goal name", "اسم الهدف")}
        <input
          name="title"
          maxLength={100}
          required
          defaultValue={goal?.title}
        />
      </label>
      <AmountField
        name="target"
        label={w("Amount to save", "المبلغ المستهدف")}
        value={goal?.targetAmount}
      />
      <AmountField
        name="saved"
        label={w("Current saved amount", "المبلغ المحوّش حالياً")}
        value={goal?.currentAmount ?? 0}
        required={false}
        allowZero
      />
      <p className="muted">
        {w(
          "Adjust this directly if you spent from savings or already had money set aside.",
          "تقدر تعدّل المبلغ ده مباشرة لو صرفت من التحويش أو معاك مبلغ محوّشه قبل كده.",
        )}
      </p>
      <label className="field">
        {w("Target date (optional)", "تاريخ الهدف (اختياري)")}
        <input
          name="date"
          type="date"
          defaultValue={goal?.targetDate?.slice(0, 10) ?? ""}
        />
      </label>
    </LedgerForm>
  );
}

export function DepositForm({
  goal,
  done,
}: {
  goal: SavingsGoal;
  done: () => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, userId, mutate } = useStore();
  const cycle = overview?.activeCycle;
  const available = overview?.totals.available ?? 0;
  const canUseCycle = Boolean(cycle && available > 0);
  const currentDay = today();
  const endedCycle =
    overview?.cycles
      .filter((c) => {
        if (c.id === cycle?.id) return false;
        const b = periodBounds(c);
        return Boolean(b.end && b.end < currentDay);
      })
      .sort((a, b) =>
        periodBounds(b).end!.localeCompare(periodBounds(a).end!),
      )[0] ?? null;

  const [endedAvailable, setEndedAvailable] = useState<{
    cycleId: string;
    available: number;
  } | null>(null);

  useEffect(() => {
    if (!endedCycle || !userId) return;
    let live = true;
    getFinanceOverview(endedCycle.id)
      .then((res) => {
        if (!live || res.ownerId !== userId) return;
        setEndedAvailable({
          cycleId: endedCycle.id,
          available: res.totals.available,
        });
      })
      .catch(() => {
        /* Ignore if ended cycle lookup fails. */
      });
    return () => {
      live = false;
    };
  }, [endedCycle, userId]);

  const endedSurplus =
    endedCycle && endedAvailable?.cycleId === endedCycle.id
      ? endedAvailable.available
      : 0;
  const [source, setSource] = useState(canUseCycle ? "cycle" : "outside");
  const [all, setAll] = useState(false);

  const selectedCycle =
    source === "cycle" ? cycle : source === "ended" ? endedCycle : null;
  const selectedAvailable =
    source === "cycle" ? available : source === "ended" ? endedSurplus : 0;

  return (
    <LedgerForm
      label={w("Record transfer", "سجّل التحويل")}
      onSaved={done}
      save={(data, key) => {
        if (
          (source === "cycle" || source === "ended") &&
          (!selectedCycle || selectedAvailable <= 0)
        )
          throw new InputError(
            w(
              "No available allowance left in this cycle. Choose money saved elsewhere.",
              "مفيش متاح في الفترة دي. اختار فلوس متحوشة برّه الميزانية.",
            ),
          );
        if ((source === "cycle" || source === "ended") && all && selectedCycle)
          return mutate((ledger) =>
            sweepGoal(selectedCycle.id, goal.id, key, ledger),
          );
        const amount = Number(data.get("amount"));
        if (
          (source === "cycle" || source === "ended") &&
          amount > selectedAvailable
        )
          throw new InputError(
            w(
              "This amount exceeds what is available in the cycle.",
              "المبلغ أكبر من المتاح في الفترة دي.",
            ),
          );
        return mutate((ledger) =>
          depositGoal(
            goal.id,
            amount,
            key,
            selectedCycle ? selectedCycle.id : null,
            ledger,
          ),
        );
      }}
    >
      <p className="muted">
        <bdi>{goal.title}</bdi>
      </p>
      <label className="field">
        {w("Where is the money coming from?", "الفلوس جاية منين؟")}
        <select
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setAll(false);
          }}
        >
          {cycle && (
            <option value="cycle" disabled={available <= 0}>
              {w(
                "This cycle’s available allowance",
                "المتاح من ميزانية الفترة",
              )}
            </option>
          )}
          {endedCycle && endedSurplus > 0 && (
            <option value="ended">
              {w("Previous period surplus", "فائض الفترة اللي خلصت")} (
              {cycleLabel(endedCycle, ar)})
            </option>
          )}
          <option value="outside">
            {w("Money saved elsewhere", "فلوس متحوشة برّه الميزانية")}
          </option>
        </select>
      </label>
      {cycle && available <= 0 && source === "cycle" && (
        <p className="notice" role="status">
          {w(
            "No available allowance remains in this cycle.",
            "مفيش رصيد متاح باقي في الفترة دي.",
          )}
        </p>
      )}
      {(source === "cycle" || source === "ended") && selectedAvailable > 0 && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
          />
          {w("Transfer the full available amount", "حوّل كل المبلغ المتاح")}
        </label>
      )}
      {all && selectedAvailable > 0 ? (
        <p className="notice">
          {w("Available", "المتاح")}{" "}
          <Money amount={selectedAvailable} currency={overview?.currency} />
        </p>
      ) : (
        <AmountField
          name="amount"
          label={w("Transfer amount", "مبلغ التحويل")}
          max={
            source === "cycle" || source === "ended"
              ? Math.max(0.01, selectedAvailable)
              : undefined
          }
        />
      )}
    </LedgerForm>
  );
}

export function WithdrawGoalForm({
  goal,
  done,
}: {
  goal: SavingsGoal;
  done: () => void;
}) {
  const w = useWords();
  const { overview, mutate } = useStore();
  const [returnToCycle, setReturnToCycle] = useState(
    Boolean(overview?.activeCycle),
  );
  return (
    <LedgerForm
      label={w("Withdraw from goal", "اسحب من الهدف")}
      onSaved={done}
      save={(data, key) => {
        const amount = Number(data.get("amount"));
        if (!Number.isFinite(amount) || amount <= 0)
          throw new InputError(
            w("Enter a positive amount.", "اكتب مبلغ أكبر من صفر."),
          );
        if (amount > goal.currentAmount)
          throw new InputError(
            w(
              "Withdrawal exceeds saved balance.",
              "مبلغ السحب أكبر من المحوّش في الهدف.",
            ),
          );
        return mutate((ledger) =>
          withdrawGoal(
            goal.id,
            amount,
            key,
            returnToCycle ? (overview?.activeCycle?.id ?? null) : null,
            ledger,
          ),
        );
      }}
    >
      <p className="muted">
        <bdi>{goal.title}</bdi> · {w("Saved", "المحوّش")}{" "}
        <Money amount={goal.currentAmount} currency={overview?.currency} />
      </p>
      <AmountField
        name="amount"
        label={w("Withdrawal amount", "مبلغ السحب")}
        max={Math.max(0.01, goal.currentAmount)}
      />
      {overview?.activeCycle && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={returnToCycle}
            onChange={(e) => setReturnToCycle(e.target.checked)}
          />
          {w(
            "Count as cash received in the active cycle",
            "سجّلها كمبلغ مستلم في الفترة الحالية",
          )}
        </label>
      )}
    </LedgerForm>
  );
}

export type ScheduleKind = "installment" | "recurring" | "gameya";

export function ScheduleForm({ done }: { done: () => void }) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const [kind, setKind] = useState<ScheduleKind>("recurring");
  const [frequency, setFrequency] =
    useState<RecurringExpense["billingCycle"]>("monthly");
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  const defaultCat = (fallback: string) =>
    activeCategories.some((c) => c.name === fallback)
      ? fallback
      : (activeCategories[0]?.name ?? fallback);

  return (
    <LedgerForm
      label={w("Save schedule", "احفظ المواعيد")}
      onSaved={done}
      save={(data, key) => {
        const name = fieldText(data, "name");
        const startDate = fieldText(data, "start");
        const dueDay = Number(startDate.slice(8));
        const totalMonths = Number(data.get("months"));
        const chosenCategory = fieldText(data, "category");
        const openingPaidRaw = fieldText(data, "openingPaidMonths");
        const openingPaidMonths = openingPaidRaw ? Number(openingPaidRaw) : 0;

        if (kind === "recurring")
          return mutate((ledger) =>
            createRecurringExpense(
              {
                name,
                amount: Number(data.get("amount")),
                billingCycle: frequency,
                startDate,
                dueDay,
                category: chosenCategory || defaultCat("Bills"),
              },
              key,
              ledger,
            ),
          );
        if (kind === "installment") {
          const totalAmount = Number(data.get("total"));
          const monthlyText = fieldText(data, "monthly");
          const monthlyAmount = monthlyText
            ? Number(monthlyText)
            : Math.floor(Math.round(totalAmount * 100) / totalMonths) / 100;
          if (
            monthlyAmount <= 0 ||
            Math.round(monthlyAmount * 100) > Math.round(totalAmount * 100) ||
            Math.round(monthlyAmount * 100) * (totalMonths - 1) >=
              Math.round(totalAmount * 100)
          )
            throw new InputError(
              w(
                "Choose a payment that leaves an amount for the final installment.",
                "اختار قسط يسيب جزء للقسط الأخير.",
              ),
            );
          if (openingPaidMonths < 0 || openingPaidMonths >= totalMonths)
            throw new InputError(
              w(
                "Already paid months must be less than total months.",
                "الشهور المدفوعة قبل كده لازم تكون أقل من إجمالي الشهور.",
              ),
            );
          return mutate((ledger) =>
            createInstallment(
              {
                name,
                totalAmount,
                monthlyAmount,
                totalMonths,
                openingPaidMonths,
                startDate,
                dueDay,
                provider: fieldText(data, "provider") || undefined,
                category: chosenCategory || defaultCat("Instalments"),
              },
              key,
              ledger,
            ),
          );
        }
        const payoutMonth = Number(data.get("turn"));
        if (payoutMonth > totalMonths)
          throw new InputError(
            w(
              "Your payout turn must be within the term.",
              "دور القبض لازم يكون جوه مدة الجمعية.",
            ),
          );
        if (openingPaidMonths < 0 || openingPaidMonths >= totalMonths)
          throw new InputError(
            w(
              "Already paid months must be less than total months.",
              "الشهور المدفوعة قبل كده لازم تكون أقل من إجمالي الشهور.",
            ),
          );
        return mutate((ledger) =>
          createGameya(
            {
              name,
              monthlyShare: Number(data.get("amount")),
              totalMonths,
              openingPaidMonths,
              payoutMonth,
              payoutAmount: Number(data.get("payout")),
              startDate,
            },
            key,
            ledger,
          ),
        );
      }}
    >
      <label className="field">
        {w("Type", "النوع")}
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as ScheduleKind)}
        >
          <option value="recurring">
            {w("Recurring bill", "فاتورة متكررة")}
          </option>
          <option value="installment">{w("Installment", "قسط")}</option>
          <option value="gameya">{w("Gam'eya", "جمعية")}</option>
        </select>
      </label>
      <div key={kind} className="stack">
        <label className="field">
          {w("Name", "الاسم")}
          <input name="name" required maxLength={100} />
        </label>
        <label className="field">
          {w("First payment date", "تاريخ أول دفعة")}
          <input name="start" type="date" required defaultValue={today()} />
        </label>
        {kind === "recurring" && (
          <label className="field">
            {w("Repeat every", "التكرار")}
            <select
              value={frequency}
              onChange={(e) =>
                setFrequency(e.target.value as RecurringExpense["billingCycle"])
              }
            >
              {BILLING_CYCLES.map((cycle) => (
                <option key={cycle} value={cycle}>
                  {billingCycleLabel(cycle, w)}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind !== "gameya" && activeCategories.length > 0 && (
          <label className="field">
            {w("Category", "الفئة")}
            <select
              name="category"
              defaultValue={defaultCat(
                kind === "installment" ? "Instalments" : "Bills",
              )}
            >
              {activeCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {categoryLabel(c.name, ar)}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind !== "installment" && (
          <AmountField
            name="amount"
            label={
              kind === "gameya"
                ? w("Monthly share", "السهم الشهري")
                : w("Payment amount", "قيمة الدفعة")
            }
          />
        )}
        {kind === "installment" && (
          <AmountField
            name="total"
            label={w("Total to repay", "إجمالي المبلغ")}
          />
        )}
        {kind !== "recurring" && (
          <div className="form-grid">
            <label className="field">
              {w("Number of months", "عدد الشهور")}
              <input
                name="months"
                type="number"
                min="1"
                max="600"
                step="1"
                required
              />
            </label>
            <label className="field">
              {w("Already paid months", "شهور مدفوعة قبل كده")}
              <input
                name="openingPaidMonths"
                type="number"
                min="0"
                max="599"
                step="1"
                defaultValue="0"
              />
            </label>
          </div>
        )}
        {kind === "installment" && (
          <>
            <AmountField
              name="monthly"
              label={w(
                "Regular payment (optional, otherwise split equally)",
                "القسط المعتاد (اختياري، أو يتقسّم بالتساوي)",
              )}
              required={false}
            />
            <label className="field">
              {w("Provider (optional)", "الجهة (اختياري)")}
              <input name="provider" maxLength={100} />
            </label>
          </>
        )}
        {kind === "gameya" && (
          <div className="form-grid">
            <label className="field">
              {w("Payout turn", "دور القبض")}
              <input name="turn" type="number" min="1" max="600" required />
            </label>
            <AmountField
              name="payout"
              label={w("Payout amount", "مبلغ القبض")}
            />
          </div>
        )}
      </div>
    </LedgerForm>
  );
}

export function EditInstallmentForm({
  item,
  done,
}: {
  item: Installment;
  done: () => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  return (
    <LedgerForm
      label={w("Save changes", "احفظ التعديلات")}
      onSaved={done}
      save={(data) => {
        const name = fieldText(data, "name");
        const totalAmount = Number(data.get("totalAmount"));
        const monthlyAmount = Number(data.get("monthlyAmount"));
        const totalMonths = Number(data.get("totalMonths"));
        const openingPaidMonths = Number(data.get("openingPaidMonths") || 0);
        const dueDay = Number(data.get("dueDay"));
        const provider = fieldText(data, "provider") || null;
        const category = fieldText(data, "category") || item.category;
        const status = fieldText(data, "status") as Installment["status"];
        const notes = fieldText(data, "notes") || null;
        if (
          monthlyAmount <= 0 ||
          Math.round(monthlyAmount * 100) > Math.round(totalAmount * 100) ||
          Math.round(monthlyAmount * 100) * (totalMonths - 1) >=
            Math.round(totalAmount * 100)
        )
          throw new InputError(
            w(
              "Choose a payment that leaves an amount for the final installment.",
              "اختار قسط يسيب جزء للقسط الأخير.",
            ),
          );
        if (openingPaidMonths < 0 || openingPaidMonths >= totalMonths)
          throw new InputError(
            w(
              "Already paid months must be less than total months.",
              "الشهور المدفوعة قبل كده لازم تكون أقل من إجمالي الشهور.",
            ),
          );
        return mutate((ledger) =>
          updateInstallment(
            item.id,
            {
              name,
              totalAmount,
              monthlyAmount,
              totalMonths,
              openingPaidMonths,
              dueDay,
              provider,
              category,
              status,
              notes,
            },
            ledger,
          ),
        );
      }}
    >
      <label className="field">
        {w("Name", "الاسم")}
        <input name="name" required maxLength={100} defaultValue={item.name} />
      </label>
      <div className="form-grid">
        <AmountField
          name="totalAmount"
          label={w("Total to repay", "إجمالي المبلغ")}
          value={item.totalAmount}
        />
        <AmountField
          name="monthlyAmount"
          label={w("Monthly payment", "القسط الشهري")}
          value={item.monthlyAmount}
        />
      </div>
      <div className="form-grid">
        <label className="field">
          {w("Number of months", "عدد الشهور")}
          <input
            name="totalMonths"
            type="number"
            min="1"
            max="600"
            required
            defaultValue={item.totalMonths}
          />
        </label>
        <label className="field">
          {w("Already paid months", "شهور مدفوعة قبل كده")}
          <input
            name="openingPaidMonths"
            type="number"
            min="0"
            max="599"
            defaultValue={item.openingPaidMonths}
          />
        </label>
      </div>
      <div className="form-grid">
        <label className="field">
          {w("Due day", "يوم الاستحقاق")}
          <input
            name="dueDay"
            type="number"
            min="1"
            max="31"
            required
            defaultValue={item.dueDay}
          />
        </label>
        <label className="field">
          {w("Status", "الحالة")}
          <select name="status" defaultValue={item.status}>
            <option value="active">{w("Active", "شغّال")}</option>
            <option value="paused">{w("Paused", "متوقف مؤقتاً")}</option>
            <option value="completed">{w("Completed", "مكتمل")}</option>
          </select>
        </label>
      </div>
      <div className="form-grid">
        <label className="field">
          {w("Provider (optional)", "الجهة (اختياري)")}
          <input
            name="provider"
            maxLength={100}
            defaultValue={item.provider ?? ""}
          />
        </label>
        <label className="field">
          {w("Category", "الفئة")}
          <select name="category" defaultValue={item.category}>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {categoryLabel(c.name, ar)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        {w("Notes (optional)", "ملاحظات (اختياري)")}
        <input name="notes" maxLength={1000} defaultValue={item.notes ?? ""} />
      </label>
    </LedgerForm>
  );
}

export function EditRecurringForm({
  item,
  done,
}: {
  item: RecurringExpense;
  done: () => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const [isActive, setIsActive] = useState(item.isActive);
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  return (
    <LedgerForm
      label={w("Save changes", "احفظ التعديلات")}
      onSaved={done}
      save={(data) =>
        mutate((ledger) =>
          updateRecurringExpense(
            item.id,
            {
              name: fieldText(data, "name"),
              amount: Number(data.get("amount")),
              billingCycle: fieldText(
                data,
                "billingCycle",
              ) as RecurringExpense["billingCycle"],
              dueDay: Number(data.get("dueDay")),
              category: fieldText(data, "category") || item.category,
              isActive,
              notes: fieldText(data, "notes") || null,
            },
            ledger,
          ),
        )
      }
    >
      <label className="field">
        {w("Name", "الاسم")}
        <input name="name" required maxLength={100} defaultValue={item.name} />
      </label>
      <div className="form-grid">
        <AmountField
          name="amount"
          label={w("Payment amount", "قيمة الدفعة")}
          value={item.amount}
        />
        <label className="field">
          {w("Repeat every", "التكرار")}
          <select name="billingCycle" defaultValue={item.billingCycle}>
            {BILLING_CYCLES.map((cycle) => (
              <option key={cycle} value={cycle}>
                {billingCycleLabel(cycle, w)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="form-grid">
        <label className="field">
          {w("Due day", "يوم الاستحقاق")}
          <input
            name="dueDay"
            type="number"
            min="1"
            max="31"
            required
            defaultValue={item.dueDay}
          />
        </label>
        <label className="field">
          {w("Category", "الفئة")}
          <select name="category" defaultValue={item.category}>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {categoryLabel(c.name, ar)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        {w("Notes (optional)", "ملاحظات (اختياري)")}
        <input name="notes" maxLength={1000} defaultValue={item.notes ?? ""} />
      </label>
      <label className="check-field">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
        />
        {w("Active in payment schedule", "مفعّلة في مواعيد الدفعات")}
      </label>
    </LedgerForm>
  );
}

export function EditGameyaForm({
  item,
  done,
}: {
  item: Gameya;
  done: () => void;
}) {
  const w = useWords();
  const { mutate } = useStore();
  const [isActive, setIsActive] = useState(item.isActive);
  return (
    <LedgerForm
      label={w("Save changes", "احفظ التعديلات")}
      onSaved={done}
      save={(data) => {
        const totalMonths = Number(data.get("totalMonths"));
        const payoutMonth = Number(data.get("payoutMonth"));
        const openingPaidMonths = Number(data.get("openingPaidMonths") || 0);
        if (payoutMonth > totalMonths)
          throw new InputError(
            w(
              "Your payout turn must be within the term.",
              "دور القبض لازم يكون جوه مدة الجمعية.",
            ),
          );
        if (openingPaidMonths < 0 || openingPaidMonths >= totalMonths)
          throw new InputError(
            w(
              "Already paid months must be less than total months.",
              "الشهور المدفوعة قبل كده لازم تكون أقل من إجمالي الشهور.",
            ),
          );
        return mutate((ledger) =>
          updateGameya(
            item.id,
            {
              name: fieldText(data, "name"),
              monthlyShare: Number(data.get("monthlyShare")),
              totalMonths,
              openingPaidMonths,
              payoutMonth,
              payoutAmount: Number(data.get("payoutAmount")),
              isActive,
            },
            ledger,
          ),
        );
      }}
    >
      <label className="field">
        {w("Name", "الاسم")}
        <input name="name" required maxLength={100} defaultValue={item.name} />
      </label>
      <div className="form-grid">
        <AmountField
          name="monthlyShare"
          label={w("Monthly share", "السهم الشهري")}
          value={item.monthlyShare}
        />
        <AmountField
          name="payoutAmount"
          label={w("Payout amount", "مبلغ القبض")}
          value={item.payoutAmount}
        />
      </div>
      <div className="form-grid">
        <label className="field">
          {w("Number of months", "عدد الشهور")}
          <input
            name="totalMonths"
            type="number"
            min="1"
            max="600"
            required
            defaultValue={item.totalMonths}
          />
        </label>
        <label className="field">
          {w("Already paid months", "شهور مدفوعة قبل كده")}
          <input
            name="openingPaidMonths"
            type="number"
            min="0"
            max="599"
            defaultValue={item.openingPaidMonths}
          />
        </label>
      </div>
      <label className="field">
        {w("Payout turn", "دور القبض")}
        <input
          name="payoutMonth"
          type="number"
          min="1"
          max="600"
          required
          defaultValue={item.payoutMonth}
        />
      </label>
      <label className="check-field">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
        />
        {w("Active in payment schedule", "مفعّلة في مواعيد الدفعات")}
      </label>
    </LedgerForm>
  );
}
