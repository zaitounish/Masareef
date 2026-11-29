import {
  ambiguousBankDirection,
  bankMessageRejection,
  normalizeBankText,
  parseBankDate,
  parseBankDecimal,
  parsedBankCurrency,
  parseBankSms,
  safeBankMerchant,
  safeBankReference,
  type ParsedBankAlert,
} from "./bank-parser";
import { normalizeBankSender } from "./bank-sender";
import type { BankDateOrder, BankFormatInput } from "./bank-format-types";

type Rule = Pick<
  BankFormatInput,
  "pattern" | "direction" | "currency" | "sender"
> & { dateOrder?: BankDateOrder };
type Field =
  | "amount"
  | "currency"
  | "merchant"
  | "date"
  | "reference"
  | "ignore";
type Part = { literal: string } | { field: Field };
type Reason =
  | "invalid_length"
  | "invalid_placeholder"
  | "duplicate_field"
  | "missing_amount"
  | "weak_pattern"
  | "sensitive_literal"
  | "too_many_fields";
type PatternResult =
  | { ok: true; parts: Part[] }
  | { ok: false; reason: Reason };
type Preview =
  | { ok: true; alert: ParsedBankAlert }
  | {
      ok: false;
      reason:
        | "no_match"
        | "invalid_pattern"
        | "invalid_message"
        | "verification"
        | "not_transaction";
    };
type IntakeResult = ReturnType<typeof parseBankSms>;
const fields = new Set<Field>([
  "amount",
  "currency",
  "merchant",
  "date",
  "reference",
  "ignore",
]);
const captureLimit: Record<Field, number> = {
  amount: 26,
  currency: 24,
  merchant: 160,
  date: 42,
  reference: 64,
  ignore: 4096,
};
const empty: ParsedBankAlert = {
  direction: null,
  amount: null,
  currency: null,
  date: null,
  description: null,
  reference: null,
};
const dateOrders = new Set(["auto", "dmy", "mdy", "ymd"]);
const normalize = (value: string) =>
  normalizeBankText(value).replace(/\s+/gu, " ");
// Keep UTF-16 offsets into the normalized original so output retains the merchant's casing.
const fold = (value: string) =>
  value.replace(/\p{Lu}/gu, (ch) => {
    const lower = ch.toLowerCase();
    return lower.length === ch.length ? lower : ch;
  });

const privateLiteral =
  /(?:\d[\s().*#_-]*){4,}|https?:\/\/|www\.|[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}|\b[A-Z]{2}\d{2}(?:[ -]*[A-Z\d]){10,31}\b/iu;
const accountLabel =
  /(?:\b(?:iban|card|acct|account|a\/c|phone|mobile)(?:\s+(?:number|no\.?|ending|ends|digits|last four|suffix|ending in|number ending in))?|\b(?:ends? in|ending(?: in)?|last (?:four|4)(?: digits)?)|رقم\s*(?:البطاق[هة]|الحساب|الهاتف|الموبايل)|(?:البطاق[هة]|الحساب)\s*(?:المنتهي[هة]?|رقم)(?:\s*ب(?:رقم)?)?)\s*[:#=*.-]*\s*$/iu;
const balanceLabel =
  /(?:\b(?:balance|bal|limit|available credit|remaining (?:funds|credit)|commission|fees?|cashback earned|exchange rate)|الرصيد(?: المتاح)?|رصيد[ك]?|المتاح|حد الائتمان|رسوم|عمولة|سعر الصرف)(?:\s+(?:is|of|now|available|remaining|الحالي|المتبقي|المتاح)){0,3}\s*[:#=. -]*$/iu;
const otherNumberLabel =
  /(?:\b(?:ref(?:erence)?(?:\s+(?:number|no\.?|code|id))?|(?:terminal|merchant|invoice|receipt|transaction|authorization)\s+(?:no\.?|number|code|id)|trace (?:no\.?|number|id)|date|time|cvv|cvc|pin)|(?:رقم (?:المرجع|العملية|الفاتورة|الايصال)|الرقم المرجعي|الساعة|التوقيت))\s*[:#=. -]*$/iu;

function beforeField(text: string) {
  const label = text.trimEnd().replace(/[\s:()=#]+$/u, "");
  const pair = label.match(/[\p{L}.$€£]+ [\p{L}.$€£]+$/u)?.[0];
  const last = label.match(/[\p{L}.$€£]+$/u)?.[0];
  const unit =
    pair && parsedBankCurrency(pair)
      ? pair
      : last && (currencyValue(last) || ["$", "£", "دولار"].includes(last))
        ? last
        : null;
  return unit
    ? label.slice(0, -unit.length).replace(/[\s:()=#]+$/u, "")
    : label;
}
const feeVerbInPattern =
  /\b(?:charged|debited|deducted)\b|(?:تم\s+(?:خصم|تحصيل|استقطاع))/iu;
function sensitiveField(
  field: Field,
  prefix: string,
  isStandaloneFee = false,
  fullLiterals = prefix,
) {
  if (field === "ignore") return false;
  const label = beforeField(prefix.slice(-140));
  if (accountLabel.test(label)) return true;
  if (field !== "amount") return false;
  if (otherNumberLabel.test(label)) return true;
  if (!balanceLabel.test(label)) return false;
  if (
    isStandaloneFee &&
    /\b(?:fees?|commission)\b|رسوم|عمول[هة]/iu.test(label) &&
    feeVerbInPattern.test(fullLiterals)
  )
    return false;
  return true;
}

function compile(pattern: string): PatternResult {
  if (typeof pattern !== "string" || pattern.length > 500 || !pattern.trim())
    return { ok: false, reason: "invalid_length" };
  const source = normalize(pattern).trim();
  if (source.length > 500) return { ok: false, reason: "invalid_length" };
  const parts: Part[] = [];
  const seen = new Set<Field>();
  let count = 0;
  // Patterns are read as text; literal punctuation has no regular-expression meaning.
  for (const token of source.matchAll(/\{([^{}]*)\}|[^{}]+|[{}]/g)) {
    if (token[1] === undefined) {
      if (token[0] === "{" || token[0] === "}")
        return { ok: false, reason: "invalid_placeholder" };
      if (
        privateLiteral.test(token[0]) ||
        [...token[0].matchAll(/\d+/g)].some((m) =>
          accountLabel.test(token[0].slice(0, m.index)),
        )
      )
        return { ok: false, reason: "sensitive_literal" };
      parts.push({ literal: fold(token[0]) });
      continue;
    }
    const field = token[1] as Field;
    if (!fields.has(field)) return { ok: false, reason: "invalid_placeholder" };
    if (++count > 8) return { ok: false, reason: "too_many_fields" };
    if (field !== "ignore" && seen.has(field))
      return { ok: false, reason: "duplicate_field" };
    seen.add(field);
    parts.push({ field });
  }
  if (!seen.has("amount")) return { ok: false, reason: "missing_amount" };
  const literals = parts
    .map((p) => ("literal" in p ? p.literal : " "))
    .join("");
  if (bankMessageRejection(literals) === "verification")
    return { ok: false, reason: "sensitive_literal" };
  const words = (literals.match(/\p{L}+/gu) ?? []).filter(
    (w) => !parsedBankCurrency(w),
  );
  if (words.join("").length < 6 || !words.some((w) => w.length >= 3))
    return { ok: false, reason: "weak_pattern" };
  let previous: Field | null = null,
    separator = "",
    context = "";
  for (const part of parts) {
    if ("literal" in part) {
      separator = part.literal;
      context += separator;
      continue;
    }
    const field = part.field;
    if (
      previous &&
      !separator.trim() &&
      (field === "ignore" || field === "merchant") &&
      (previous === "ignore" || previous === "merchant")
    )
      return { ok: false, reason: "weak_pattern" };
    if (sensitiveField(field, context, !seen.has("ignore") && count <= 4, literals))
      return { ok: false, reason: "sensitive_literal" };
    if (field !== "currency") context = "";
    previous = field;
    separator = "";
  }
  return { ok: true, parts };
}

export function validateBankPattern(
  pattern: string,
): { ok: true } | { ok: false; reason: Reason } {
  const result = compile(pattern);
  return result.ok ? { ok: true } : result;
}

function dateValue(value: string, order: BankDateOrder) {
  const numeric = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})$/.exec(value);
  if (!numeric) return parseBankDate(value);
  if (order === "auto") return parseBankDate(value.replaceAll(".", "/"));
  const a = numeric[1],
    b = numeric[3],
    c = numeric[4];
  const [year, month, day] =
    order === "dmy" ? [c, b, a] : order === "mdy" ? [c, a, b] : [a, b, c];
  if (!/^(?:\d{2}|\d{4})$/.test(year) || day.length > 2 || month.length > 2)
    return null;
  const fullYear =
    year.length === 2 ? (Number(year) >= 70 ? "19" : "20") + year : year;
  return parseBankDate(
    fullYear + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0"),
  );
}

const knownCurrency = new Set<string>(
  typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("currency")
    : [
        "EGP",
        "USD",
        "EUR",
        "GBP",
        "SAR",
        "AED",
        "KWD",
        "QAR",
        "JOD",
        "BHD",
        "OMR",
        "CAD",
        "AUD",
        "CHF",
      ],
);
export function isBankCurrency(code: string) {
  return knownCurrency.has(code);
}

function currencyValue(value: string) {
  const code = parsedBankCurrency(value) ?? value.toUpperCase();
  return isBankCurrency(code) ? code : null;
}
const conflictingCurrency = Symbol("conflicting currency labels");
function literalCurrency(parts: Part[]) {
  const i = parts.findIndex((p) => "field" in p && p.field === "amount");
  const before = parts[i - 1],
    after = parts[i + 1];
  const leftText =
    before && "literal" in before
      ? before.literal.trimEnd().replace(/[\s:()=#]+$/u, "")
      : "";
  const rightText =
    after && "literal" in after
      ? after.literal.trimStart().replace(/^[\s:()=#]+/u, "")
      : "";
  const leftPair = leftText.match(/[\p{L}.$€£]+ [\p{L}.$€£]+$/u)?.[0];
  const leftSingle = leftText.match(/[\p{L}.$€£]+$/u)?.[0];
  const rightPair = rightText.match(/^[\p{L}.$€£]+ [\p{L}.$€£]+/u)?.[0];
  const rightSingle = rightText.match(/^[\p{L}.$€£]+/u)?.[0];
  // Ordinary words such as "all" and "try" can also be ISO codes. A free-text
  // literal needs an explicit currency label; other codes can use the currency field.
  const a =
    (leftPair && parsedBankCurrency(leftPair)) ||
    (leftSingle ? parsedBankCurrency(leftSingle) : null);
  const b =
    (rightPair && parsedBankCurrency(rightPair)) ||
    (rightSingle ? parsedBankCurrency(rightSingle) : null);
  return a && b && a !== b ? conflictingCurrency : (a ?? b);
}

function capture(
  field: Field,
  value: string,
  rule: Rule,
  prior: ParsedBankAlert,
): ParsedBankAlert | null {
  if (field === "ignore") return prior;
  if (value.trim() !== value) return null;
  switch (field) {
    case "amount":
      return /^\d+(?:[,.]\d+)*$/.test(value)
        ? { ...prior, amount: parseBankDecimal(value) }
        : null;
    case "currency": {
      if (!/^(?:[\p{L}. $€£]{1,22})$/u.test(value)) return null;
      const unit = currencyValue(value);
      return {
        ...prior,
        currency:
          unit && (!rule.currency || unit === rule.currency) ? unit : null,
      };
    }
    case "date":
      if (
        !/^(?:\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}|(?:\d{1,2}[- ][\p{L}]+|[\p{L}]+[- ]\d{1,2}),?[- ]\d{2,4})$/u.test(
          value,
        )
      )
        return null;
      return { ...prior, date: dateValue(value, rule.dateOrder ?? "auto") };
    case "reference":
      if (!/^[\p{L}\d*-]+$/u.test(value)) return null;
      return { ...prior, reference: safeBankReference(value) };
    case "merchant": {
      const includesPrivateClause =
        /[;|]|\b(?:iban|card ending|account (?:number|no)|available bal(?:ance)?|balance|ref(?:erence)?\s*[:#]|transaction id)\b|(?:الرصيد|رقم الحساب|رقم البطاق[هة]|الرقم المرجعي)/iu.test(
          value,
        );
      return {
        ...prior,
        description: includesPrivateClause ? null : safeBankMerchant(value),
      };
    }
  }
}

function common(a: ParsedBankAlert, b: ParsedBankAlert): ParsedBankAlert {
  return {
    direction: a.direction === b.direction ? a.direction : null,
    amount: a.amount === b.amount ? a.amount : null,
    currency: a.currency === b.currency ? a.currency : null,
    date: a.date === b.date ? a.date : null,
    description: a.description === b.description ? a.description : null,
    reference: a.reference === b.reference ? a.reference : null,
  };
}
function addState(
  states: Map<number, ParsedBankAlert>,
  end: number,
  next: ParsedBankAlert,
) {
  const old = states.get(end);
  states.set(end, old ? common(old, next) : next);
}

// Each offset is visited once per part. Alternatives that reach the same offset
// retain only their agreed fields. A hard work limit also covers repeated punctuation.
const exhausted = Symbol("format work limit");
function firstPosition(positions: number[], lower: number) {
  let left = 0,
    right = positions.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (positions[middle] < lower) left = middle + 1;
    else right = middle;
  }
  return left;
}
function match(
  rule: Rule,
  parts: Part[],
  original: string,
  folded: string,
  receivedAt: string | Date | undefined,
) {
  const has = (field: Field) =>
    parts.some((p) => "field" in p && p.field === field);
  const implied = literalCurrency(parts),
    fixed = rule.currency ? currencyValue(rule.currency) : null;
  const hasCurrency = has("currency");
  const isStandaloneFee =
    !has("ignore") && parts.filter((p) => "field" in p).length <= 4;
  const fullLiterals = parts
    .map((p) => ("literal" in p ? p.literal : " "))
    .join("");
  const baseCurrency =
    implied === conflictingCurrency || (implied && fixed && implied !== fixed)
      ? null
      : (implied ?? fixed);
  let states = new Map<number, ParsedBankAlert>([
    [
      0,
      {
        ...empty,
        direction: rule.direction,
        currency: hasCurrency ? null : baseCurrency,
        date: !has("date") ? parseBankDate("", receivedAt) : null,
      },
    ],
  ]);
  let work = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i],
      next = parts[i + 1],
      result = new Map<number, ParsedBankAlert>();
    const delimiter =
      "field" in part && next && "literal" in next ? next.literal : null;
    const positions: number[] = [];
    if (delimiter) {
      for (
        let position = folded.indexOf(delimiter);
        position !== -1;
        position = folded.indexOf(delimiter, position + 1)
      )
        positions.push(position);
    }
    for (const [start, values] of states) {
      if ("literal" in part) {
        if (folded.startsWith(part.literal, start))
          addState(result, start + part.literal.length, values);
        continue;
      }
      // An ignored part may have contained a label such as "available balance" or "card ending".
      const privateContext = sensitiveField(
        part.field,
        original.slice(Math.max(0, start - 140), start),
        isStandaloneFee,
        fullLiterals,
      );
      if (privateContext && part.field === "amount") continue;
      const max = Math.min(original.length, start + captureLimit[part.field]);
      let cursor = delimiter ? firstPosition(positions, start + 1) : 0;
      let end = next
        ? delimiter
          ? (positions[cursor] ?? -1)
          : start + 1
        : original.length;
      while (end > start && end <= max) {
        if (++work > 8000) return exhausted;
        const valuesAtEnd =
          part.field === "ignore"
            ? values
            : capture(part.field, original.slice(start, end), rule, values);
        if (valuesAtEnd) {
          let safe = valuesAtEnd;
          if (privateContext && part.field === "reference")
            safe = { ...safe, reference: null };
          if (privateContext && part.field === "merchant")
            safe = { ...safe, description: null };
          addState(result, end, safe);
        }
        if (!next) break;
        end = delimiter ? (positions[++cursor] ?? -1) : end + 1;
      }
    }
    if (!result.size) return null;
    states = result;
  }
  const matched = states.get(original.length);
  if (matched && hasCurrency && implied && matched.currency !== implied)
    return { ...matched, currency: null };
  return matched ?? null;
}

function verifiedRule(rule: Rule, sender: string) {
  return (
    rule &&
    typeof rule.sender === "string" &&
    normalizeBankSender(rule.sender) === sender &&
    (rule.direction === "expense" || rule.direction === "income") &&
    dateOrders.has(rule.dateOrder ?? "auto") &&
    (rule.currency == null ||
      (typeof rule.currency === "string" &&
        currencyValue(rule.currency) === rule.currency))
  );
}

function checkedDirection(
  alert: ParsedBankAlert,
  text: string,
  generic: IntakeResult,
): ParsedBankAlert {
  if (
    ambiguousBankDirection(text) ||
    (generic.ok &&
      generic.alert.direction &&
      generic.alert.direction !== alert.direction)
  )
    return { ...alert, direction: null };
  return alert;
}

export function previewBankFormat(
  text: string,
  sender: string | undefined,
  receivedAt: string | Date | undefined,
  rule: Rule,
): Preview {
  const rejected = bankMessageRejection(text);
  if (rejected) return { ok: false, reason: rejected };
  const identity =
    typeof sender === "string" ? normalizeBankSender(sender) : null;
  if (!identity || !verifiedRule(rule, identity))
    return { ok: false, reason: "no_match" };
  const pattern = compile(rule.pattern);
  if (!pattern.ok) return { ok: false, reason: "invalid_pattern" };
  const original = normalize(text).trim();
  if (!original || original.length > 4096)
    return { ok: false, reason: "invalid_message" };
  const result = match(
    rule,
    pattern.parts,
    original,
    fold(original),
    receivedAt,
  );
  return result && result !== exhausted
    ? {
        ok: true,
        alert: checkedDirection(
          result,
          original,
          parseBankSms(text, sender, receivedAt),
        ),
      }
    : { ok: false, reason: "no_match" };
}

export function parseBankSmsWithFormats(
  text: string,
  sender: string | undefined,
  receivedAt: string | Date | undefined,
  formats: readonly Rule[],
): IntakeResult {
  const rejected = bankMessageRejection(text);
  if (rejected) return { ok: false, reason: rejected };
  const identity =
    typeof sender === "string" ? normalizeBankSender(sender) : null;
  if (!identity || !formats.length)
    return parseBankSms(text, sender, receivedAt);
  const original = normalize(text).trim(),
    folded = fold(original);
  if (!original || original.length > 4096)
    return { ok: false, reason: "invalid_message" };
  let agreed: ParsedBankAlert | null = null,
    overBudget = false;
  for (const rule of formats) {
    if (!verifiedRule(rule, identity)) continue;
    const pattern = compile(rule.pattern);
    if (!pattern.ok) continue;
    const result = match(rule, pattern.parts, original, folded, receivedAt);
    if (result === exhausted) {
      overBudget = true;
      continue;
    }
    if (result) agreed = agreed ? common(agreed, result) : result;
  }
  const generic = parseBankSms(text, sender, receivedAt);
  return agreed
    ? {
        ok: true,
        alert: overBudget
          ? { ...empty }
          : checkedDirection(agreed, original, generic),
      }
    : generic;
}
