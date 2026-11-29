"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { deleteTransaction, updateTransaction } from "@/lib/actions";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import { DEFAULT_CATEGORIES, type Transaction } from "@/lib/types";
import { Dialog, Icon, Money } from "@/components/ui/Daftar";
import {
  ExpenseFields,
  type ExpenseFieldsValue,
} from "@/components/ui/ExpenseFields";

export function EditTransactionModal({
  transaction,
  onClose,
}: {
  transaction: Transaction;
  onClose: (changed?: boolean) => void;
}) {
  const { overview, mutate } = useStore();
  const { isRTL: ar } = useTranslation();
  const [openedCurrency] = useState(overview?.currency);
  const currencyChanged = Boolean(
    openedCurrency && overview?.currency !== openedCurrency,
  );
  const linked = transaction.kind !== "expense";
  const bankSource = transaction.sourceType === "bankAlert";
  const [fields, setFields] = useState<ExpenseFieldsValue>({
    amount: String(transaction.amount),
    description: transaction.description,
    category: transaction.category,
    date: transaction.date.slice(0, 10),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || currencyChanged) return;
    if (!confirmDelete && !fields.description.trim()) {
      setError(ar ? "اكتب وصفاً للمصروف." : "Enter a description.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (confirmDelete)
        await mutate((context) => deleteTransaction(transaction.id, context));
      else
        await mutate((context) =>
          updateTransaction(
            transaction.id,
            {
              date: fields.date,
              amount: Number(fields.amount),
              description: fields.description.trim(),
              category: fields.category,
            },
            context,
          ),
        );
      onClose(true);
    } catch (err) {
      setError(
        err instanceof Error &&
          /savings balance|available category|Confirm your ledger currency|account or currency changed/i.test(
            err.message,
          )
          ? err.message
          : ar
            ? "مقدرناش نأكد التغيير. بياناتك لسه موجودة. جرّب تاني."
            : "We could not confirm this change. Your entries are still here. Try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const close = () => {
    if (!lock.current) onClose();
  };
  const source =
    transaction.kind === "transfer"
      ? "/commitments#goals"
      : "/commitments#payments";
  const title = confirmDelete
    ? linked
      ? ar
        ? "عكس العملية؟"
        : "Reverse this entry?"
      : ar
        ? "حذف المصروف؟"
        : "Delete this expense?"
    : linked
      ? ar
        ? "تفاصيل العملية"
        : "Entry details"
      : ar
        ? "تعديل المصروف"
        : "Edit expense";
  return (
    <Dialog title={title} onClose={close}>
      {linked && !confirmDelete ? (
        <div className="stack">
          <p>
            <bdi>{transaction.description}</bdi> ·{" "}
            <Money amount={transaction.amount} currency={overview?.currency} />
          </p>
          <p className="muted">
            {bankSource ? (ar ? "المبلغ ده اتسجّل من رسالة بنك وافقت عليها." : "This cash receipt was recorded from an approved bank message.") : ar
              ? "العملية دي مرتبطة بالخطة. عكسها هيحدّث السجل المرتبط بيها."
              : "This entry is linked to your plan. Reversing it also updates its source record."}
          </p>
          <div className="row">
            {!bankSource && <Link className="btn btn-subtle" href={source}>
              {ar ? "افتح الخطة" : "Open plan"}
            </Link>}
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmDelete(true)}
            >
              {ar ? "عكس العملية" : "Reverse entry"}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="stack" aria-busy={busy}>
          <fieldset disabled={busy}>
            {confirmDelete ? (
              <p>
                <bdi>{transaction.description}</bdi> ·{" "}
                <Money
                  amount={transaction.amount}
                  currency={overview?.currency}
                />
              </p>
            ) : (
              <ExpenseFields
                value={fields}
                onChange={setFields}
                currency={overview?.currency || "EGP"}
                options={
                  overview?.categories
                    .filter((c) => !c.archived)
                    .map((c) => c.name) ?? [...DEFAULT_CATEGORIES]
                }
              />
            )}
          </fieldset>
          {confirmDelete && bankSource && <p className="muted">{ar ? "هيتسجّل إن المعاملة البنكية الأصلية اتعكست." : "The original bank message will be marked as reversed."}</p>}
          {currencyChanged && (
            <p className="error-message" role="alert">
              {ar
                ? "عملة الدفتر اتغيّرت. اقفل النافذة وافتحها تاني."
                : "Your ledger currency changed. Reopen this dialog before saving."}
            </p>
          )}
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <div className="row space-between">
            {confirmDelete ? (
              <button
                type="button"
                className="btn btn-subtle"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                {ar ? "رجوع" : "Go back"}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-subtle"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Icon name="trash" size={16} />
                {ar ? "حذف" : "Delete"}
              </button>
            )}
            <button
              className={confirmDelete ? "btn btn-danger" : "btn btn-primary"}
              disabled={busy}
            >
              {busy
                ? ar
                  ? "لحظة…"
                  : "Working…"
                : confirmDelete
                  ? linked
                    ? ar
                      ? "تأكيد العكس"
                      : "Confirm reversal"
                    : ar
                      ? "تأكيد الحذف"
                      : "Confirm delete"
                  : ar
                    ? "حفظ التعديل"
                    : "Save changes"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
