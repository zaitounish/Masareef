import type { EntryKind, Transaction } from "./types";
import { categoryLabel } from "./i18n/categories";

const kindArabic: Record<EntryKind, string> = {
  expense: "مصروف",
  commitment: "التزام",
  transfer: "تحويل",
  receipt: "دخل",
  refund: "استرداد",
  wallet_transfer: "تحويل بين المحافظ",
};

function csvText(value: string) {
  const safe =
    /^[\s\u0000-\u0020\uFEFF\u200B-\u200F]*[=+@|-]/.test(value) ||
    /^[\t\r\n]/.test(value)
      ? "'" + value
      : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csvHeader(arabic: boolean) {
  const labels = arabic
    ? [
        "التاريخ",
        "الوصف",
        "الفئة",
        "المبلغ",
        "العملة",
        "الشهر",
        "نوع القيد",
        "المبلغ بالإشارة",
      ]
    : [
        "Date",
        "Description",
        "Category",
        "Amount",
        "Currency",
        "Month",
        "Kind",
        "Signed Amount",
      ];
  return "\uFEFF" + labels.map(csvText).join(",") + "\r\n";
}
export function csvEntry(tx: Transaction, currency: string, arabic = false) {
  const isCredit =
    tx.kind === "receipt" || (tx.kind as string) === "refund";
  const signedAmount =
    tx.kind === "wallet_transfer"
      ? tx.amount.toFixed(2)
      : (isCredit ? "+" : "-") + tx.amount.toFixed(2);
  return (
    [
      csvText(tx.date),
      csvText(tx.description),
      csvText(categoryLabel(tx.category, arabic)),
      tx.amount.toFixed(2),
      csvText(currency),
      csvText(tx.date.slice(0, 7)),
      csvText(arabic ? (kindArabic[tx.kind] ?? tx.kind) : tx.kind),
      signedAmount,
    ].join(",") + "\r\n"
  );
}
