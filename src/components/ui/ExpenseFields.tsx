"use client";

import { useTranslation } from "@/lib/i18n/context";
import { categoryLabel } from "./Daftar";

export interface ExpenseFieldsValue {
  amount: string;
  description: string;
  category: string;
  date: string;
}

export function ExpenseFields({
  value,
  options,
  currency,
  onChange,
}: {
  value: ExpenseFieldsValue;
  options: string[];
  currency: string;
  onChange: (value: ExpenseFieldsValue) => void;
}) {
  const { isRTL: ar } = useTranslation();
  return (
    <div className="form-grid">
      <label className="field">
        {ar ? "المبلغ" : "Amount"}
        {currency ? " (" + currency + ")" : ""}
        <input
          required
          type="number"
          inputMode="decimal"
          min=".01"
          max="999999999999.99"
          step=".01"
          placeholder="0.00"
          value={value.amount}
          onChange={(e) => onChange({ ...value, amount: e.target.value })}
        />
      </label>
      <label className="field">
        {ar ? "التاريخ" : "Date"}
        <input
          required
          type="date"
          min="1900-01-01"
          max="2199-12-31"
          value={value.date}
          onChange={(e) => onChange({ ...value, date: e.target.value })}
        />
      </label>
      <label className="field full">
        {ar ? "الوصف" : "Description"}
        <input
          required
          maxLength={500}
          dir="auto"
          value={value.description}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
        />
      </label>
      <label className="field full">
        {ar ? "الفئة" : "Category"}
        <select
          required
          aria-label={ar ? "الفئة" : "Category"}
          value={value.category}
          onChange={(e) => onChange({ ...value, category: e.target.value })}
        >
          <option value="">{ar ? "اختار الفئة" : "Choose a category"}</option>
          {Array.from(
            new Set([...options, ...(value.category ? [value.category] : [])]),
          ).map((name) => (
            <option value={name} key={name}>
              {categoryLabel(name, ar)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
