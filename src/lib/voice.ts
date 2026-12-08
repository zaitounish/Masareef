import { positiveMoney, civilDate } from "./validation";

export type VoiceItem = {
  Amount: number | null;
  Description: string;
  Category: string;
  Date: string;
  DateNeedsReview?: true;
  Kind?: "expense" | "receipt" | "refund";
};

export function geminiEndpoint() {
  const model = encodeURIComponent(
    process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  );
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

/**
 * Selects provider keys for voice requests, falling back to the server-managed
 * Gemini key only when a user has not configured their own keys.
 */
export function selectProviderKeys(
  user: { groqKey: string; geminiKey: string },
  fallbackGeminiKey: string,
) {
  const fallback = fallbackGeminiKey.trim();
  const groqKey = user.groqKey;
  const geminiKey = user.geminiKey || fallback;
  return {
    groqKey,
    geminiKey,
    usingSharedFallback: !groqKey && !user.geminiKey && Boolean(fallback),
  };
}

/** Extracts text parts from a Gemini response while skipping internal thought blocks. */
export function extractGeminiText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || !candidates.length) return "";
  const content = (candidates[0] as { content?: unknown } | undefined)?.content;
  const parts =
    content && typeof content === "object"
      ? (content as { parts?: unknown }).parts
      : null;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter(
      (part): part is { text?: unknown; thought?: unknown } =>
        Boolean(part) &&
        typeof part === "object" &&
        (part as { thought?: unknown }).thought !== true,
    )
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
}

const arabicCategoryMap: Record<string, string> = {
  "أكل وشرب": "Food",
  "اكل وشرب": "Food",
  "طعام": "Food",
  "مواصلات": "Transportation",
  "أسلوب الحياة": "Lifestyle",
  "اسلوب الحياة": "Lifestyle",
  "نمط حياة": "Lifestyle",
  "كماليات": "Not a necessity",
  "مش ضروري": "Not a necessity",
  "صدقة": "Sadqa",
  "صدقه": "Sadqa",
  "غير مصنف": "Not Settled",
  "غير محدد": "Not Settled",
  "أقساط": "Instalments",
  "اقساط": "Instalments",
  "فواتير": "Bills",
  "جمعية": "Gam'eya",
  "جمعيه": "Gam'eya",
};

function parseVoiceAmount(supplied: unknown) {
  let candidate: unknown = supplied;
  if (typeof candidate === "string") {
    const clean = candidate
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .replace(/[,٬\s]/g, "")
      .replace(/٫/g, ".");
    if (/^\d+(?:\.\d+)?$/.test(clean)) candidate = Number(clean);
  }
  if (
    typeof candidate === "number" &&
    Number.isFinite(candidate) &&
    candidate > 0 &&
    candidate <= 999999999999.99
  ) {
    candidate = Math.round(candidate * 100) / 100;
  }
  return positiveMoney.safeParse(candidate);
}

function defaultVoiceCategory(categories: string[]) {
  return categories.includes("Not Settled")
    ? "Not Settled"
    : (categories[0] ?? "Not Settled");
}

function resolveVoiceCategory(raw: unknown, categories: string[]) {
  const fallback = defaultVoiceCategory(categories);
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const exact = categories.find((c) => c.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;
  const mapped = arabicCategoryMap[trimmed] ?? arabicCategoryMap[trimmed.toLowerCase()];
  if (mapped) {
    const matched = categories.find((c) => c.toLowerCase() === mapped.toLowerCase());
    if (matched) return matched;
  }
  return fallback;
}

export function normalizeVoiceDraft(
  raw: string,
  transcript: string,
  categories: string[],
  today: string,
) {
  const data: unknown = JSON.parse(
    raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
  );
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const root = data as Record<string, unknown>;
  const rows = root.Items ?? root.items;
  if (Array.isArray(rows) && rows.length === 0) {
    return {
      Items: [] as VoiceItem[],
      Amount: null,
      Description: "",
      Category: defaultVoiceCategory(categories),
      Date: today,
    };
  }
  const objects = Array.isArray(rows) ? rows : [root];
  if (objects.length > 50) return null;
  const items: VoiceItem[] = [];
  for (const row of objects) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      if (objects.length > 1) continue;
      return null;
    }
    const r = row as Record<string, unknown>;
    const supplied = r.Amount ?? r.amount;
    const amount = parseVoiceAmount(supplied);
    const description = r.Description ?? r.description;
    if (
      !amount.success &&
      (typeof description !== "string" || !description.trim())
    ) {
      if (objects.length > 1) continue;
      return null;
    }
    const category = r.Category ?? r.category;
    const suppliedDate = Object.hasOwn(r, "Date") ? r.Date : r.date;
    const date = civilDate.safeParse(suppliedDate);
    const rawKind = r.Kind ?? r.kind;
    let kind: "receipt" | "refund" | undefined;
    if (typeof rawKind === "string") {
      const lowered = rawKind.trim().toLowerCase();
      if (lowered === "receipt" || lowered === "income") kind = "receipt";
      else if (lowered === "refund") kind = "refund";
    }
    items.push({
      Amount: amount.success ? amount.data : null,
      Description: (typeof description === "string" && description.trim()
        ? description.trim()
        : transcript
      ).slice(0, 500),
      Category: resolveVoiceCategory(category, categories),
      Date: date.success ? date.data : today,
      ...(suppliedDate !== undefined &&
        !date.success && { DateNeedsReview: true as const }),
      ...(kind ? { Kind: kind } : {}),
    });
  }
  if (!items.length) return null;
  return {
    Items: items,
    Amount: items.every((item) => item.Amount !== null)
      ? items.reduce((sum, item) => sum + Math.round(item.Amount! * 100), 0) /
        100
      : null,
    Description: items.map((item) => item.Description).join(", "),
    Category: items[0].Category,
    Date: items[0].Date,
  };
}

export type ProviderResponse = {
  ok: boolean;
  status: number;
  data: unknown;
};

export async function providerJsonDetailed(
  url: string,
  request: RequestInit,
): Promise<ProviderResponse> {
  try {
    const response = await fetch(url, {
      ...request,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        data: await response.json().catch(() => null),
      };
    }
    console.error("[voice-provider]", {
      host: new URL(url).host,
      status: response.status,
    });
    return { ok: false, status: response.status, data: null };
  } catch (err) {
    console.error("[voice-provider]", {
      host: new URL(url).host,
      error: err instanceof Error ? err.name : "unknown",
    });
    // Timeouts, network failures and malformed responses can use the backup provider.
    return { ok: false, status: 0, data: null };
  }
}

export async function providerJson(url: string, request: RequestInit) {
  const result = await providerJsonDetailed(url, request);
  return result.ok ? result.data : null;
}

export function voiceError(status: number, code: string, error: string) {
  return Response.json(
    { code, error },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}
