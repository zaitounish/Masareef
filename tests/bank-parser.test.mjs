import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
const load = createJiti(import.meta.url);
const { parseBankSms, bankMessageRejection, ambiguousBankDirection } = load(
  "../src/lib/bank-parser.ts",
);
function parse(text, receivedAt) {
  const result = parseBankSms(text, "ExampleBank", receivedAt);
  assert.equal(result.ok, true, text);
  return result.alert;
}

test("English card purchases use the actual charge, preserve cents and leave out card and balance details", () => {
  const sms =
    "Card ending 4321 was used for EGP 1,240.50 at Green Market on 19/11/2026. Available balance EGP 8,500.25. Ref: T1234.";
  assert.deepEqual(parse(sms), {
    direction: "expense",
    amount: 1240.5,
    currency: "EGP",
    description: "Green Market",
    date: "2026-11-19",
    reference: "T1234",
  });
  const incoming = parse(
    "Your account was credited with USD 145.20 from Example Payroll on 19 Nov 2026. Current balance USD 800.00.",
  );
  assert.equal(incoming.direction, "income");
  assert.equal(incoming.date, "2026-11-19");
  assert.equal(incoming.amount, 145.2);
  assert.equal(incoming.description, "Example Payroll");
  const deducted = parse(
    "An amount of EGP125.75 was deducted from your card at Metro Shop on 2026-11-19. Fees EGP 1.50. Avl Bal EGP 999.00",
  );
  assert.equal(deducted.amount, 125.75);
  assert.equal(deducted.description, "Metro Shop");
  const receipt = parse(
    "A refund of EUR 18.05 was credited to your card on 19-Nov-26.",
  );
  assert.equal(receipt.direction, "income");
  assert.equal(receipt.amount, 18.05);
  assert.equal(receipt.date, "2026-11-19");
});

test("ambiguous amounts, missing currencies and dates require review while an original receipt timestamp can supply the Cairo day", () => {
  const fx = parse(
    "You spent EUR 29.00 at Hotel. Charged amount EGP 1,500.00 on 04/05/26.",
    "2026-11-19T10:00:00Z",
  );
  assert.equal(fx.amount, null);
  assert.equal(fx.currency, null);
  assert.equal(fx.date, null);
  assert.equal(parse("EGP 35.999 debited from account.").amount, null);
  assert.equal(parse("Account debited. Balance EGP 245.20.").amount, null);
  assert.equal(parseBankSms("EGP 99.99 available?").ok, false);
  const only = parse(
    "Your account was debited by 32.50.",
    "2026-01-19T22:10:00Z",
  );
  assert.equal(only.amount, 32.5);
  assert.equal(only.currency, null);
  assert.equal(only.date, "2026-01-20");
  assert.equal(parse("Card purchase $7.00.").currency, null);
  assert.equal(
    parse("Card purchase EGP 10 on 2026-02-30.", "2026-02-28T10:00:00Z").date,
    null,
  );
  assert.equal(parse("Card purchase EGP 14.25.").date, null);
});

test("Arabic decimal and thousands separators and bank reference cleanup retain only reviewable fields", () => {
  const a = parse(
    "تم خصم مبلغ ١٬٢٣٤٫٥٠ جنيه لدى السوق بتاريخ ١٩/١١/٢٠٢٦. الرصيد المتاح ٧٠٠٠ جنيه.",
  );
  assert.equal(a.amount, 1234.5);
  assert.equal(a.currency, "EGP");
  assert.equal(a.direction, "expense");
  assert.equal(a.description, "السوق");
  assert.equal(a.date, "2026-11-19");
  const b = parse(
    "Your account was credited with EGP 40.00 from account 1234567890123456. Ref: 1234567890123456.",
  );
  assert.equal(b.description, null);
  assert.equal(b.reference, null);
  assert.ok(!JSON.stringify(b).includes("1234567890123456"));
});

test("verification, declines, payment reminders and marketing alerts never enter the intake queue", () => {
  for (const msg of [
    "OTP 12345 for a purchase of EGP 9.00",
    "Your verification code is 123456 to approve your purchase.",
    "كود التحقق لعملية شراء ١٥ جنيه ١٢٣٤٥٦",
    "Your activation code for a card purchase is 1234",
  ]) {
    assert.deepEqual(parseBankSms(msg), { ok: false, reason: "verification" });
  }
  for (const msg of [
    "Transaction declined for EGP 25.00 at Market",
    "Payment due on your card EGP 90.00",
    "Get up to 20% off purchases",
    "Available balance EGP 5000.00",
    "تم رفض عملية شراء بمبلغ ٣٠ جنيه",
  ]) {
    assert.deepEqual(parseBankSms(msg), {
      ok: false,
      reason: "not_transaction",
    });
  }
  assert.deepEqual(parseBankSms("    "), {
    ok: false,
    reason: "invalid_message",
  });
});

test("unposted authorizations, negated charges, upcoming refunds and cashback offers are skipped", () => {
  for (const message of [
    "Card purchase EGP 950 at Hotel is pending",
    "Card purchase EGP 950 at Hotel is currently pending.",
    "Your card was pre-authorized for a purchase of EGP 500",
    "Refund pending for EGP 60. You will be credited once it settles.",
    "Your account was not debited for the EGP 30 card purchase.",
    "Your card purchase was not approved.",
    "We could not process your card purchase of EGP 75.",
    "Your card payment could not be processed at Market.",
    "Get 5% cashback for every purchase of EGP 100 today",
    "عملية الشراء بمبلغ ٢٠٠ جنيه قيد المعالجة",
    "سيتم رد مبلغ ٣٠ جنيه الى حسابك",
    "احصل على ٥٪ كاش باك عند شراء ١٠٠ جنيه",
  ]) {
    assert.equal(bankMessageRejection(message), "not_transaction", message);
    assert.deepEqual(
      parseBankSms(message),
      { ok: false, reason: "not_transaction" },
      message,
    );
  }
  assert.equal(
    parse(
      "Your card was debited EGP 24.75 at Market. If you did not authorize this transaction, call your bank.",
    ).amount,
    24.75,
  );
  assert.equal(
    parse("Your account was credited with EGP 9.50 in cashback rewards.")
      .direction,
    "income",
  );
  assert.equal(
    parse("تم خصم مبلغ ٢٥ جنيه. إذا لم تقم بإجراء هذه العملية تواصل مع البنك.")
      .direction,
    "expense",
  );
});

test("bare personal codes and numerical confirmation instructions are classified by the shared privacy gate", () => {
  for (const message of [
    "Your code is 123456 for this purchase",
    "Use 123456 to confirm your purchase",
    "123456 is your code for this purchase.",
    "Confirm this purchase using 123456.",
    "Enter the code 123 456 to approve this card purchase of EGP 40.",
    "رمزك هو ١٢٣٤٥٦ لإتمام عملية الشراء",
    "استخدم ١٢٣٤٥٦ لتأكيد عملية الشراء",
  ]) {
    assert.equal(bankMessageRejection(message), "verification", message);
    assert.deepEqual(
      parseBankSms(message),
      { ok: false, reason: "verification" },
      message,
    );
  }
  assert.equal(
    parse("Purchase of EGP 40 at Metro. Reference code 123456.").amount,
    40,
  );
});

test("credit card repayments and ambiguous reversals require a direction; confirmed credits back are income", () => {
  for (const message of [
    "Credit card payment of EGP 350 was received.",
    "Your payment of EGP 350 towards your credit card was received.",
    "A credit card repayment of EGP 350 has been posted.",
    "Your credit card was credited EGP 350 as your payment.",
    "Your card purchase of EGP 350 has been reversed.",
    "Purchase reversal EGP 350 at Hotel.",
    "تم عكس عملية شراء بمبلغ ٣٥٠ جنيه.",
  ]) {
    assert.equal(ambiguousBankDirection(message), true, message);
    const candidate = parse(message);
    assert.equal(candidate.direction, null, message);
    assert.equal(candidate.amount, 350, message);
  }
  for (const message of [
    "Purchase reversal of EGP 45.00 was credited back to your account.",
    "Your account was credited EGP 45 for the reversal of your purchase.",
  ]) {
    assert.equal(ambiguousBankDirection(message), false, message);
    assert.equal(parse(message).direction, "income", message);
  }
  assert.equal(
    parse("Your credit card was used for a purchase of EGP 80 at Bakery.")
      .direction,
    "expense",
  );
});

test("short dates remain unresolved when the first or last pair could be the year", () => {
  assert.equal(
    parse("Card purchase EGP 8 on 26/04/05.", "2026-11-19T10:00:00Z").date,
    null,
  );
  assert.equal(parse("Card purchase EGP 8 on 19/11/2026.").date, "2026-11-19");
  assert.equal(parse("Card purchase EGP 8 on 11/26/25.").date, "2025-11-26");
  assert.equal(parse("Card purchase EGP 8 on 90/04/05.").date, "1990-04-05");
});

test("merchant descriptions stop before a posted status or a tagged transaction amount", () => {
  const purchase = parse("Your purchase of EGP 25 at Market was approved");
  assert.equal(purchase.description, "Market");
  assert.equal(purchase.amount, 25);
  assert.equal(purchase.direction, "expense");
  const exchange = parse(
    "Purchase at Hotel EUR 52.00. Local equivalent EGP 2450.00.",
  );
  assert.equal(exchange.description, "Hotel");
  assert.equal(exchange.amount, null);
  assert.equal(exchange.currency, null);
  assert.equal(
    parse("Purchase at Hotel 2,450.00 EGP was approved.").description,
    "Hotel",
  );
});

test("a posted standalone fee is the debit and secondary charges stay separate from a principal purchase", () => {
  const fee = parse(
    "Your account was charged a fee of EGP 12.00. Current balance EGP 375.25.",
  );
  assert.equal(fee.direction, "expense");
  assert.equal(fee.amount, 12);
  assert.equal(fee.currency, "EGP");
  assert.equal(
    parse("A service fee of EGP 8.35 was debited from your account.").amount,
    8.35,
  );
  assert.equal(
    parse(
      "Purchase of EGP 120 at Market. Your account was charged a fee of EGP 12.",
    ).amount,
    120,
  );
  assert.equal(
    parseBankSms("Service fee of EGP 12. See the current tariff.").ok,
    false,
  );
});

test("completed ACH and domestic transfers recognize explicit movement and named counterparties", () => {
  const out = parse(
    "ACH outgoing transfer of EGP 349.75 completed on 05/06/2026",
  );
  assert.equal(out.direction, "expense");
  assert.equal(out.amount, 349.75);
  assert.equal(out.date, null);
  const domestic = parse(
    "Notice: completed domestic transfer to Example Store for EGP 120.00",
  );
  assert.equal(domestic.direction, "expense");
  assert.equal(domestic.amount, 120);
  assert.equal(domestic.description, "Example Store");
  const income = parse(
    "Incoming ACH transfer of USD 210.05 from Example Payroll was posted.",
  );
  assert.equal(income.direction, "income");
  assert.equal(income.amount, 210.05);
  assert.equal(income.description, "Example Payroll");
  assert.equal(parse("Completed domestic transfer of EGP 80.").direction, null);
});

test("security footers, Egyptian Arabic spelling, New Balance merchants, reminders, and 12-digit RRNs parse accurately", () => {
  const withFooter = parse(
    "Your card ending 1234 was debited EGP 250.00 at Carrefour. If you did not authorize this transaction, call 19666. Never share your PIN or OTP.",
  );
  assert.equal(withFooter.direction, "expense");
  assert.equal(withFooter.amount, 250);
  assert.equal(withFooter.description, "Carrefour");

  const pinMerchant = parse(
    "Your card was used for EGP 120.00 at Ten Pin Bowl on 19/11/2026.",
  );
  assert.equal(pinMerchant.amount, 120);
  assert.equal(pinMerchant.description, "Ten Pin Bowl");

  const newBalanceMerchant = parse(
    "You paid at New Balance EGP 1,500 on 19/11/2026.",
  );
  assert.equal(newBalanceMerchant.amount, 1500);
  assert.equal(newBalanceMerchant.description, "New Balance");

  const egyptianCredit = parse(
    "تم اضافة 500 ج.م الي حسابك بتاريخ 19/11/2026",
  );
  assert.equal(egyptianCredit.direction, "income");
  assert.equal(egyptianCredit.amount, 500);
  assert.equal(egyptianCredit.currency, "EGP");

  const egyptianDebit = parse(
    "تم خصم 150 جنية لدي كارفور بتاريخ 19/11/2026",
  );
  assert.equal(egyptianDebit.direction, "expense");
  assert.equal(egyptianDebit.amount, 150);
  assert.equal(egyptianDebit.currency, "EGP");
  assert.equal(egyptianDebit.description, "كارفور");

  const rrn = parse(
    "Card purchase EGP 100 at Shop on 19/11/2026. Ref: 633310123456",
  );
  assert.equal(rrn.reference, "633310123456");

  for (const reminder of [
    "Reminder: Your monthly payment of EGP 500.00 is due on 01/12/2026.",
    "Your Credit Card statement is ready. Minimum payment of EGP 150.00 by 25/11/2026.",
  ]) {
    assert.deepEqual(parseBankSms(reminder), {
      ok: false,
      reason: "not_transaction",
    });
  }
  assert.deepEqual(
    parseBankSms(
      "Do not share 123456. Enter it to confirm your purchase of EGP 500 at Amazon.",
    ),
    { ok: false, reason: "verification" },
  );
});
