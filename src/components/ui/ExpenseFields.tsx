"use client";

import { useEffect, useId, useState } from "react";
import { useTranslation } from "@/lib/i18n/context";
import { addDays, cairoDate } from "@/lib/finance";
import {
  evaluateMathExpression,
  hasMathOperators,
} from "@/lib/math-input";
import type { WalletRecord } from "@/lib/types";
import { categoryLabel } from "./Daftar";

const FOREIGN_CURRENCIES = [
  "EGP",
  "USD",
  "EUR",
  "SAR",
  "AED",
  "KWD",
  "GBP",
] as const;

export interface ExpenseFieldsValue {
  amount: string;
  description: string;
  category: string;
  date: string;
  kind?: "expense" | "receipt" | "refund";
  notes?: string;
  walletId?: string;
  originalAmount?: string;
  originalCurrency?: string;
}

export function ExpenseFields({
  value,
  options,
  currency,
  onChange,
  merchants,
  wallets,
  showNotes = true,
}: {
  value: ExpenseFieldsValue;
  options: string[];
  currency: string;
  onChange: (value: ExpenseFieldsValue) => void;
  merchants?: Array<{ description: string; category: string }>;
  wallets?: WalletRecord[];
  showNotes?: boolean;
}) {
  const { isRTL: ar } = useTranslation();
  const amountId = useId();
  const dateId = useId();
  const descId = useId();
  const catId = useId();
  const notesId = useId();
  const walletFieldId = useId();
  const origAmtId = useId();
  const origCurId = useId();
  const datalistId = useId();

  const [, setMidnightTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(
      () => setMidnightTick((n) => n + 1),
      60_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const today = cairoDate();
  const yesterday = addDays(today, -1);

  const showMathPreview = hasMathOperators(value.amount);
  const mathPreview = showMathPreview
    ? evaluateMathExpression(value.amount)
    : null;

  const commitMath = () => {
    if (!hasMathOperators(value.amount)) return;
    const evaluated = evaluateMathExpression(value.amount);
    if (evaluated !== null) {
      onChange({ ...value, amount: String(evaluated) });
    }
  };

  const allCategories = Array.from(
    new Set([...options, ...(value.category ? [value.category] : [])]),
  );
  const pillCategories = Array.from(
    new Set([
      ...options.slice(0, 8),
      ...(value.category && allCategories.includes(value.category)
        ? [value.category]
        : []),
    ]),
  );
  const activeWallets = (wallets ?? []).filter((w) => !w.archived);

  return (
    <div className="form-grid">
      <div className="field">
        <label htmlFor={amountId}>
          {ar ? "المبلغ" : "Amount"}
          {currency ? " (" + currency + ")" : ""}
        </label>
        <input
          id={amountId}
          required
          type="text"
          inputMode="decimal"
          dir="ltr"
          placeholder="0.00"
          value={value.amount}
          onChange={(e) => onChange({ ...value, amount: e.target.value })}
          onBlur={commitMath}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hasMathOperators(value.amount)) {
              e.preventDefault();
              commitMath();
            }
          }}
        />
        {showMathPreview && mathPreview !== null && (
          <span className="math-preview" aria-live="polite">
            = {mathPreview} {currency}
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor={dateId}>{ar ? "التاريخ" : "Date"}</label>
        <input
          id={dateId}
          required
          type="date"
          min="1900-01-01"
          max="2199-12-31"
          value={value.date}
          onChange={(e) => onChange({ ...value, date: e.target.value })}
        />
        <div className="pill-row">
          <button
            type="button"
            className="pill-btn"
            aria-pressed={value.date === today}
            onClick={() => onChange({ ...value, date: today })}
          >
            {ar ? "النهارده" : "Today"}
          </button>
          <button
            type="button"
            className="pill-btn"
            aria-pressed={value.date === yesterday}
            onClick={() => onChange({ ...value, date: yesterday })}
          >
            {ar ? "إمبارح" : "Yesterday"}
          </button>
        </div>
      </div>
      <div className="field full">
        <label htmlFor={descId}>{ar ? "الوصف" : "Description"}</label>
        <input
          id={descId}
          required
          maxLength={500}
          dir="auto"
          list={merchants?.length ? datalistId : undefined}
          value={value.description}
          onChange={(e) => {
            const nextDesc = e.target.value;
            const match = merchants?.find(
              (m) =>
                m.description.toLowerCase() === nextDesc.trim().toLowerCase(),
            );
            const autoCategory =
              match &&
              (!value.category || value.category === "Not Settled") &&
              allCategories.includes(match.category)
                ? match.category
                : value.category;
            onChange({
              ...value,
              description: nextDesc,
              category: autoCategory,
            });
          }}
        />
        {merchants && merchants.length > 0 && (
          <datalist id={datalistId}>
            {merchants.map((m, idx) => (
              <option
                key={`${m.description}-${m.category}-${idx}`}
                value={m.description}
              />
            ))}
          </datalist>
        )}
      </div>
      <div className="field full">
        <label htmlFor={catId}>{ar ? "الفئة" : "Category"}</label>
        <select
          id={catId}
          required
          aria-label={ar ? "الفئة" : "Category"}
          value={value.category}
          onChange={(e) => onChange({ ...value, category: e.target.value })}
        >
          <option value="">{ar ? "اختار الفئة" : "Choose a category"}</option>
          {allCategories.map((name) => (
            <option value={name} key={name}>
              {categoryLabel(name, ar)}
            </option>
          ))}
        </select>
        {pillCategories.length > 0 && (
          <div
            className="pill-row"
            role="group"
            aria-label={ar ? "اختيار سريع للفئة" : "Quick categories"}
          >
            {pillCategories.map((name) => (
              <button
                type="button"
                key={name}
                className="pill-btn"
                aria-pressed={value.category === name}
                onClick={() => onChange({ ...value, category: name })}
              >
                {categoryLabel(name, ar)}
              </button>
            ))}
          </div>
        )}
      </div>
      {activeWallets.length > 0 && (
        <div className="field full">
          <label htmlFor={walletFieldId}>
            {ar ? "المحفظة (اختياري)" : "Wallet (optional)"}
          </label>
          <select
            id={walletFieldId}
            value={value.walletId ?? ""}
            onChange={(e) => onChange({ ...value, walletId: e.target.value })}
          >
            <option value="">
              {ar ? "بدون محفظة محددة" : "No specific wallet"}
            </option>
            {activeWallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {showNotes && (
        <div className="field full">
          <label htmlFor={notesId}>
            {ar ? "ملاحظات (اختياري)" : "Notes (optional)"}
          </label>
          <input
            id={notesId}
            type="text"
            className="notes-input"
            maxLength={1000}
            dir="auto"
            value={value.notes ?? ""}
            onChange={(e) => onChange({ ...value, notes: e.target.value })}
          />
        </div>
      )}
      <details
        className="full"
        open={Boolean(value.originalAmount || value.originalCurrency)}
      >
        <summary
          className="muted"
          style={{ cursor: "pointer", fontSize: "0.88rem" }}
        >
          {ar ? "عملة أجنبية (اختياري)" : "Foreign currency (optional)"}
        </summary>
        <div className="form-grid" style={{ marginTop: "0.5rem" }}>
          <div className="field">
            <label htmlFor={origAmtId}>
              {ar ? "المبلغ الأصلي" : "Original amount"}
            </label>
            <input
              id={origAmtId}
              type="text"
              inputMode="decimal"
              dir="ltr"
              placeholder="0.00"
              value={value.originalAmount ?? ""}
              onChange={(e) =>
                onChange({ ...value, originalAmount: e.target.value })
              }
            />
          </div>
          <div className="field">
            <label htmlFor={origCurId}>
              {ar ? "العملة الأصلية" : "Original currency"}
            </label>
            <select
              id={origCurId}
              value={value.originalCurrency ?? ""}
              onChange={(e) =>
                onChange({ ...value, originalCurrency: e.target.value })
              }
            >
              <option value="">
                {ar ? "اختار العملة" : "Select currency"}
              </option>
              {FOREIGN_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </details>
    </div>
  );
}
