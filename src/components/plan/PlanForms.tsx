"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import {
  createGoal,
  createInstallment,
  createRecurringExpense,
  createGameya,
  depositGoal,
  saveBudgetCycle,
  sweepGoal,
  updateGoal,
} from "@/lib/actions";
import type { BudgetCycle, SavingsGoal, RecurringExpense } from "@/lib/types";
import { cairoDate, monthDay } from "@/lib/finance";
import { Money } from "@/components/ui/Daftar";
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
  const { overview, mutate } = useStore();
  const cycle = overview?.activeCycle;
  const available = overview?.totals.available ?? 0;
  const canUseCycle = Boolean(cycle && available > 0);
  const [source, setSource] = useState(canUseCycle ? "cycle" : "outside");
  const [all, setAll] = useState(false);
  return (
    <LedgerForm
      label={w("Record transfer", "سجّل التحويل")}
      onSaved={done}
      save={(data, key) => {
        if (source === "cycle" && (!cycle || available <= 0))
          throw new InputError(
            w(
              "No available allowance left in this cycle. Choose money saved elsewhere.",
              "مفيش متاح في الفترة دي. اختار فلوس متحوشة برّه الميزانية.",
            ),
          );
        if (source === "cycle" && all && cycle)
          return mutate((ledger) => sweepGoal(cycle.id, goal.id, key, ledger));
        const amount = Number(data.get("amount"));
        if (source === "cycle" && amount > available)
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
            source === "cycle" ? cycle?.id : null,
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
      {source === "cycle" && available > 0 && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
          />
          {w("Transfer the full available amount", "حوّل كل المبلغ المتاح")}
        </label>
      )}
      {all && available > 0 ? (
        <p className="notice">
          {w("Available", "المتاح")}{" "}
          <Money amount={available} currency={overview?.currency} />
        </p>
      ) : (
        <AmountField
          name="amount"
          label={w("Transfer amount", "مبلغ التحويل")}
          max={source === "cycle" ? Math.max(0.01, available) : undefined}
        />
      )}
    </LedgerForm>
  );
}

export type ScheduleKind = "installment" | "recurring" | "gameya";

export function ScheduleForm({ done }: { done: () => void }) {
  const w = useWords();
  const { mutate } = useStore();
  const [kind, setKind] = useState<ScheduleKind>("recurring");
  const [frequency, setFrequency] =
    useState<RecurringExpense["billingCycle"]>("monthly");
  return (
    <LedgerForm
      label={w("Save schedule", "احفظ المواعيد")}
      onSaved={done}
      save={(data, key) => {
        const name = fieldText(data, "name");
        const startDate = fieldText(data, "start");
        const dueDay = Number(startDate.slice(8));
        const totalMonths = Number(data.get("months"));
        if (kind === "recurring")
          return mutate((ledger) =>
            createRecurringExpense(
              {
                name,
                amount: Number(data.get("amount")),
                billingCycle: frequency,
                startDate,
                dueDay,
                category: "Bills",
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
          return mutate((ledger) =>
            createInstallment(
              {
                name,
                totalAmount,
                monthlyAmount,
                totalMonths,
                startDate,
                dueDay,
                provider: fieldText(data, "provider") || undefined,
                category: "Instalments",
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
        return mutate((ledger) =>
          createGameya(
            {
              name,
              monthlyShare: Number(data.get("amount")),
              totalMonths,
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
              <option value="weekly">{w("Week", "أسبوع")}</option>
              <option value="monthly">{w("Month", "شهر")}</option>
              <option value="yearly">{w("Year", "سنة")}</option>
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
