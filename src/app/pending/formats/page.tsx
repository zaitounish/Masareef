"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  categoryLabel,
  PageHeading,
  SectionHeading,
  Dialog,
  displayDate,
  Icon,
  Money,
} from "@/components/ui/Daftar";
import { useWords } from "@/components/LedgerForm";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import {
  createBankFormat,
  deleteBankFormat,
  listBankFormats,
  updateBankFormat,
} from "@/lib/bank-formats";
import {
  isBankCurrency,
  previewBankFormat,
  validateBankPattern,
} from "@/lib/bank-format-parser";
import { EGYPTIAN_BANK_PRESETS } from "@/lib/bank-format-presets";
import type {
  BankFormatInput,
  BankFormatPreset,
  BankFormatView,
  BankDateOrder,
} from "@/lib/bank-format-types";
import { normalizeBankSender } from "@/lib/bank-sender";
import "../../account-plan.css";
import "./formats.css";

const slots = [
  "amount",
  "currency",
  "merchant",
  "date",
  "reference",
  "ignore",
] as const;
const samplePattern =
  "Card purchase of {currency} {amount} at {merchant} on {date}.";
const sampleMessage = "Card purchase of EGP 85.50 at Nile Books on 19/11/2026.";
const initial: BankFormatInput = {
  name: "",
  sender: "",
  pattern: "",
  direction: "expense",
  currency: null,
  defaultCategory: null,
  dateOrder: "auto",
};
type Preview = ReturnType<typeof previewBankFormat>;
type EditorDraft = {
  format: BankFormatView | null;
  preset?: BankFormatPreset;
};

function BankFormatEditor({
  format,
  preset,
  done,
  cancel,
}: {
  format: BankFormatView | null;
  preset?: BankFormatPreset;
  done: (saved: BankFormatView) => void;
  cancel: () => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { mutate, overview } = useStore();
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  const [fields, setFields] = useState<BankFormatInput>(
    format
      ? {
          name: format.name,
          sender: format.sender,
          pattern: format.pattern,
          direction: format.direction,
          currency: format.currency,
          defaultCategory: format.defaultCategory ?? null,
          dateOrder: format.dateOrder,
        }
      : preset
        ? { ...preset.format }
        : initial,
  );
  const [sample, setSample] = useState(preset ? preset.sampleMessage : "");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const patternRef = useRef<HTMLTextAreaElement>(null);
  const [originalContext] = useState(() =>
    overview
      ? { ownerId: overview.ownerId, currency: overview.currency }
      : null,
  );
  function edit<K extends keyof BankFormatInput>(
    key: K,
    value: BankFormatInput[K],
  ) {
    setFields((old) => ({ ...old, [key]: value }));
    setResult(null);
    setMessage("");
  }
  function applyPreset(chosen: BankFormatPreset) {
    setFields({ ...chosen.format });
    setSample(chosen.sampleMessage);
    setResult(null);
    setMessage("");
  }
  function insertSlot(name: string) {
    const input = patternRef.current;
    const start = input?.selectionStart ?? fields.pattern.length,
      end = input?.selectionEnd ?? start;
    const slot = "{" + name + "}";
    if (fields.pattern.length - (end - start) + slot.length > 500) return;
    edit(
      "pattern",
      fields.pattern.slice(0, start) + slot + fields.pattern.slice(end),
    );
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + slot.length, start + slot.length);
    });
  }
  function validInputs() {
    if (!fields.sender.trim() || !fields.name.trim()) {
      setMessage(
        w(
          "Enter a sender and a name for this format.",
          "اكتب اسم مرسل البنك واسم للصيغة.",
        ),
      );
      return false;
    }
    if (!normalizeBankSender(fields.sender)) {
      setMessage(
        w(
          "Use the exact sender name or phone number shown in Messages.",
          "اكتب اسم المرسل أو رقمه زي ما بيظهر في الرسائل.",
        ),
      );
      return false;
    }
    const template = validateBankPattern(fields.pattern);
    if (!template.ok) {
      const errors: Record<string, string> = {
        invalid_length: w(
          "Use a shorter template with some of the bank’s wording.",
          "اكتب صيغة أقصر فيها جزء من كلام البنك.",
        ),
        invalid_placeholder: w(
          "Use the field names listed under the template.",
          "استخدم أسماء الحقول المكتوبة تحت الصيغة.",
        ),
        duplicate_field: w(
          "Use each transaction field once. Use {ignore} for other variable text.",
          "استخدم كل حقل معاملة مرة واحدة. استخدم {ignore} للأجزاء المتغيرة التانية.",
        ),
        missing_amount: w(
          "Mark the transaction amount with {amount}.",
          "حدّد مبلغ العملية بـ {amount}.",
        ),
        weak_pattern: w(
          "Keep recognizable bank wording and place a separator between variable fields.",
          "سيب كلام مميز من رسالة البنك وافصل الحقول المتغيرة عن بعض.",
        ),
        sensitive_literal: w(
          "Replace personal numbers or codes in the template with a field such as {ignore}.",
          "بدّل الأرقام الشخصية أو الأكواد في الصيغة بحقل زي {ignore}.",
        ),
        too_many_fields: w(
          "Use fewer fields in this template.",
          "قلّل عدد الحقول في الصيغة دي.",
        ),
      };
      setMessage(
        errors[template.reason] ??
          w(
            "Check the template’s fields and wording.",
            "راجع حقول الصيغة وكلام الرسالة.",
          ),
      );
      return false;
    }
    if (fields.currency && !isBankCurrency(fields.currency)) {
      setMessage(
        w(
          "Use a three-letter currency code, for example EGP.",
          "اكتب عملة من ٣ حروف زي EGP.",
        ),
      );
      return false;
    }
    setMessage("");
    return true;
  }
  function preview() {
    if (!validInputs()) return;
    if (!sample.trim()) {
      setMessage(
        w(
          "Enter a sample alert to preview this template.",
          "اكتب مثال لرسالة عشان تجرّب الصيغة.",
        ),
      );
      return;
    }
    setResult(previewBankFormat(sample, fields.sender, undefined, fields));
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked.current || !overview || !validInputs()) return;
    if (
      !originalContext ||
      originalContext.ownerId !== overview.ownerId ||
      originalContext.currency !== overview.currency
    ) {
      setMessage(
        w(
          "Reopen this form to use the current ledger.",
          "افتح النموذج تاني عشان تستخدم الدفتر الحالي.",
        ),
      );
      return;
    }
    locked.current = true;
    setBusy(true);
    try {
      const input: BankFormatInput = {
        ...fields,
        name: fields.name.trim(),
        sender: fields.sender.trim(),
        pattern: fields.pattern.trim(),
        currency: fields.currency || null,
        defaultCategory: fields.defaultCategory || null,
      };
      const saved = await mutate((c) =>
        format
          ? updateBankFormat(format.id, input, c, format.updatedAt)
          : createBankFormat(input, c),
      );
      done(saved);
    } catch {
      setMessage(
        w(
          "Couldn’t save this format. Use a unique name for this sender. If another tab changed the format, cancel and reopen it.",
          "مقدرناش نحفظ الصيغة. اختار اسم مختلف للمرسل ده. لو الصيغة اتعدلت في تبويب تاني، اقفلها وافتحها من جديد.",
        ),
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="section" aria-labelledby="format-edit-title">
      <h2 id="format-edit-title">
        {format
          ? w("Edit format", "تعديل الصيغة")
          : w("New format", "صيغة جديدة")}
      </h2>
      {!format && (
        <div className="stack" style={{ marginBlock: "0.9rem" }}>
          <p className="muted">
            {w(
              "Start from an Egyptian bank preset or enter your own template:",
              "ابدأ من صيغة جاهزة لبنك مصري أو اكتب صيغتك بنفسك:",
            )}
          </p>
          <div
            className="preset-grid"
            role="group"
            aria-label={w("Egyptian bank presets", "صيغ جاهزة للبنوك المصرية")}
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fill, minmax(min(100%, 11rem), 1fr))",
              gap: "0.45rem",
            }}
          >
            {EGYPTIAN_BANK_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-subtle"
                onClick={() => applyPreset(p)}
              >
                {ar ? p.labelAr : p.labelEn}
              </button>
            ))}
          </div>
        </div>
      )}
      <form className="format-form stack" onSubmit={save} aria-busy={busy}>
        <fieldset className="stack" disabled={busy}>
          <div className="form-grid">
            <label className="field">
              {w("Bank sender", "مرسل البنك")}
              <input
                autoFocus
                required
                dir="auto"
                maxLength={64}
                value={fields.sender}
                onChange={(e) => edit("sender", e.target.value)}
              />
            </label>
            <label className="field">
              {w("Format name", "اسم الصيغة")}
              <input
                required
                dir="auto"
                maxLength={80}
                value={fields.name}
                placeholder={w("Card purchases", "مشتريات البطاقة")}
                onChange={(e) => edit("name", e.target.value)}
              />
            </label>
            <label className="field">
              {w("Money direction", "نوع المعاملة")}
              <select
                value={fields.direction}
                onChange={(e) =>
                  edit(
                    "direction",
                    e.target.value as BankFormatInput["direction"],
                  )
                }
              >
                <option value="expense">{w("Money out", "فلوس اتدفعت")}</option>
                <option value="income">{w("Money in", "فلوس اتقبضت")}</option>
              </select>
            </label>
            <label className="field">
              {w("Date order", "ترتيب التاريخ")}
              <select
                value={fields.dateOrder}
                onChange={(e) =>
                  edit("dateOrder", e.target.value as BankDateOrder)
                }
              >
                <option value="auto">
                  {w("Ask when ambiguous", "مراجعة التاريخ لو مش واضح")}
                </option>
                <option value="dmy">
                  {w("Day / month / year", "يوم / شهر / سنة")}
                </option>
                <option value="mdy">
                  {w("Month / day / year", "شهر / يوم / سنة")}
                </option>
                <option value="ymd">
                  {w("Year / month / day", "سنة / شهر / يوم")}
                </option>
              </select>
            </label>
            <label className="field">
              {w("Fixed currency (optional)", "عملة ثابتة (اختياري)")}
              <input
                dir="ltr"
                placeholder="EGP"
                maxLength={3}
                pattern="[A-Z]{3}"
                autoCapitalize="characters"
                value={fields.currency ?? ""}
                onChange={(e) =>
                  edit("currency", e.target.value.trim().toUpperCase() || null)
                }
              />
            </label>
            <label className="field">
              {w("Default category (optional)", "الفئة الافتراضية (اختياري)")}
              <select
                value={fields.defaultCategory ?? ""}
                onChange={(e) =>
                  edit("defaultCategory", e.target.value || null)
                }
              >
                <option value="">
                  {w(
                    "None (auto-learn from reviews)",
                    "بدون (تتعلّم من المراجعة)",
                  )}
                </option>
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {categoryLabel(c.name, ar)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            {w("Message template", "صيغة الرسالة")}
            <textarea
              ref={patternRef}
              required
              maxLength={500}
              rows={4}
              dir="auto"
              spellCheck={false}
              value={fields.pattern}
              placeholder={samplePattern}
              onChange={(e) => edit("pattern", e.target.value)}
            />
          </label>
          <p className="muted">
            {w(
              "Keep the bank’s fixed words and punctuation. Replace changing values with fields. Use {ignore} for a card ending or an available balance.",
              "سيب كلام البنك الثابت وعلامات الترقيم. بدّل القيم المتغيرة بالحقول. استخدم {ignore} لآخر أرقام البطاقة أو الرصيد المتاح.",
            )}
          </p>
          <div
            className="format-slots"
            role="group"
            aria-label={w("Insert a field", "إدراج حقل")}
          >
            {slots.map((slot) => (
              <button
                type="button"
                key={slot}
                onClick={() => insertSlot(slot)}
                dir="ltr"
              >
                {"{" + slot + "}"}
              </button>
            ))}
          </div>
          <details className="format-example">
            <summary>{w("See a worked example", "شوف مثال")}</summary>
            <p dir={ar ? "rtl" : "ltr"}>
              {ar
                ? "تم خصم {amount} {currency} لدى {merchant} بتاريخ {date}."
                : samplePattern}
            </p>
            <p dir={ar ? "rtl" : "ltr"}>
              {ar
                ? "تم خصم 85.50 جنيه لدى مكتبة النيل بتاريخ 19/11/2026."
                : sampleMessage}
            </p>
          </details>
          <label className="field">
            {w("Sample message for preview", "رسالة تجريبية للمعاينة")}
            <textarea
              rows={3}
              dir="auto"
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              value={sample}
              onChange={(e) => {
                setSample(e.target.value);
                setResult(null);
                setMessage("");
              }}
            />
          </label>
          <div>
            <button type="button" className="btn" onClick={preview}>
              {w("Preview match", "جرّب الصيغة")}
            </button>
          </div>
          {result && (
            <div className="notice" role="status">
              {result.ok ? (
                <>
                  <strong>{w("Matched", "الصيغة مطابقة")}</strong>
                  <p>
                    {result.alert.amount !== null && result.alert.currency ? (
                      <Money
                        amount={result.alert.amount}
                        currency={result.alert.currency}
                      />
                    ) : (
                      w(
                        "Amount or currency needs review",
                        "المبلغ أو العملة محتاج مراجعة",
                      )
                    )}{" "}
                    ·{" "}
                    <bdi>
                      {result.alert.description ??
                        w("Description needed", "محتاج وصف")}
                    </bdi>{" "}
                    ·{" "}
                    <bdi>
                      {result.alert.date
                        ? displayDate(result.alert.date, ar, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : w("Date needed", "محتاج تاريخ")}
                    </bdi>
                  </p>
                </>
              ) : result.reason === "verification" ? (
                w(
                  "Verification codes are ignored.",
                  "أكواد التحقق بيتم تجاهلها.",
                )
              ) : result.reason === "not_transaction" ? (
                w(
                  "Declined, pending or promotional messages are ignored.",
                  "رسائل الرفض أو المعلقة أو العروض بيتم تجاهلها.",
                )
              ) : (
                w(
                  "The sample did not match. Check the fixed text, spacing and fields.",
                  "المثال مش مطابق. راجع الكلام الثابت والمسافات والحقول.",
                )
              )}
            </div>
          )}
          {message && (
            <p className="notice" role="alert">
              {message}
            </p>
          )}
          <div className="row">
            <button className="btn btn-primary" type="submit">
              {busy ? w("Saving…", "بنحفظ…") : w("Save format", "احفظ الصيغة")}
            </button>
            <button className="text-action" type="button" onClick={cancel}>
              {w("Cancel", "إلغاء")}
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

export default function BankFormatsPage() {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { userId, overview, mutate, revision } = useStore();
  const [formats, setFormats] = useState<BankFormatView[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState<EditorDraft | undefined>(undefined);
  const [remove, setRemove] = useState<BankFormatView | null>(null);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState("");
  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    listBankFormats(userId)
      .then((items) => {
        if (active) {
          setFormats(items);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [userId, attempt, revision]);
  const groups = new Map<string, BankFormatView[]>();
  for (const f of formats ?? []) {
    const list = groups.get(f.sender) ?? [];
    list.push(f);
    groups.set(f.sender, list);
  }
  function saved(f: BankFormatView) {
    setFormats((old) =>
      [...(old ?? []).filter((item) => item.id !== f.id), f].sort(
        (a, b) =>
          a.sender.localeCompare(b.sender) || a.name.localeCompare(b.name),
      ),
    );
    setNotice(w("Format saved.", "الصيغة اتحفظت."));
    setEditor(undefined);
    refresh();
  }
  async function confirmRemove() {
    if (!remove || removing) return;
    setRemoving(true);
    setNotice("");
    try {
      await mutate((ledger) =>
        deleteBankFormat(remove.id, ledger, remove.updatedAt),
      );
      setFormats((old) => old?.filter((f) => f.id !== remove.id) ?? []);
      setNotice(w("Format removed.", "الصيغة اتحذفت."));
      setRemove(null);
      refresh();
    } catch {
      setNotice(
        w(
          "Couldn’t confirm the removal. Check the latest version before trying again.",
          "مقدرناش نأكد الحذف. راجع آخر نسخة قبل ما تحاول تاني.",
        ),
      );
      setRemove(null);
      refresh();
    } finally {
      setRemoving(false);
    }
  }
  return (
    <main className="page bank-formats">
      <Link className="text-link" href="/pending">
        {w("Back to Pending", "ارجع للمراجعة")}
      </Link>
      <PageHeading
        title={w("Bank formats", "صيغ رسائل البنوك")}
        detail={w(
          "Save the wording each bank uses for purchases, deposits and other alerts.",
          "احفظ صيغة الرسائل اللي بيستخدمها كل بنك للمشتريات والإيداعات والعمليات التانية.",
        )}
        action={
          editor === undefined && (
            <button
              className="btn btn-primary"
              disabled={!overview}
              onClick={() => {
                setNotice("");
                setEditor({ format: null });
              }}
            >
              <Icon name="plus" />
              {w("Add format", "إضافة صيغة")}
            </button>
          )
        }
      />
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {editor !== undefined ? (
        <BankFormatEditor
          key={editor.format?.id ?? editor.preset?.id ?? "new"}
          format={editor.format}
          preset={editor.preset}
          done={saved}
          cancel={() => setEditor(undefined)}
        />
      ) : (
        <>
          <section className="section">
            <SectionHeading
              title={w("Egyptian bank presets", "صيغ جاهزة للبنوك المصرية")}
            />
            <p className="muted" style={{ marginBottom: "0.75rem" }}>
              {w(
                "Pick a bank to pre-fill its SMS template and sample message.",
                "اختار بنك عشان تملى صيغة الرسالة والمثال بتلقائية.",
              )}
            </p>
            <div
              className="preset-grid"
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fill, minmax(min(100%, 11rem), 1fr))",
                gap: "0.45rem",
              }}
            >
              {EGYPTIAN_BANK_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="btn btn-subtle"
                  disabled={!overview}
                  onClick={() => {
                    setNotice("");
                    setEditor({ format: null, preset: p });
                  }}
                >
                  {ar ? p.labelAr : p.labelEn}
                </button>
              ))}
            </div>
          </section>
          {error ? (
            <p className="notice">
              {w(
                "Your bank formats could not be loaded.",
                "مقدرناش نحمّل صيغ البنوك.",
              )}{" "}
              <button className="text-action" onClick={refresh}>
                {w("Retry", "حاول تاني")}
              </button>
            </p>
          ) : !formats ? (
            <p role="status" className="muted">
              {w("Loading formats…", "بنحمّل الصيغ…")}
            </p>
          ) : formats.length === 0 ? (
            <section className="section">
              <SectionHeading
                title={w("No custom formats yet", "لسه مفيش صيغ خاصة")}
              />
              <p>
                {w(
                  "Common messages are recognized automatically. Add a format when your bank uses different wording. A bank sender can have more than one format.",
                  "الصيغ الشائعة بتتقري تلقائي. ضيف صيغة لو بنكك بيستخدم كلام مختلف. تقدر تحفظ أكتر من صيغة لنفس مرسل البنك.",
                )}
              </p>
            </section>
          ) : (
            [...groups].map(([sender, items]) => (
              <section className="section" key={sender}>
                <SectionHeading title={sender} />
                <ul className="format-list">
                  {items.map((f) => (
                    <li key={f.id}>
                      <div>
                        <strong dir="auto">{f.name}</strong>
                        <small>
                          {f.direction === "expense"
                            ? w("Money out", "فلوس اتدفعت")
                            : w("Money in", "فلوس اتقبضت")}
                          {f.currency ? " · " + f.currency : ""}
                          {f.defaultCategory
                            ? " · " + categoryLabel(f.defaultCategory, ar)
                            : ""}
                        </small>
                      </div>
                      <div className="row">
                        <button
                          className="text-action"
                          onClick={() => {
                            setEditor({ format: f });
                            setNotice("");
                          }}
                        >
                          {w("Edit", "تعديل")}
                        </button>
                        <button
                          className="text-action"
                          onClick={() => setRemove(f)}
                        >
                          {w("Remove", "حذف")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
      {remove && (
        <Dialog
          title={w("Remove this format?", "تحذف الصيغة دي؟")}
          onClose={() => {
            if (!removing) setRemove(null);
          }}
        >
          <p>
            <strong>{remove.name}</strong> · <bdi>{remove.sender}</bdi>
          </p>
          <p className="muted">
            {w(
              "Future messages will use the other matching formats and the built-in reader.",
              "الرسائل الجاية هتستخدم الصيغ التانية المطابقة والقارئ الأساسي.",
            )}
          </p>
          <div className="row">
            <button
              className="btn btn-danger"
              onClick={confirmRemove}
              disabled={removing}
            >
              {w("Remove format", "احذف الصيغة")}
            </button>
            <button
              className="text-action"
              disabled={removing}
              onClick={() => setRemove(null)}
            >
              {w("Keep format", "احتفظ بالصيغة")}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
