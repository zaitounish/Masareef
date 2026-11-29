import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { validateBankPattern, previewBankFormat, parseBankSmsWithFormats } =
  load("../src/lib/bank-format-parser.ts");
const rule = (pattern, options = {}) => ({
  sender: "Nile Bank",
  pattern,
  direction: "expense",
  dateOrder: "auto",
  currency: null,
  ...options,
});
const parse = (message, formats, sender = "Nile Bank", receivedAt) =>
  parseBankSmsWithFormats(message, sender, receivedAt, formats);
const preview = (message, format, sender = "Nile Bank", receivedAt) =>
  previewBankFormat(message, sender, receivedAt, format);

test("format validation checks the complete template before it can be stored", () => {
  for (const [pattern, reason] of [
    ["", "invalid_length"],
    ["A".repeat(501), "invalid_length"],
    ["Transfer {amount", "invalid_placeholder"],
    ["Transfer {{amount}}", "invalid_placeholder"],
    ["Transfer {fee} {amount}", "invalid_placeholder"],
    ["Transfer {amount} {amount}", "duplicate_field"],
    ["Transfer {ignore}", "missing_amount"],
    ["{amount} {currency}", "weak_pattern"],
    ["EGP {amount}", "weak_pattern"],
    ["Retail voucher {merchant} {ignore} from {amount}", "weak_pattern"],
    ["Retail voucher {amount}" + ";{ignore}".repeat(8), "too_many_fields"],
    ["Private account 4000 1234 for {amount}", "sensitive_literal"],
    ["قيمة الحركة على البطاقة ٤٣٢١ {amount}", "sensitive_literal"],
    [
      "Bank card ending {reference}. Cash movement {amount}",
      "sensitive_literal",
    ],
    [
      "Transfer complete. Account balance {currency}{amount}",
      "sensitive_literal",
    ],
    ["Receipt for jane@example.invalid total {amount}", "sensitive_literal"],
    ["Your verification code for retail: {amount}", "sensitive_literal"],
  ])
    assert.deepEqual(
      validateBankPattern(pattern),
      { ok: false, reason },
      pattern,
    );
  assert.deepEqual(
    validateBankPattern(
      "Card ending {ignore} | Shop {merchant} | Total {currency}{amount} | receipt {ignore}",
    ),
    { ok: true },
  );
});

test("bank-specific terms can be matched with exact sender, literal punctuation and the complete message", () => {
  const r = rule(
    "RETAIL [OK]+. Card ending {ignore}; total {currency}{amount}; outlet {merchant}; ref {reference}; date {date}.",
    { dateOrder: "dmy" },
  );
  const msg =
    "Retail [ok]+. Card ending 1122; total EGP640.70; outlet Oasis Books; ref D13870; date 04/05/2026.";
  assert.deepEqual(preview(msg, r, "nile  bank"), {
    ok: true,
    alert: {
      direction: "expense",
      amount: 640.7,
      currency: "EGP",
      description: "Oasis Books",
      reference: "D13870",
      date: "2026-05-04",
    },
  });
  for (const changed of [
    msg.replace("[ok]+.", "ok"),
    "Header " + msg,
    msg + " trailing",
  ])
    assert.equal(preview(changed, r).reason, "no_match");
  assert.equal(preview(msg, r, "Nile Bank Offers").reason, "no_match");
  assert.equal(parse(msg, [r], "Other Bank").ok, false);
  assert.equal(
    parseBankSmsWithFormats(msg, undefined, undefined, [r]).ok,
    false,
  );
  const income = rule("إشعار تسوية بقيمة {amount} جنيه لدى {merchant}", {
    direction: "income",
    currency: "EGP",
  });
  const alert = preview(
    "إشعار تسوية بقيمة ١٬٢٤٠٫٩٥ جنيه لدى مكتبة النيل",
    income,
  ).alert;
  assert.equal(alert.amount, 1240.95);
  assert.equal(alert.currency, "EGP");
  assert.equal(alert.description, "مكتبة النيل");
  assert.equal(alert.direction, "income");
});

test("numeric order, dates, currency and amount suggestions preserve unknown values for review", () => {
  const pattern = "Counter ticket {amount} {currency} on {date}";
  for (const [dateOrder, expected] of [
    ["auto", null],
    ["dmy", "2026-05-04"],
    ["mdy", "2026-04-05"],
    ["ymd", null],
  ])
    assert.equal(
      preview(
        "Counter ticket 12.50 USD on 04/05/2026",
        rule(pattern, { dateOrder }),
      ).alert.date,
      expected,
    );
  assert.equal(
    preview(
      "Counter ticket 12 EUR on 26.04.05",
      rule(pattern, { dateOrder: "ymd" }),
    ).alert.date,
    "2026-04-05",
  );
  assert.equal(
    preview(
      "Counter ticket 12 EUR on 31/02/2026",
      rule(pattern, { dateOrder: "dmy" }),
    ).alert.date,
    null,
  );
  assert.equal(
    preview("Counter ticket 12 EUR on 4 May 2026", rule(pattern)).alert.date,
    "2026-05-04",
  );
  assert.equal(
    preview("Counter ticket 12 madeup on 2026-10-01", rule(pattern)).alert
      .currency,
    null,
  );
  assert.equal(
    preview(
      "Counter ticket 12 EUR on 2026-10-01",
      rule(pattern, { currency: "USD" }),
    ).alert.currency,
    null,
  );
  assert.equal(
    preview("Counter ticket 12.345 EUR on 2026-10-01", rule(pattern)).alert
      .amount,
    null,
  );
  assert.equal(
    preview(
      "Counter ticket 12",
      rule("Counter ticket {amount}", { currency: "EGP" }),
      "Nile Bank",
      "2026-01-19T23:25:00Z",
    ).alert.date,
    "2026-01-20",
  );
  assert.equal(
    preview("Counter ticket 12 USD", rule("Counter ticket {amount} USD")).alert
      .currency,
    "USD",
  );
  assert.equal(
    preview(
      "Counter ticket 12 USD",
      rule("Counter ticket {amount} USD", { currency: "EUR" }),
    ).alert.currency,
    null,
  );
});

test("overlapping rules and ambiguous field boundaries retain only agreed suggestions", () => {
  const first = rule(
    "Settlement amount {amount} | terminal {merchant} | day {date}",
    { currency: "EGP", dateOrder: "dmy" },
  );
  const second = {
    ...first,
    direction: "income",
    currency: "USD",
    dateOrder: "mdy",
  };
  const msg = "Settlement amount 3.45 | terminal Kiosk | day 04/05/2026";
  const expected = {
    ok: true,
    alert: {
      direction: null,
      amount: 3.45,
      currency: null,
      description: "Kiosk",
      date: null,
      reference: null,
    },
  };
  assert.deepEqual(parse(msg, [first, second]), expected);
  assert.deepEqual(parse(msg, [second, first]), expected);
  assert.deepEqual(
    parse(msg, [
      ...Array(110).fill({ ...first, sender: "Another Bank" }),
      first,
      second,
    ]),
    expected,
  );
  const ambiguous = rule("Outlet {merchant} / {ignore} / cost {amount}", {
    currency: "EGP",
  });
  const ambiguousAlert = preview(
    "Outlet Green / Annex / terminal / cost 17.50",
    ambiguous,
  ).alert;
  assert.equal(ambiguousAlert.description, null);
  assert.equal(ambiguousAlert.amount, 17.5);
  const switched = rule("Batch A {amount} B {ignore}");
  const other = rule("Batch A {ignore} B {amount}");
  assert.equal(parse("Batch A 12 B 30", [switched, other]).alert.amount, null);
});

test("custom format matching never bypasses rejection, leaks ignored data or replaces generic matching for other senders", () => {
  const broad = rule(
    "Retail notice {ignore} amount {amount} from {merchant} ref {reference}",
  );
  for (const signal of [
    "OTP 962410",
    "Verification code 12912",
    "رمز التحقق ٤٣٢١",
    "transaction declined",
    "payment due",
    "special offer",
  ]) {
    const msg = "Retail notice " + signal + " amount 7 from Shop ref T9987";
    assert.equal(preview(msg, broad).ok, false);
    assert.equal(parse(msg, [broad]).ok, false);
  }
  const msg =
    "Retail notice 4589650000000000 amount 20 from Store account number 123 ref 4111222233334444";
  const a = parse(msg, [broad]);
  assert.equal(a.ok, true);
  assert.equal(a.alert.description, null);
  assert.equal(a.alert.reference, null);
  assert.ok(!JSON.stringify(a).includes("458965"));
  assert.equal(a.alert.amount, 20);
  const generic = parse(
    "Your card was debited EGP 28.50 at Market.",
    [broad],
    "Different Bank",
  );
  assert.equal(generic.alert.amount, 28.5);
});

test("long repeated delimiters have bounded recovery and cannot turn partial matches into matches", () => {
  const r = rule(
    "Receipt marker |{ignore}|{ignore}|{ignore}|{ignore}|{ignore}|{ignore}|{amount}|",
  );
  const msg = "Receipt marker |" + "c|".repeat(1800) + "invalid|";
  assert.deepEqual(preview(msg, r), { ok: false, reason: "no_match" });
  assert.equal(parse(msg, [r]).ok, false);
  assert.equal(preview("A".repeat(4097), r).reason, "invalid_message");
});

test("labels inside ignored fields cannot turn balances, receipt identifiers, timestamps or card endings into purchases", () => {
  const flexible = rule("Retail notice {ignore} {currency} {amount}.");
  for (const cue of [
    "Available balance is",
    "remaining funds",
    "Reference no.",
    "merchant ID",
    "time",
    "card ending",
    "transaction fee",
  ]) {
    const message = "Retail notice " + cue + " EGP 345.00.";
    assert.equal(preview(message, flexible).ok, false, cue);
  }
  assert.deepEqual(
    validateBankPattern("Receipt summary: available credit (EGP) {amount}"),
    { ok: false, reason: "sensitive_literal" },
  );
  assert.deepEqual(
    validateBankPattern("Receipt summary: card ending 42 | cost {amount}"),
    { ok: false, reason: "sensitive_literal" },
  );
  const r = rule("Retail notice {ignore} {reference}; price {amount} EGP.");
  const detail = preview("Retail notice card ending 4321; price 15.25 EGP.", r);
  assert.equal(detail.ok, true);
  assert.equal(detail.alert.reference, null);
  assert.equal(detail.alert.amount, 15.25);
  assert.equal(
    preview("Ticket for all 9.", rule("Ticket for all {amount}.")).alert
      .currency,
    null,
  );
  assert.equal(
    preview(
      "Retail total EGP 12 EUR",
      rule("Retail total EGP {amount} EUR", { currency: "EGP" }),
    ).alert.currency,
    null,
  );
  assert.equal(
    preview(
      "Retail total EGP 12 USD",
      rule("Retail total EGP {amount} {currency}"),
    ).alert.currency,
    null,
  );
});

test("an explicit contradiction or card repayment stays undecided, while formats may identify a neutral bank phrase", () => {
  const draft = rule("Retail batch: {ignore}; purchase {amount} EGP.", {
    direction: "income",
  });
  const message = "Retail batch: confirmed; purchase 35 EGP.";
  assert.equal(parse(message, [draft]).alert.direction, null);
  assert.equal(preview(message, draft).alert.direction, null);
  const settlement = rule(
    "Your credit card payment of {currency}{amount} has been received.",
  );
  assert.equal(
    preview(
      "Your credit card payment of EGP625.50 has been received.",
      settlement,
    ).alert.direction,
    null,
  );
  const incoming = rule("Settlement ticket: {currency}{amount}.", {
    direction: "income",
  });
  assert.equal(
    preview("Settlement ticket: EGP625.50.", incoming).alert.direction,
    "income",
  );
  assert.equal(
    preview(
      "Retail batch: use 123456 to confirm your purchase; purchase 35 EGP.",
      draft,
    ).reason,
    "verification",
  );
});

test("custom formats support colon-separated and two-word Arabic currencies and standalone fee templates", () => {
  assert.equal(
    preview(
      "Paid EGP: 250.00 at Shop",
      rule("Paid EGP: {amount} at {merchant}"),
    ).alert.currency,
    "EGP",
  );
  assert.equal(
    preview(
      "تم خصم 50 دولار امريكي لدى متجر النيل",
      rule("تم خصم {amount} دولار امريكي لدى {merchant}"),
    ).alert.currency,
    "USD",
  );
  assert.equal(
    validateBankPattern("Monthly fee of EGP {amount} charged on your account").ok,
    true,
  );
});
