export const CATEGORY_ARABIC: Record<string, string> = {
  Food: "أكل وشرب",
  Transportation: "مواصلات",
  Lifestyle: "أسلوب الحياة",
  "Not a necessity": "كماليات",
  Sadqa: "صدقة",
  "Not Settled": "غير مصنف",
  Instalments: "أقساط",
  Installments: "أقساط",
  Bills: "فواتير",
  "Gam'eya": "جمعية",
  Savings: "ادخار",
  "Bank income": "دخل بنكي",
  Pharmacy: "صيدلية",
  Groceries: "بقالة",
  Transfer: "تحويل بين المحافظ",
};

export function categoryLabel(name: string, ar: boolean): string {
  if (!ar) return name;
  return CATEGORY_ARABIC[name] || name;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim()
    .toLowerCase();
}

export function matchingCategoriesForSearch(
  query: string,
  extraNames: string[] = [],
): string[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [];
  const matches = new Set<string>();
  for (const [key, arLabel] of Object.entries(CATEGORY_ARABIC)) {
    if (
      normalizeSearchText(key).includes(needle) ||
      normalizeSearchText(arLabel).includes(needle)
    ) {
      matches.add(key);
    }
  }
  for (const name of extraNames) {
    if (normalizeSearchText(name).includes(needle)) {
      matches.add(name);
    }
  }
  return [...matches];
}
