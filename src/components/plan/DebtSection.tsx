"use client";

import { useState } from "react";
import { AmountField, LedgerForm, fieldText, useWords } from "@/components/LedgerForm";
import {
  categoryLabel,
  Dialog,
  Icon,
  Money,
  SectionHeading,
} from "@/components/ui/Daftar";
import { useToast } from "@/components/ui/Toast";
import { createDebt, deleteDebt, settleDebt, updateDebt } from "@/lib/debts";
import { cairoDate, cents } from "@/lib/finance";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import type {
  CategoryRecord,
  DebtDirection,
  DebtRecord,
  WalletRecord,
} from "@/lib/types";

type DebtPanel =
  | { type: "create" }
  | { type: "edit"; debt: DebtRecord }
  | { type: "settle"; debt: DebtRecord }
  | { type: "archive"; debt: DebtRecord }
  | null;

export function DebtSection({
  debts,
  wallets,
  categories,
  currency,
  dateLabel,
}: {
  debts: DebtRecord[];
  wallets: WalletRecord[];
  categories: CategoryRecord[];
  currency: string;
  dateLabel: (value: string) => string;
}) {
  const { mutate } = useStore();
  const { isRTL: ar } = useTranslation();
  const { showToast } = useToast();
  const w = useWords();
  const nf = new Intl.NumberFormat(ar ? "ar-EG" : "en");

  const [panel, setPanel] = useState<DebtPanel>(null);
  const [createTx, setCreateTx] = useState(true);
  const [txKind, setTxKind] = useState<"receipt" | "refund" | "expense">(
    "receipt",
  );
  const close = () => setPanel(null);

  const activeCategories = categories.filter((c) => !c.archived);
  const openLent = debts
    .filter((d) => d.status === "open" && d.direction === "lent")
    .reduce(
      (sum, d) =>
        sum + Math.max(0, cents(d.originalAmount) - cents(d.settledAmount)),
      0,
    ) / 100;
  const openBorrowed = debts
    .filter((d) => d.status === "open" && d.direction === "borrowed")
    .reduce(
      (sum, d) =>
        sum + Math.max(0, cents(d.originalAmount) - cents(d.settledAmount)),
      0,
    ) / 100;

  return (
    <section id="debts" className="section">
      <SectionHeading
        title={w("Debts & IOUs", "الديون والسلف")}
        action={
          <button
            type="button"
            className="text-action"
            onClick={() => setPanel({ type: "create" })}
          >
            {w("Add debt", "إضافة دين")}
          </button>
        }
      />

      {debts.length === 0 ? (
        <p className="muted">
          {w(
            "Track money you lent to friends or borrowed so settlements stay organized.",
            "سجّل الفلوس اللي سلّفتها أو استلفتها عشان تتابع السداد بسهولة.",
          )}
        </p>
      ) : (
        <div className="stack">
          {(openLent > 0 || openBorrowed > 0) && (
            <p className="section-note">
              {openLent > 0 && (
                <>
                  {w("Owed to you:", "ليك بره:")}{" "}
                  <strong className="good-ink">
                    <Money amount={openLent} currency={currency} />
                  </strong>
                </>
              )}
              {openLent > 0 && openBorrowed > 0 && " · "}
              {openBorrowed > 0 && (
                <>
                  {w("You owe:", "عليك:")}{" "}
                  <strong className="over">
                    <Money amount={openBorrowed} currency={currency} />
                  </strong>
                </>
              )}
            </p>
          )}

          {debts.map((debt) => {
            const origCents = cents(debt.originalAmount);
            const settledCents = cents(debt.settledAmount);
            const remaining = Math.max(0, origCents - settledCents) / 100;
            const pct =
              origCents > 0
                ? Math.min(100, Math.round((settledCents / origCents) * 100))
                : 0;
            return (
              <article className="debt-card" key={debt.id}>
                <div className="account-line">
                  <div>
                    <h3 className="row" style={{ gap: "0.45rem" }}>
                      <bdi>{debt.personName}</bdi>
                      <span
                        className={
                          "badge " +
                          (debt.direction === "lent"
                            ? "badge-good"
                            : "badge-warn")
                        }
                      >
                        {debt.direction === "lent"
                          ? w("Lent", "سلّفت")
                          : w("Borrowed", "استلفت")}
                      </span>
                      {debt.status === "settled" && (
                        <span className="badge badge-accent">
                          {w("Settled", "اتسدّد")}
                        </span>
                      )}
                    </h3>
                    {(debt.dueDate || debt.notes) && (
                      <small>
                        {debt.dueDate ? dateLabel(debt.dueDate) : ""}
                        {debt.dueDate && debt.notes ? " · " : ""}
                        {debt.notes ? <bdi>{debt.notes}</bdi> : null}
                      </small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => setPanel({ type: "edit", debt })}
                  >
                    {w("Edit", "تعديل")}
                  </button>
                </div>

                <div className="saving-goal-meta">
                  <p>
                    <Money amount={debt.settledAmount} currency={currency} />{" "}
                    <span className="muted">
                      {w("of", "من")}{" "}
                      <Money amount={debt.originalAmount} currency={currency} />
                    </span>
                  </p>
                  <span className="badge badge-muted">
                    {nf.format(pct)}%
                    {remaining > 0 && (
                      <>
                        {" "}
                        · {w("Left", "باقي")}{" "}
                        <Money amount={remaining} currency={currency} />
                      </>
                    )}
                  </span>
                </div>

                <div
                  className="progress-track"
                  role="progressbar"
                  aria-label={debt.personName}
                  aria-valuenow={debt.settledAmount}
                  aria-valuemin={0}
                  aria-valuemax={debt.originalAmount}
                >
                  <div
                    className={
                      "progress-fill" + (debt.status === "settled" ? " good" : "")
                    }
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="line-actions">
                  {debt.status === "open" && remaining > 0 && (
                    <button
                      type="button"
                      className="btn btn-subtle"
                      onClick={() => {
                        setCreateTx(true);
                        setTxKind(
                          debt.direction === "lent" ? "receipt" : "expense",
                        );
                        setPanel({ type: "settle", debt });
                      }}
                    >
                      <Icon name="check" size={16} />
                      {w("Settle", "تسديد")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => setPanel({ type: "archive", debt })}
                  >
                    {w("Archive", "أرشفة")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {panel && (
        <Dialog
          title={
            panel.type === "create"
              ? w("Add debt", "إضافة دين")
              : panel.type === "edit"
                ? w("Edit debt", "تعديل الدين")
                : panel.type === "settle"
                  ? w("Settle debt", "تسديد الدين")
                  : w("Archive debt?", "أرشفة الدين؟")
          }
          onClose={close}
        >
          {(panel.type === "create" || panel.type === "edit") && (
            <LedgerForm
              label={
                panel.type === "create"
                  ? w("Save debt", "حفظ الدين")
                  : w("Save changes", "حفظ التعديلات")
              }
              onSaved={() => {
                showToast({
                  message:
                    panel.type === "create"
                      ? w("Debt saved.", "تم حفظ الدين.")
                      : w("Debt updated.", "تم تحديث الدين."),
                });
                close();
              }}
              save={(data, key) => {
                const personName = fieldText(data, "personName");
                const direction = fieldText(data, "direction") as DebtDirection;
                const originalAmount = Number(fieldText(data, "originalAmount"));
                const dueDateRaw = fieldText(data, "dueDate");
                const notesRaw = fieldText(data, "notes");
                const payload = {
                  personName,
                  direction,
                  originalAmount,
                  dueDate: dueDateRaw || null,
                  notes: notesRaw || null,
                };
                return mutate((ledger) =>
                  panel.type === "create"
                    ? createDebt(payload, key, ledger)
                    : updateDebt(panel.debt.id, payload, ledger),
                );
              }}
            >
              <label className="field">
                {w("Person name", "اسم الشخص")}
                <input
                  name="personName"
                  maxLength={100}
                  defaultValue={
                    panel.type === "edit" ? panel.debt.personName : ""
                  }
                  required
                />
              </label>
              <label className="field">
                {w("Direction", "النوع")}
                <select
                  name="direction"
                  defaultValue={
                    panel.type === "edit" ? panel.debt.direction : "lent"
                  }
                >
                  <option value="lent">
                    {w("I lent (owed to me)", "سلّفت (ليّ عنده)")}
                  </option>
                  <option value="borrowed">
                    {w("I borrowed (I owe)", "استلفت (عليّ ليه)")}
                  </option>
                </select>
              </label>
              <AmountField
                name="originalAmount"
                label={w("Amount", "المبلغ")}
                value={panel.type === "edit" ? panel.debt.originalAmount : undefined}
              />
              <label className="field">
                {w("Due date (optional)", "تاريخ السداد (اختياري)")}
                <input
                  type="date"
                  name="dueDate"
                  defaultValue={
                    panel.type === "edit" ? (panel.debt.dueDate ?? "") : ""
                  }
                />
              </label>
              <label className="field">
                {w("Notes (optional)", "ملاحظات (اختياري)")}
                <input
                  name="notes"
                  maxLength={1000}
                  defaultValue={
                    panel.type === "edit" ? (panel.debt.notes ?? "") : ""
                  }
                />
              </label>
            </LedgerForm>
          )}

          {panel.type === "settle" && (
            <LedgerForm
              label={w("Confirm settlement", "تأكيد التسديد")}
              onSaved={() => {
                showToast({
                  message: w("Settlement recorded.", "تم تسجيل التسديد."),
                });
                close();
              }}
              save={(data, key) => {
                const amount = Number(fieldText(data, "amount"));
                const date = fieldText(data, "date") || cairoDate();
                const category = fieldText(data, "category") || undefined;
                const walletId = fieldText(data, "walletId") || undefined;
                return mutate((ledger) =>
                  settleDebt(
                    panel.debt.id,
                    {
                      amount,
                      date,
                      createTransaction: createTx,
                      ...(createTx
                        ? {
                            transactionKind: txKind,
                            category,
                            walletId,
                          }
                        : {}),
                    },
                    key,
                    ledger,
                  ),
                );
              }}
            >
              <p>
                <bdi>{panel.debt.personName}</bdi> ·{" "}
                {w("Remaining:", "المتبقي:")}{" "}
                <Money
                  amount={
                    Math.max(
                      0,
                      cents(panel.debt.originalAmount) -
                        cents(panel.debt.settledAmount),
                    ) / 100
                  }
                  currency={currency}
                />
              </p>
              <AmountField
                name="amount"
                label={w("Settlement amount", "مبلغ التسديد")}
                value={
                  Math.max(
                    0,
                    cents(panel.debt.originalAmount) -
                      cents(panel.debt.settledAmount),
                  ) / 100
                }
                max={
                  Math.max(
                    0,
                    cents(panel.debt.originalAmount) -
                      cents(panel.debt.settledAmount),
                  ) / 100
                }
              />
              <label className="field">
                {w("Date", "التاريخ")}
                <input type="date" name="date" defaultValue={cairoDate()} />
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={createTx}
                  onChange={(e) => setCreateTx(e.target.checked)}
                />
                <span>
                  {w(
                    "Record this settlement in the ledger",
                    "سجّل التسديد كمعاملة في الدفتر",
                  )}
                </span>
              </label>
              {createTx && (
                <>
                  <label className="field">
                    {w("Entry type", "نوع القيد")}
                    <select
                      value={txKind}
                      onChange={(e) =>
                        setTxKind(
                          e.target.value as "receipt" | "refund" | "expense",
                        )
                      }
                    >
                      {panel.debt.direction === "lent" ? (
                        <>
                          <option value="receipt">
                            {w("Money received (Income)", "مبلغ مستلم (دخل)")}
                          </option>
                          <option value="refund">
                            {w("Refund / Offset", "استرداد")}
                          </option>
                        </>
                      ) : (
                        <option value="expense">
                          {w("Expense (Repayment)", "مصروف (سداد)")}
                        </option>
                      )}
                    </select>
                  </label>
                  <label className="field">
                    {w("Category", "الفئة")}
                    <select
                      name="category"
                      defaultValue={
                        txKind === "receipt"
                          ? "Bank income"
                          : (activeCategories[0]?.name ?? "Not Settled")
                      }
                    >
                      {txKind === "receipt" && (
                        <option value="Bank income">
                          {categoryLabel("Bank income", ar)}
                        </option>
                      )}
                      {activeCategories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {categoryLabel(c.name, ar)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {wallets.length > 0 && (
                    <label className="field">
                      {w("Wallet (optional)", "المحفظة (اختياري)")}
                      <select
                        name="walletId"
                        defaultValue={
                          wallets.find((wl) => wl.isDefault)?.id ?? ""
                        }
                      >
                        <option value="">
                          {w("None", "بدون محفظة")}
                        </option>
                        {wallets.map((wl) => (
                          <option key={wl.id} value={wl.id}>
                            {wl.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
            </LedgerForm>
          )}

          {panel.type === "archive" && (
            <LedgerForm
              label={w("Archive debt", "أرشفة الدين")}
              onSaved={close}
              save={() =>
                mutate((ledger) => deleteDebt(panel.debt.id, ledger))
              }
            >
              <p>
                <bdi>{panel.debt.personName}</bdi> ·{" "}
                <Money
                  amount={panel.debt.originalAmount}
                  currency={currency}
                />
              </p>
              <p className="muted">
                {w(
                  "Past ledger entries created from settlements remain in your history.",
                  "المعاملات اللي اتسجّلت في الدفتر هتفضل موجودة في السجل.",
                )}
              </p>
            </LedgerForm>
          )}
        </Dialog>
      )}
    </section>
  );
}
