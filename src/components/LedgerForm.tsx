"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/context";
import { isConnectionError, localizeError } from "@/lib/i18n/error-messages";
import { confirmLedgerCurrency } from "@/lib/account-actions";
import { useStore } from "@/lib/store";

export function useWords() {
  const { language } = useTranslation();
  return (english: string, arabic: string) =>
    language === "ar-eg" ? arabic : english;
}

export function LedgerForm({
  children,
  save,
  onSaved,
  label,
  className = "stack",
}: {
  children?: ReactNode;
  save: (values: FormData, operationId: string) => Promise<unknown>;
  onSaved?: () => void;
  label: string;
  className?: string;
}) {
  const words = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const [openedCurrency] = useState(overview?.currency);
  const currencyChanged = Boolean(
    openedCurrency && overview?.currency !== openedCurrency,
  );
  const needsCurrencyConfirm = Boolean(overview && !overview.currencyConfirmed);
  const intent = useRef<string | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmingCurrency, setConfirmingCurrency] = useState(false);
  const [message, setMessage] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current || !overview || currencyChanged || needsCurrencyConfirm)
      return;
    const form = event.currentTarget;
    const values = new FormData(form);
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      intent.current ??= crypto.randomUUID();
      await save(values, intent.current);
      intent.current = null;
      onSaved?.();
      if (!onSaved) setMessage(words("Saved.", "اتحفظ."));
    } catch (error) {
      const fallback = words(
        "We could not confirm the save. Your entries are here. Check your connection and try again.",
        "مقدرناش نأكد الحفظ. بياناتك لسه موجودة. اتأكد من الاتصال وجرّب تاني.",
      );
      if (error instanceof InputError) {
        intent.current = null;
        setMessage(error.message);
      } else if (isConnectionError(error)) {
        setMessage(localizeError(error, ar, fallback));
      } else if (error instanceof Error) {
        const localized = localizeError(error, ar, fallback);
        if (localized !== fallback) {
          intent.current = null;
        }
        setMessage(localized);
      } else {
        setMessage(fallback);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={submit}
      onChange={() => {
        intent.current = null;
        setMessage("");
      }}
      className={className}
      aria-busy={busy}
    >
      {children}
      {currencyChanged && (
        <p className="notice" role="status">
          {words(
            "Your ledger currency changed. Reopen this form and review the amounts.",
            "عملة الدفتر اتغيّرت. افتح النموذج تاني وراجع المبالغ.",
          )}
        </p>
      )}
      {needsCurrencyConfirm && overview && (
        <div className="notice stack" role="status">
          <p>
            {words(
              "Confirm your ledger currency once before saving changes.",
              "أكّد عملة دفترك مرة واحدة قبل حفظ أي تعديلات.",
            )}
          </p>
          <div className="row">
            <button
              type="button"
              className="btn btn-subtle"
              disabled={confirmingCurrency}
              onClick={async () => {
                setConfirmingCurrency(true);
                setMessage("");
                try {
                  await mutate((ledger) =>
                    confirmLedgerCurrency(overview.currency, ledger),
                  );
                } catch {
                  setMessage(
                    words(
                      "Could not confirm currency. Check your connection and try again.",
                      "مقدرناش نأكد العملة. اتأكد من الاتصال وجرّب تاني.",
                    ),
                  );
                } finally {
                  setConfirmingCurrency(false);
                }
              }}
            >
              {confirmingCurrency
                ? words("Confirming…", "بنأكد…")
                : words(
                    `Confirm ${overview.currency}`,
                    `أكّد العملة (${overview.currency})`,
                  )}
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <div className="row">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={
            busy ||
            !overview ||
            currencyChanged ||
            needsCurrencyConfirm ||
            confirmingCurrency
          }
        >
          {busy ? words("Saving…", "بنحفظ…") : label}
        </button>
      </div>
    </form>
  );
}

export class InputError extends Error {}

export function fieldText(data: FormData, name: string) {
  return String(data.get(name) ?? "").trim();
}

export function AmountField({
  name,
  label,
  value,
  required = true,
  allowZero = false,
  max,
}: {
  name: string;
  label: string;
  value?: number;
  required?: boolean;
  allowZero?: boolean;
  max?: number;
}) {
  return (
    <label className="field">
      {label}
      <input
        name={name}
        type="number"
        inputMode="decimal"
        min={allowZero ? "0" : "0.01"}
        max={max}
        step="0.01"
        required={required}
        defaultValue={value}
      />
    </label>
  );
}
