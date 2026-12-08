"use client";

import { useMemo, useRef, useState } from "react";
import { bulkCreateTransactions } from "@/lib/actions";
import { validDay } from "@/lib/finance";
import { CATEGORY_ARABIC } from "@/lib/i18n/categories";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { useStore } from "@/lib/store";
import type { ExpenseDraft } from "@/lib/types";
import { categoryLabel, Dialog, Icon, Money } from "@/components/ui/Daftar";

function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".");
}

function normalizeArabicKey(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim()
    .toLowerCase();
}

function normalizeDateCell(raw: string): string | null {
  const clean = normalizeDigits(raw.trim());
  if (validDay(clean)) return clean;
  const slashYmd = clean.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (slashYmd) {
    const iso = `${slashYmd[1]}-${slashYmd[2].padStart(2, "0")}-${slashYmd[3].padStart(2, "0")}`;
    return validDay(iso) ? iso : null;
  }
  const dmy = clean.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return validDay(iso) ? iso : null;
  }
  return null;
}

function normalizeAmountCell(raw: string): number | null {
  const clean = normalizeDigits(raw)
    .replace(/[,٬\s]/g, "")
    .replace(/[^\d.+-]/g, "");
  if (!clean) return null;
  const num = Number(clean);
  if (!Number.isFinite(num) || num === 0) return null;
  const abs = Math.round(Math.abs(num) * 100) / 100;
  return abs > 0 && abs <= 999999999999.99 ? abs : null;
}

function resolveKind(
  rawKind: string,
  rawSigned: string,
): "expense" | "receipt" | "refund" {
  const k = normalizeArabicKey(rawKind);
  if (
    k === "receipt" ||
    k === "income" ||
    k === "دخل" ||
    k === "مبلغ مستلم" ||
    k === "دخل بنكي"
  ) {
    return "receipt";
  }
  if (k === "refund" || k === "استرداد") {
    return "refund";
  }
  if (!k && rawSigned.trim().startsWith("+")) {
    return "receipt";
  }
  return "expense";
}

function stripFormulaPrefix(text: string): string {
  const trimmed = text.trim();
  if (
    /^'(?:[\s\u0000-\u0020\uFEFF\u200B-\u200F]*[=+@|-]|[\t\r\n])/.test(trimmed)
  ) {
    return trimmed.slice(1).trim();
  }
  return trimmed;
}

const ARABIC_TO_CANONICAL = new Map<string, string[]>();
for (const [canonical, arLabel] of Object.entries(CATEGORY_ARABIC)) {
  const key = normalizeArabicKey(arLabel);
  const existing = ARABIC_TO_CANONICAL.get(key);
  if (existing) {
    existing.push(canonical);
  } else {
    ARABIC_TO_CANONICAL.set(key, [canonical]);
  }
}

const HEADER_ALIASES: Record<
  "date" | "description" | "category" | "amount" | "kind" | "signedAmount" | "notes",
  string[]
> = {
  date: ["date", "التاريخ"],
  description: ["description", "الوصف", "desc"],
  category: ["category", "الفئة"],
  amount: ["amount", "المبلغ"],
  kind: ["kind", "type", "نوع القيد", "نوع العملية"],
  signedAmount: ["signed amount", "المبلغ بالإشارة"],
  notes: ["notes", "note", "ملاحظات"],
};

export function CsvImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (count: number) => void;
}) {
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const w = (en: string, arabic: string) => (ar ? arabic : en);

  const [fileName, setFileName] = useState("");
  const [rawCsv, setRawCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const batchPrefix = useRef("");

  const activeCategories = useMemo(
    () =>
      (overview?.categories ?? [])
        .filter((c) => !c.archived)
        .map((c) => c.name),
    [overview?.categories],
  );

  const defaultCategory = useMemo(() => {
    if (activeCategories.includes("Not Settled")) return "Not Settled";
    return activeCategories[0] ?? "Not Settled";
  }, [activeCategories]);

  const parsed = useMemo(() => {
    if (!rawCsv) return null;
    const rows = parseCsvRows(rawCsv);
    if (rows.length < 2) {
      return {
        valid: [] as ExpenseDraft[],
        skipped: 0,
        headerError: ar
          ? "ملف CSV لازم يحتوي على صف عناوين ومعاملة واحدة على الأقل."
          : "The CSV file must contain a header row and at least one entry.",
        errors: [] as string[],
      };
    }
    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const findCol = (aliases: string[]) =>
      headers.findIndex((h) => aliases.some((a) => a.toLowerCase() === h));

    const dateIdx = findCol(HEADER_ALIASES.date);
    const descIdx = findCol(HEADER_ALIASES.description);
    const catIdx = findCol(HEADER_ALIASES.category);
    const amtIdx = findCol(HEADER_ALIASES.amount);
    const kindIdx = findCol(HEADER_ALIASES.kind);
    const signedIdx = findCol(HEADER_ALIASES.signedAmount);
    const notesIdx = findCol(HEADER_ALIASES.notes);

    if (
      dateIdx === -1 ||
      descIdx === -1 ||
      (amtIdx === -1 && signedIdx === -1)
    ) {
      return {
        valid: [] as ExpenseDraft[],
        skipped: 0,
        headerError: ar
          ? "الأعمدة المطلوبة ناقصة: التاريخ، الوصف، والمبلغ."
          : "Missing required columns: Date, Description, and Amount.",
        errors: [] as string[],
      };
    }

    const resolveCat = (rawCat: string, kind: "expense" | "receipt" | "refund") => {
      const cleaned = stripFormulaPrefix(rawCat);
      if (!cleaned) return defaultCategory;
      const key = normalizeArabicKey(cleaned);
      if (kind === "receipt" && (key === "bank income" || key === "دخل بنكي")) {
        return "Bank income";
      }
      const exact = activeCategories.find((c) => c.toLowerCase() === cleaned.toLowerCase());
      if (exact) return exact;
      const candidates = ARABIC_TO_CANONICAL.get(key);
      if (candidates) {
        for (const canonical of candidates) {
          const matched = activeCategories.find(
            (c) => c.toLowerCase() === canonical.toLowerCase(),
          );
          if (matched) return matched;
        }
      }
      return defaultCategory;
    };

    const valid: ExpenseDraft[] = [];
    const errors: string[] = [];
    let skipped = 0;

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const date = normalizeDateCell(r[dateIdx] ?? "");
      const description = stripFormulaPrefix(r[descIdx] ?? "").slice(0, 500);
      const rawSigned = signedIdx >= 0 ? (r[signedIdx] ?? "") : "";
      const rawAmount = amtIdx >= 0 ? (r[amtIdx] ?? "") : "";
      const amount =
        normalizeAmountCell(rawAmount) ?? normalizeAmountCell(rawSigned);
      const kind = resolveKind(kindIdx >= 0 ? (r[kindIdx] ?? "") : "", rawSigned);
      const category = resolveCat(catIdx >= 0 ? (r[catIdx] ?? "") : "", kind);
      const notesRaw = notesIdx >= 0 ? stripFormulaPrefix(r[notesIdx] ?? "") : "";
      const notes = notesRaw ? notesRaw.slice(0, 1000) : undefined;

      if (!date || !description || !amount) {
        skipped++;
        if (errors.length < 5) {
          errors.push(
            ar
              ? `صف ${i + 1}: التاريخ أو الوصف أو المبلغ غير صالح`
              : `Row ${i + 1}: invalid date, description, or amount`,
          );
        }
        continue;
      }

      valid.push({
        date,
        amount,
        description,
        category,
        kind,
        ...(notes ? { notes } : {}),
      });
    }

    return { valid, skipped, headerError: "", errors };
  }, [rawCsv, activeCategories, defaultCategory, ar]);

  async function handleFileChange(file: File | undefined) {
    setError("");
    batchPrefix.current = "";
    if (!file) {
      setFileName("");
      setRawCsv("");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(w("CSV file must be 5 MB or smaller.", "حجم الملف لازم يكون أقل من ٥ ميجا."));
      return;
    }
    setFileName(file.name);
    setRawCsv(await file.text());
  }

  async function handleImport() {
    if (busy || !parsed || !parsed.valid.length || parsed.headerError) return;
    setBusy(true);
    setError("");
    batchPrefix.current ||= crypto.randomUUID();
    try {
      const items = parsed.valid;
      const chunkSize = 100;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const batchKey = `${batchPrefix.current}:${i / chunkSize}`;
        await mutate((ledger) =>
          bulkCreateTransactions(chunk, batchKey, ledger),
        );
      }
      onImported(items.length);
    } catch (err) {
      setError(
        localizeError(
          err,
          ar,
          w(
            "Could not import CSV entries. Check the file and try again.",
            "مقدرناش نستورد البيانات من الملف. راجع الملف وجرّب تاني.",
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={w("Import CSV", "استيراد CSV")}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="stack">
        <label className="field">
          {w("Choose CSV file", "اختار ملف CSV")}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
          <small>
            {w(
              "Supports Masareef English & Arabic CSV exports (Date, Description, Category, Amount, Kind, Notes).",
              "يدعم ملفات CSV المصدّرة من مصاريف بالعربي أو الإنجليزي.",
            )}
          </small>
        </label>

        {fileName && parsed && (
          <div className="stack">
            {parsed.headerError ? (
              <p className="error-message" role="alert">
                {parsed.headerError}
              </p>
            ) : (
              <>
                <p className="notice" role="status">
                  {w(
                    `Ready to import ${parsed.valid.length} entries` +
                      (parsed.skipped > 0
                        ? ` (${parsed.skipped} skipped).`
                        : "."),
                    `جاهز لاستيراد ${new Intl.NumberFormat("ar-EG").format(parsed.valid.length)} عملية` +
                      (parsed.skipped > 0
                        ? ` (تم تخطي ${new Intl.NumberFormat("ar-EG").format(parsed.skipped)}).`
                        : "."),
                  )}
                </p>
                {parsed.errors.length > 0 && (
                  <ul className="muted" style={{ paddingInlineStart: "1.1rem" }}>
                    {parsed.errors.map((msg) => (
                      <li key={msg}>{msg}</li>
                    ))}
                  </ul>
                )}
                {parsed.valid.length > 0 && (
                  <ul className="entries">
                    {parsed.valid.slice(0, 5).map((item, idx) => (
                      <li key={idx} className="entry-row">
                        <span className="entry-main">
                          <strong dir="auto">{item.description}</strong>
                          <small>
                            {categoryLabel(item.category, ar)} · {item.date}
                            {item.kind === "receipt"
                              ? ` · ${w("Income", "دخل")}`
                              : item.kind === "refund"
                                ? ` · ${w("Refund", "استرداد")}`
                                : ""}
                          </small>
                        </span>
                        <span
                          className={
                            "entry-amount" +
                            (item.kind === "receipt" || item.kind === "refund"
                              ? " incoming"
                              : "")
                          }
                        >
                          <Money
                            amount={item.amount}
                            currency={overview?.currency || "EGP"}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}

        <div className="row space-between">
          <button
            type="button"
            className="btn btn-subtle"
            disabled={busy}
            onClick={onClose}
          >
            {w("Cancel", "إلغاء")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              busy || !parsed || Boolean(parsed.headerError) || !parsed.valid.length
            }
            onClick={() => void handleImport()}
          >
            <Icon name="plus" size={16} />
            {busy
              ? w("Importing…", "بنستورد…")
              : w("Import entries", "استيراد العمليات")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
