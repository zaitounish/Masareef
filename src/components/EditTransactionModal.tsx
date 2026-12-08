"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  deleteTransaction,
  restoreDeletedTransaction,
  updateTransaction,
} from "@/lib/actions";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { evaluateMathExpression } from "@/lib/math-input";
import { useStore } from "@/lib/store";
import { DEFAULT_CATEGORIES, type Transaction } from "@/lib/types";
import { Dialog, Icon, Money } from "@/components/ui/Daftar";
import {
  ExpenseFields,
  type ExpenseFieldsValue,
} from "@/components/ui/ExpenseFields";
import { useToast } from "@/components/ui/Toast";

type EditableKind = "expense" | "receipt" | "refund";

export function EditTransactionModal({
  transaction,
  onClose,
}: {
  transaction: Transaction;
  onClose: (changed?: boolean) => void;
}) {
  const { overview, mutate } = useStore();
  const { isRTL: ar } = useTranslation();
  const { showToast } = useToast();
  const [openedCurrency] = useState(overview?.currency);
  const currencyChanged = Boolean(
    openedCurrency && overview?.currency !== openedCurrency,
  );
  const linked =
    transaction.kind === "commitment" ||
    transaction.kind === "transfer" ||
    (transaction.kind as string) === "wallet_transfer" ||
    transaction.sourceType === "gameya" ||
    transaction.sourceType === "debt" ||
    !["expense", "receipt", "refund"].includes(transaction.kind);
  const bankSource = transaction.sourceType === "bankAlert";
  const initialKind: EditableKind =
    transaction.kind === "receipt" || transaction.kind === "refund"
      ? transaction.kind
      : "expense";
  const [fields, setFields] = useState<ExpenseFieldsValue>({
    amount: String(transaction.amount),
    description: transaction.description,
    category: transaction.category,
    date: transaction.date.slice(0, 10),
    kind: initialKind,
    notes: transaction.notes ?? "",
    walletId: transaction.walletId ?? "",
    originalAmount:
      transaction.originalAmount != null
        ? String(transaction.originalAmount)
        : "",
    originalCurrency: transaction.originalCurrency ?? "",
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const activeWallets =
    overview?.wallets?.filter((w) => !w.archived) ?? [];
  const activeCategories =
    overview?.categories.filter((c) => !c.archived).map((c) => c.name) ?? [
      ...DEFAULT_CATEGORIES,
    ];
  const currentKind: EditableKind = fields.kind ?? initialKind;
  const kindOptions =
    currentKind === "receipt"
      ? [
          "Bank income",
          ...activeCategories.filter((c) => c !== "Bank income"),
        ]
      : activeCategories;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || currencyChanged) return;
    let resolvedAmount = 0;
    let resolvedOriginalAmount: number | null = null;
    let resolvedOriginalCurrency: string | null = null;
    if (!confirmDelete) {
      if (!fields.description.trim()) {
        setError(ar ? "اكتب وصفاً للمصروف." : "Enter a description.");
        return;
      }
      const evaluated = evaluateMathExpression(fields.amount);
      if (evaluated === null) {
        setError(
          ar
            ? "ادخل مبلغاً صحيحاً أكبر من صفر."
            : "Enter a valid positive amount.",
        );
        return;
      }
      resolvedAmount = evaluated;
      const rawOrigAmt = fields.originalAmount?.trim() ?? "";
      const rawOrigCur = fields.originalCurrency?.trim() ?? "";
      if (rawOrigAmt || rawOrigCur) {
        const origVal = rawOrigAmt ? evaluateMathExpression(rawOrigAmt) : null;
        if (!rawOrigCur || origVal === null) {
          setError(
            ar
              ? "ادخل المبلغ الأصلي واختر العملة الأصلية معاً."
              : "Enter both the original amount and original currency.",
          );
          return;
        }
        resolvedOriginalAmount = origVal;
        resolvedOriginalCurrency = rawOrigCur;
      }
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (confirmDelete) {
        const res = await mutate((context) =>
          deleteTransaction(transaction.id, context),
        );
        const snapshot = res?.deleted;
        if (snapshot && snapshot.kind !== "transfer") {
          showToast({
            message: ar ? "اتحذفت المعاملة." : "Entry deleted.",
            onUndo: async () => {
              await mutate((ctx) => restoreDeletedTransaction(snapshot, ctx));
            },
          });
        }
      } else {
        await mutate((context) =>
          updateTransaction(
            transaction.id,
            {
              date: fields.date,
              amount: resolvedAmount,
              description: fields.description.trim(),
              category: fields.category,
              kind: currentKind,
              notes: fields.notes?.trim() ? fields.notes.trim() : null,
              walletId: fields.walletId ? fields.walletId : null,
              originalAmount: resolvedOriginalAmount,
              originalCurrency: resolvedOriginalCurrency,
            },
            context,
          ),
        );
      }
      onClose(true);
    } catch (err) {
      const fallback = ar
        ? "مقدرناش نأكد التغيير. بياناتك لسه موجودة. جرّب تاني."
        : "We could not confirm this change. Your entries are still here. Try again.";
      setError(
        err instanceof Error
          ? localizeError(err, ar, fallback)
          : fallback,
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
        ? "حذف المعاملة؟"
        : "Delete this entry?"
    : linked
      ? ar
        ? "تفاصيل العملية"
        : "Entry details"
      : ar
        ? "تعديل المعاملة"
        : "Edit entry";
  return (
    <Dialog title={title} onClose={close}>
      {linked && !confirmDelete ? (
        <div className="stack">
          <p>
            <bdi>{transaction.description}</bdi> ·{" "}
            <Money amount={transaction.amount} currency={overview?.currency} />
          </p>
          <p className="muted">
            {bankSource
              ? ar
                ? "المبلغ ده اتسجّل من رسالة بنك وافقت عليها."
                : "This entry was recorded from an approved bank message."
              : ar
                ? "العملية دي مرتبطة بالخطة. عكسها هيحدّث السجل المرتبط بيها."
                : "This entry is linked to your plan. Reversing it also updates its source record."}
          </p>
          <div className="row">
            {!bankSource && (
              <Link className="btn btn-subtle" href={source}>
                {ar ? "افتح الخطة" : "Open plan"}
              </Link>
            )}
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
          <fieldset disabled={busy} className="stack">
            {confirmDelete ? (
              <p>
                <bdi>{transaction.description}</bdi> ·{" "}
                <Money
                  amount={transaction.amount}
                  currency={overview?.currency}
                />
              </p>
            ) : (
              <>
                <div
                  className="pill-row"
                  role="group"
                  aria-label={ar ? "نوع المعاملة" : "Entry type"}
                >
                  {(
                    [
                      ["expense", ar ? "مصروف" : "Expense"],
                      ["receipt", ar ? "دخل" : "Income"],
                      ["refund", ar ? "استرداد" : "Refund"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      type="button"
                      key={k}
                      className="pill-btn"
                      aria-pressed={currentKind === k}
                      onClick={() => {
                        const nextCat =
                          k !== "receipt" &&
                          fields.category === "Bank income" &&
                          !activeCategories.includes("Bank income")
                            ? ""
                            : fields.category;
                        setFields({ ...fields, kind: k, category: nextCat });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <ExpenseFields
                  value={fields}
                  onChange={setFields}
                  currency={overview?.currency || "EGP"}
                  options={kindOptions}
                  wallets={activeWallets}
                />
              </>
            )}
          </fieldset>
          {confirmDelete && bankSource && (
            <p className="muted">
              {ar
                ? "هيتسجّل إن المعاملة البنكية الأصلية اتعكست."
                : "The original bank message will be marked as reversed."}
            </p>
          )}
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
