import { cairoDate, validDay } from "./finance";

export type ParsedBankAlert = {
  direction: "expense" | "income" | null;
  amount: number | null;
  currency: string | null;
  description: string | null;
  date: string | null;
  reference: string | null;
};
type ParseResult =
  | { ok: true; alert: ParsedBankAlert }
  | {
      ok: false;
      reason: "invalid_message" | "verification" | "not_transaction";
    };

const verification =
  /\b(?:o[\s.-]?t[\s.-]?p|(?:your|enter|use|one[- ]time|temp(?:orary)?|new)\s+pin|pin\s*(?:code|is|:|#)\s*\d|cvv2?|cvc2?|passcode|password|(?:verification|authentication|security|activation|confirmation|login|transaction signing)\s+(?:code|number)|one[\s-]*time\s+(?:code|pin|pass(?:word|code)?)|do not share (?:this|the|your) code)\b|\b(?:do not|never)\s+share\b[^.\n]{0,30}\d{4,8}\b|\benter\s+(?:it|this)\s+to\s+(?:confirm|approve|verify|complete)\b|(?:رمز|كود|رقم)\s*(?:التحقق|التاكيد|التوثيق|التحقيق|التصديق|المصادق[هة]|التفعيل|الدخول|السري|الامان)|كلم[هة]\s*(?:السر|المرور)|(?:رقم|رمز)\s*سري|لمر[هة]\s*واحد[هة]/iu;
const personalCode =
  /\byour\s+(?:(?:purchase|payment|transaction|banking)\s+)?code\b[^\d\n]{0,55}(?<!\d)\d(?:[ -]?\d){3,9}(?!\d)|(?:رمزك|كودك|كود (?:الشراء|العملية)|رمز (?:الشراء|العملية))[^\d\n]{0,35}\d(?:[ -]?\d){3,9}(?!\d)/iu;
const codeInstruction =
  /\b(?:use|enter|type|submit|input)\s+(?:(?:the|this|your)\s+)?(?:code\s*)?[:#]?\s*\d(?:[ -]?\d){3,9}(?!\d)[^.!?\n]{0,70}\b(?:confirm|approve|authori[sz]e|verify|authenticate|complete|validate)\b|(?:استخدم|ادخل|اكتب|ارسل)\s*(?:(?:الكود|الرمز)\s*)?[:#]?\s*\d(?:[ -]?\d){3,9}(?!\d)[^.!?\n]{0,70}(?:تاكيد|تفعيل|موافق[هة]|توثيق|اتمام|تفويض)/iu;
const suppliedCode =
  /(?<!\d)\d(?:[ -]?\d){3,9}(?!\d)\s+(?:is your (?:purchase |payment |transaction )?code\b|(?:هو )?(?:رمزك|كودك))|\b(?:confirm|approve|authori[sz]e|verify)\s+(?:(?:your|this|the)\s+)?(?:purchase|payment|transaction)\s+(?:using|with)\s+(?:code\s+)?\d(?:[ -]?\d){3,9}(?!\d)/iu;
const unsuccessful =
  /\b(?:declined|rejected|unsuccessful|failed|cancelled|canceled|denied|insufficient funds|attempted|pending authori[sz]ation|payment due|will be debited|due for payment|minimum\s+payment|is\s+due|statement\s+(?:is\s+ready|due)|balance\s+due)\b|\breminder\s*:|(?:تم رفض|مرفوض[هة]?|غير ناجح[هة]?|لم (?:تتم|يتم|تنجح)|تعذر|سيتم (?:خصم|سحب)|الحد الادن[ىي] للسداد|رصيد غير كاف)/iu;
const unposted =
  /\b(?:pre[ -]?authori[sz](?:ed|ation)|authori[sz]ation (?:hold|request|only)|(?:is|remains?|still)(?: currently| still)? pending|(?:purchase|payment|refund|transfer|debit|charge|transaction) pending|(?:pending|awaiting) (?:settlement|approval|processing|confirmation|refund|payment|(?:card )?purchase|withdrawal)|(?:will|shall) (?:be (?:credited|debited|refunded|charged|deducted|posted|deposited|transferred)|credit|debit|refund)|scheduled (?:payment|debit|transfer))\b|(?:قيد (?:الانتظار|المعالج[هة]|المراجع[هة]|التنفيذ)|(?:العملي[هة]|المعامل[هة]|الدفع[هة]) معلق[هة]|تفويض (?:مسبق|مبدئي)|(?:سيتم|سوف يتم) (?:ايداع|اضاف[هة]|رد|تحويل))/iu;
const negatedPosting =
  /\b(?:not|never)\s+(?:(?:yet|successfully|actually)\s+){0,2}(?:debited|credited|charged|deducted|approved|processed|captured|authori[sz]ed|settled|successful|posted|completed|received|refunded|withdrawn)\b|\b(?:could(?: not|n['’]t)|cannot|can['’]t|unable to|did(?: not|n['’]t))\s+(?:be\s+)?(?:process(?:ed)?|complet(?:e|ed)|approv(?:e|ed)|authori[sz](?:e|ed)|settled?|charged?|post(?:ed)?|debit(?:ed)?|credit(?:ed)?)\b|(?:لم (?:يخصم|يسحب|يودع|يقبل)|غير (?:معتمد[هة]?|مقبول[هة]?|مكتمل[هة]?))/iu;
const promotion =
  /\b(?:up to|terms and conditions apply|apply now|special offer|earn cashback|win a chance)\b|(?:عرض خاص|فرصة للفوز|اشترك الان|خصم يصل)/iu;
const promotionalReward =
  /\b(?:get|earn|receive|enjoy|claim|save)\s+(?:(?:an?\s+)?(?:extra|additional)\s+)?\d+(?:[.,]\d+)?\s*(?:%|percent)\s*(?:cash\s?back|discount|off|back|rewards?)\b|\b(?:cash\s?back|points|rewards?)\s+(?:on|for|with)\s+(?:each|every|all|your next)\s+(?:purchase|transaction|payment)s?\b|(?:احصل|اكسب|استمتع)\s+(?:علي|على|ب)?\s*(?:كاش باك|استرداد نقدي|خصم|\d+\s*[%٪])/iu;
const fraudFooter =
  /\bif\s+you\s+(?:did\s+not|didn['’]t|do\s+not|don['’]t)\s+(?:authori[sz]e|recogni[sz]e|make|perform|initiate|request)\b|(?:اذا لم (?:تقم|تجر|تتعرف)|في حال لم تقم)/iu;
const cardRepayment =
  /\bcredit[ -]card(?:\s+(?:bill|account|balance))?\s+(?:repayment|payment|settlement|(?:has been |was )?(?:repaid|settled))\b|\b(?:payment|repayment|settlement)\b[^.;!?\n]{0,75}\b(?:on|to|towards?|against|for|of)\s+(?:(?:your|the)\s+)?credit[ -]card\b|\b(?:paid|repaid|settled)\s+(?:(?:your|the)\s+)?credit[ -]card\b|(?:سداد|تسديد)\s+(?:(?:رصيد|مديوني[هة]|مستحقات|فاتور[هة])\s+)?(?:ال)?بطاق(?:[هة]|تك)\s+(?:ال)?ائتمان/iu;
const cardPaymentCredit =
  /\bcredit[ -]card(?:\s+account)?\s+(?:was|has been)\s+credited\b[^.;!?\n]{0,70}\b(?:as|for|with)\s+(?:(?:your|a|the)\s+)?(?:repayment|payment)\b/iu;
const reversal =
  /\b(?:reversal|reversed|chargeback)\b|(?:عكس (?:عملي[هة]|معامل[هة]|مشتريات)|تم عكس|رد عملي[هة] شراء)/iu;
const creditedBack =
  /\b(?:credited|refunded|returned|reimbursed|deposited)\s+(?:back\s+)?(?:to|into)\s+(?:(?:your|the|my)\s+)?(?:(?:credit|debit|bank|current|savings)\s+)?(?:account|card|wallet)\b|\b(?:your|the)\s+(?:(?:bank|credit|debit|current|savings)\s+)?(?:account|card|wallet)\s+(?:(?:ending|no\.)\s+[\d*x-]+\s+)?(?:was|has been|is now)\s+(?:successfully\s+)?credited\b|(?:تم (?:رد|ايداع|اعاد[هة])[^.;!؟\n]{0,60}(?:ال[ىي]|في) (?:حسابك|بطاقتك|محفظتك))/iu;
const outgoing =
  /\b(?:debited|deducted|debit of|withdrawn|withdrawal|purchased?|spent|paid|payment (?:of|for|at|to)|charged|sent (?:egp|usd|eur|to)|transferred to|(?:card|account).{0,24}(?:was used|has been used)|pos (?:purchase|transaction))\b|(?:خصم|مخصوم|سحب|مسحوب|شراء|مشتريات|دفعت|دفع مبلغ|سداد|تحويل صادر|تم ارسال|تم استخدام بطاق)/iu;
const incoming =
  /\b(?:credited|credit of|deposited|deposit|refund(?:ed| of)|reimbursed|incoming transfer|transfer received|received (?:a |an )?(?:transfer|payment|amount|egp|usd|eur)|salary (?:received|paid into))\b|(?:ايداع|اضاف[هة]\s+(?:مبلغ\s+)?(?:.{0,30}(?:لحسابك|ال[ىي]\s+حسابك))|تم رد|استرداد|تحويل وارد|حوال[هة] وارد[هة]|تم استلام|استلمت|تم تحويل راتب)/iu;
const neutral =
  /\b(?:transaction|funds transfer|transferred)\s*(?:of|for|amount|at|to|from|successful|completed)|\btransaction\s*(?:[:#])|(?:معاملة|عملية تحويل|تم تحويل|عملية بمبلغ)/iu;
const secondary =
  /(?:\b(?:avail(?:able)?(?:\s+(?:credit|bal(?:ance)?))?|(?:current|remaining|closing|new|outstanding|ledger)\s+bal(?:ance)?|balance|bal\b|limit|fees?|commission|exchange rate|cashback earned)\b|الرصيد|رصيدك|رصيد\s+(?:الحساب|متاح)|المتاح|حد الائتمان|رسوم|عمولة|سعر الصرف)/giu;
const postedTransfer =
  /\b(?:completed|posted|settled|executed)\s+(?:(?:domestic|international|ach|bank|wire|funds|outgoing|outbound|incoming|inbound)\s+){0,3}transfer\b|\btransfer\b[^;!?\n]{0,180}\b(?:completed|posted|settled|executed)\b/iu;
const outboundTransfer =
  /\b(?:outgoing|outbound)\s+(?:(?:ach|bank|domestic|international|wire|funds)\s+){0,2}transfer\b/iu;
const inboundTransfer =
  /\b(?:incoming|inbound)\s+(?:(?:ach|bank|domestic|international|wire|funds)\s+){0,2}transfer\b/iu;
const chargedFee =
  /\b(?:charged|debited|deducted)\s+(?:an?\s+)?(?:(?:monthly|service|maintenance|bank|annual|processing|transfer|card)\s+){0,3}(?:fee|commission)(?:\s+of)?\s*[:=]?\s*$|(?:تم خصم|تم تحصيل|تم استقطاع)\s+(?:رسوم|عمول[هة])(?:\s+الخدم[هة])?(?:\s+(?:بقيمة|بمبلغ|قدرها))?\s*$/iu;
const feeSubject = /\b(?:fee|commission)(?:\s+of)?\s*[:=]?\s*$/iu;
const feePosted =
  /^\s+(?:(?:was|has been)\s+)?(?:charged|debited|deducted)\b/iu;
const merchantStatus =
  /\s+(?:(?:was|is|has been|had been)\s+(?:(?:successfully|now)\s+)?|successfully\s+)(?:approved|settled|completed|posted|processed|successful)\b/iu;

export function normalizeBankText(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(
      /[\u0610-\u061a\u064b-\u065f\u0670\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .replace(/[أإآٱ]/g, "ا")
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
}

const unit = String.raw`(?:EGP|USD|EUR|GBP|SAR|AED|KWD|QAR|JOD|BHD|OMR|CAD|AUD|CHF|US\$|LE|L\.E\.?|E£|£E|ج\s*\.\s*م\.?|جم|جني[هة](?:ات)?(?:\s+مصري(?:[ةه])?)?|دولار(?:\s+امريك[يى])?|يورو|€|\$|£)`;
const number = String.raw`[0-9]+(?:[.,][0-9]+)*`;
const moneyPattern = new RegExp(
  String.raw`(?<![\p{L}0-9])(?<front>${unit})\s*[:=]?\s*(?<after>${number})(?![0-9])|(?<![0-9.,])(?<before>${number})\s*(?<back>${unit})(?![\p{L}])`,
  "giu",
);

const currencyLabel = new RegExp("^" + unit + "$", "iu");
export function parsedBankCurrency(label: string) {
  if (!currencyLabel.test(label.trim())) return null;
  const c = label.toUpperCase().replace(/[.\s]/g, "");
  if (["EGP", "LE", "E£", "£E", "جم"].includes(c) || c.startsWith("جنيه") || c.startsWith("جنية"))
    return "EGP";
  if (c === "US$" || c === "دولارامريكي" || c === "دولارامريكى") return "USD";
  if (c === "€" || c === "يورو") return "EUR";
  if (c === "£" || c === "$" || c === "دولار") return null;
  return c;
}
export function parseBankDecimal(raw: string) {
  let normalized = raw;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw))
    normalized = raw.replaceAll(",", "");
  else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(raw))
    normalized = raw.replaceAll(".", "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(raw)) normalized = raw.replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const n = Number(normalized);
  return n > 0 && n <= 999999999999.99 ? n : null;
}
function secondaryAmount(text: string, index: number) {
  const before = text.slice(0, index);
  const prior = [...before.matchAll(secondary)].at(-1);
  if (!prior) return false;
  const beforeLabel = before.slice(0, prior.index!);
  const afterLabel = before.slice(prior.index! + prior[0].length);
  if (
    !/^\s*[:=]/.test(afterLabel) &&
    /(?:\b(?:at|from|to|paid to|merchant(?:\s+name)?\s*[:=]?)|(?:لد[ىي]|عند|لصالح))\s+(?:[\p{L}\d'&.-]+\s+){0,2}$/iu.test(
      beforeLabel,
    )
  )
    return false;
  // A new transaction clause can follow the balance in the same SMS.
  if (
    outgoing.test(afterLabel) ||
    incoming.test(afterLabel) ||
    neutral.test(afterLabel)
  )
    return false;
  return true;
}
function amountFields(
  text: string,
): Pick<ParsedBankAlert, "amount" | "currency"> {
  type Amount = Pick<ParsedBankAlert, "amount" | "currency">;
  const principal: Amount[] = [];
  const fees: Amount[] = [];
  for (const m of text.matchAll(moneyPattern)) {
    const isSecondary = secondaryAmount(text, m.index!);
    if (isSecondary) {
      const before = text.slice(0, m.index);
      const after = text.slice(m.index! + m[0].length);
      if (
        !chargedFee.test(before) &&
        !(feeSubject.test(before) && feePosted.test(after))
      )
        continue;
    }
    const g = m.groups!;
    (isSecondary ? fees : principal).push({
      amount: parseBankDecimal(g.after ?? g.before),
      currency: parsedBankCurrency(g.front ?? g.back),
    });
  }
  const found = principal.length ? principal : fees;
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    const units = new Set(found.map((m) => m.currency));
    return {
      amount: null,
      currency: units.size === 1 ? found[0].currency : null,
    };
  }
  // Only a labeled amount qualifies. Card endings and timestamps alone cannot qualify.
  const tagged = new RegExp(
    String.raw`(?:\b(?:amount(?:\s+of)?|debited(?:\s+by)?|credited(?:\s+with)?)\b|بمبلغ|بقيمة|مبلغ)\s*[:=]?\s*(${number})`,
    "giu",
  );
  const amounts = [...text.matchAll(tagged)].filter(
    (m) => !secondaryAmount(text, m.index!),
  );
  return {
    amount: amounts.length === 1 ? parseBankDecimal(amounts[0][1]) : null,
    currency: null,
  };
}

const months: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  يناير: 1,
  فبراير: 2,
  مارس: 3,
  ابريل: 4,
  مايو: 5,
  يونيو: 6,
  يوليو: 7,
  اغسطس: 8,
  سبتمبر: 9,
  اكتوبر: 10,
  نوفمبر: 11,
  ديسمبر: 12,
};
function makeDay(y: string, month: number, day: number) {
  const year = y.length === 2 ? (Number(y) >= 70 ? "19" : "20") + y : y;
  const date = [
    year,
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
  return date >= "1900-01-01" && date <= "2199-12-31" && validDay(date)
    ? date
    : null;
}
export function parseBankDate(text: string, receivedAt?: string | Date) {
  const matches: (string | null)[] = [];
  const dateTokens =
    /(?<!\d)(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2}))(?!\d)/g;
  for (const m of text.matchAll(dateTokens)) {
    if (m[1]) matches.push(makeDay(m[1], +m[2], +m[3]));
    else {
      const a = +m[4],
        b = +m[5];
      const readings = new Set([makeDay(m[6], b, a), makeDay(m[6], a, b)]);
      if (m[4].length === 2 && m[5].length === 2 && m[6].length === 2)
        readings.add(makeDay(m[4], b, Number(m[6])));
      readings.delete(null);
      matches.push(readings.size === 1 ? [...readings][0] : null);
    }
  }
  const names = Object.keys(months).join("|");
  const named = new RegExp(
    String.raw`(?<![\p{L}\d])(?:(\d{1,2})[\s-]+(${names})|(${names})[\s-]+(\d{1,2})),?[\s-]+(\d{4}|\d{2})(?!\d)`,
    "giu",
  );
  for (const m of text.matchAll(named))
    matches.push(
      makeDay(m[5], months[(m[2] ?? m[3]).toLowerCase()], Number(m[1] ?? m[4])),
    );
  if (matches.length)
    return matches.every((d) => d === matches[0]) ? matches[0] : null;
  if (/\b\d{1,2}[-/]\d{1,2}\b/.test(text)) return null;
  if (!receivedAt) return null;
  if (
    typeof receivedAt === "string" &&
    !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d\d:\d\d)$/i.test(receivedAt)
  )
    return null;
  const t = new Date(receivedAt);
  return Number.isFinite(t.getTime()) ? cairoDate(t) : null;
}

export function safeBankReference(value: string) {
  const r = value.trim();
  if (
    !/^[a-z0-9][a-z0-9-]{3,31}$/i.test(r) ||
    !/\d/.test(r) ||
    r.replace(/\D/g, "").length >= 13
  )
    return null;
  return r;
}
function referenceOf(text: string) {
  const r =
    /(?:\b(?:ref(?:erence)?(?:\.?\s*(?:no\.?|number|id))?|transaction\s+id)\b|(?:الرقم المرجعي|رقم المرجع|مرجع العملية))\s*[:#.=]?\s*([a-z0-9][a-z0-9-]{3,31})(?![a-z0-9-])/iu.exec(
      text,
    )?.[1];
  return r ? safeBankReference(r) : null;
}
export function safeBankMerchant(input: string) {
  const value = input.trim();
  if (
    !value ||
    value.length > 80 ||
    !/\p{L}/u.test(value) ||
    /^(?:your\b|a\/c|account\b|acct\b|card\b|atm card\b|حساب|بطاق|الساعة|\d{1,2}:)/iu.test(
      value,
    )
  )
    return null;
  if (/https?:|www\.|@|[#*]{2}|(?:\d[\s-]*){4,}|[\p{Cc}\p{Cf}]/u.test(value))
    return null;
  return value;
}
function merchantOf(text: string) {
  const intro =
    /(?:\b(?:merchant(?:\s+name)?\s*[:=]|at\b|paid to\b|transfer(?:red)? to\b|from\b)|(?:لد[ىي]|عند|لصالح|التاجر\s*[:=]|(?:ال[ىي]|من) (?:شرك[هة]|متجر)))[ \t]*[:=]?[ \t]*(?=([^;\n|!?،]{2,130}))/giu;
  for (const match of text.matchAll(intro)) {
    const following = match[1].split(merchantStatus, 1)[0];
    const amountIndex = following.search(moneyPattern);
    const merchantClause =
      amountIndex < 0 ? following : following.slice(0, amountIndex);
    const value = merchantClause
      .split(
        /(?:[,;]|\.(?=\s|$)|\s+(?:on|via|using|at|for|ref(?:erence)?|txn|transaction id|with card|card (?:ending|no)|available(?:\s+bal(?:ance)?)?|(?:current|remaining|closing|outstanding|ledger)\s+bal(?:ance)?|balance\s*[:=]|amount|by card)\b|\s+(?:بتاريخ|يوم|بمبلغ|بقيمة|الرصيد|رقم|مرجع|الساعة)|\s+\d{1,4}[-/]\d{1,2})/iu,
      )[0]
      .trim();
    const merchant = safeBankMerchant(value);
    if (merchant) return merchant;
  }
  return null;
}

export function bankMessageRejection(
  text: string,
): "invalid_message" | "verification" | "not_transaction" | null {
  if (typeof text !== "string" || !text.trim() || text.length > 4096)
    return "invalid_message";
  const message = normalizeBankText(text);
  const parts = message.split(fraudFooter);
  const statement = parts[0].trim();
  const tail = parts.slice(1).join(" ");
  if (
    verification.test(statement) ||
    personalCode.test(statement) ||
    codeInstruction.test(statement) ||
    suppliedCode.test(statement) ||
    (tail &&
      (personalCode.test(tail) ||
        codeInstruction.test(tail) ||
        suppliedCode.test(tail)))
  )
    return "verification";
  if (
    !statement ||
    unsuccessful.test(statement) ||
    unposted.test(statement) ||
    negatedPosting.test(statement) ||
    promotion.test(statement) ||
    promotionalReward.test(statement)
  )
    return "not_transaction";
  return null;
}

export function ambiguousBankDirection(text: string): boolean {
  const statement = normalizeBankText(text).split(fraudFooter, 1)[0];
  return (
    cardRepayment.test(statement) ||
    cardPaymentCredit.test(statement) ||
    (reversal.test(statement) && !creditedBack.test(statement))
  );
}

export function parseBankSms(
  text: string,
  _sender?: string,
  receivedAt?: string | Date,
): ParseResult {
  const reason = bankMessageRejection(text);
  if (reason) return { ok: false, reason };
  const message = normalizeBankText(text).split(fraudFooter, 1)[0];
  const transferPosted = postedTransfer.test(message);
  const outbound = transferPosted && outboundTransfer.test(message);
  const inbound = transferPosted && inboundTransfer.test(message);
  const namedTransfer = transferPosted && !outbound && !inbound;
  const expense =
    outgoing.test(message) ||
    outbound ||
    (namedTransfer && /\btransfer to (?!your\b|my\b)/iu.test(message));
  const income =
    incoming.test(message) ||
    inbound ||
    (namedTransfer && /\btransfer from (?!your\b|my\b)/iu.test(message));
  const unclearDirection = ambiguousBankDirection(message);
  if (
    !expense &&
    !income &&
    !unclearDirection &&
    !transferPosted &&
    !neutral.test(message)
  )
    return { ok: false, reason: "not_transaction" };
  const creditReversal = reversal.test(message) && creditedBack.test(message);
  return {
    ok: true,
    alert: {
      direction: unclearDirection
        ? null
        : creditReversal
          ? "income"
          : expense === income
            ? null
            : expense
              ? "expense"
              : "income",
      ...amountFields(message),
      date: parseBankDate(message, receivedAt),
      description: merchantOf(message),
      reference: referenceOf(message),
    },
  };
}
