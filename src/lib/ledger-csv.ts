import type { EntryKind, Transaction } from "./types";

const categoryArabic: Record<string, string> = {
  Food: "أكل وشرب",
  Transportation: "مواصلات",
  Lifestyle: "نمط حياة",
  "Not a necessity": "مش ضروري",
  Sadqa: "صدقة",
  "Not Settled": "غير محدد",
  Instalments: "أقساط",
  Bills: "فواتير",
  "Gam'eya": "جمعية",
  Savings: "ادخار",
  "Bank income": "دخل بنكي",
};
const kindArabic: Record<EntryKind, string> = {
  expense: "مصروف",
  commitment: "التزام",
  transfer: "تحويل",
  receipt: "دخل",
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
    ? ["التاريخ", "الوصف", "الفئة", "المبلغ", "العملة", "الشهر", "نوع القيد"]
    : [
        "Date",
        "Description",
        "Category",
        "Amount",
        "Currency",
        "Month",
        "Kind",
      ];
  return "\uFEFF" + labels.map(csvText).join(",") + "\r\n";
}
export function csvEntry(tx: Transaction, currency: string, arabic = false) {
  return (
    [
      csvText(tx.date),
      csvText(tx.description),
      csvText(arabic ? (categoryArabic[tx.category] ?? tx.category) : tx.category),
      tx.amount.toFixed(2),
      csvText(currency),
      csvText(tx.date.slice(0, 7)),
      csvText(arabic ? (kindArabic[tx.kind] ?? tx.kind) : tx.kind),
    ].join(",") + "\r\n"
  );
}
