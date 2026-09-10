import { NextResponse } from "next/server";
import { resolveUserKeys } from "@/lib/api-keys";
import { prisma } from "@/lib/prisma";
import { rateLimit, getClientIdentifier } from "@/lib/rate-limit";

export const runtime = "nodejs";

const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const SUPPORTED_LANGUAGES = ["en", "ar", "sq"];
const ALLOWED_CURRENCIES = ["EGP", "USD", "EUR", "SAR", "AED", "ALL", "GBP"];
const MAX_TEXT_LENGTH = 8000;

const DEFAULT_CATEGORIES = ["Food", "Transportation", "Lifestyle", "Not a necessity", "Sadqa", "Not Settled"];

function categoryListBlock(categories: string[]) {
  return categories.map((c) => `- ${c}`).join("\n");
}

const ARABIC_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from natural Egyptian Arabic voice notes (العامية المصرية الأصيلة).
The voice note can contain ONE single expense OR MULTIPLE distinct expenses in one sentence (e.g. "أكل ب 50 ومواصلات ب 20 وصدقة ب 30", "food 50 and transportation 20 and sadaqah 30").

Return ONLY a JSON object with this EXACT structure:
{
  "Items": [
    {
      "Amount": <number, in ${currency}>,
      "Description": <clean Egyptian Arabic description>,
      "Category": <one of the allowed categories>
    }
  ],
  "Amount": <total sum of all items in ${currency}>,
  "Description": <summary description of all items, or single item description>,
  "Category": <primary category of the largest or first expense>
}

CRITICAL RULES FOR MULTIPLE EXPENSES:
- If the user mentions multiple separate items or categories (e.g. "أكل ب 50 ومواصلات ب 20 وصدقة ب 30" or "food 50, uber 60, supermarket 150"), you MUST separate them into distinct items in the "Items" array! NEVER lump them together into one single item.
- If only one expense is mentioned, "Items" must contain exactly one item.
- "Amount" at root must be the total sum of all items.

Allowed categories (strictly choose from this list for each item):
${categoryListBlock(categories)}

Egyptian Dialect Rules & Slang Numbers:
- "باكو" = 1,000 | "باكويين" = 2,000 | "تلات بواكي" = 3,000 | "نص باكو" = 500
- "أرنب" = 1,000,000 | "نص أرنب" = 500,000
- "مية" = 100 | "ميتين" = 200 | "تلتمية" = 300 | "ربعمية" = 400 | "خمسمية" = 500
- Amount must be a plain number (e.g., 1500, not "1500 EGP").
- Keep Description in clear, natural Egyptian Arabic.
- Sadqa, zakat, or donations go to "Sadqa".
- If the category is unclear or missing, use "Not Settled".
- If it mentions an installment or "قسط", prefer "Instalments" if available.`;

const ENGLISH_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from short English voice notes.
The voice note can contain ONE single expense OR MULTIPLE distinct expenses in one sentence (e.g. "food 50 and transportation 20 and sadaqah 30").

Return ONLY a JSON object with this EXACT structure:
{
  "Items": [
    {
      "Amount": <number, in ${currency}>,
      "Description": <short English summary>,
      "Category": <one of the allowed categories>
    }
  ],
  "Amount": <total sum of all items in ${currency}>,
  "Description": <summary description of all items, or single item description>,
  "Category": <primary category of the largest or first expense>
}

CRITICAL RULES:
- If the user mentions multiple separate purchases or categories (e.g. "food 50 and transportation 20 and sadaqah 30"), you MUST separate them into distinct items in the "Items" array! NEVER aggregate them into one single item.
- If only one expense is mentioned, "Items" must contain exactly one item.
- Amount must be a plain number (no currency symbols).
- If the category is unclear or missing, use "Not Settled".
- Sadqa and charity money goes to "Sadqa".

Allowed categories (strictly choose from this list for each item):
${categoryListBlock(categories)}`;

const ALBANIAN_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from short Albanian voice notes.
Return ONLY a JSON object with this EXACT structure:
{
  "Items": [
    {
      "Amount": <number, in ${currency}>,
      "Description": <përmbledhje e thjeshtë>,
      "Category": <one of the allowed categories>
    }
  ],
  "Amount": <total sum in ${currency}>,
  "Description": <përmbledhje>,
  "Category": <kategoria kryesore>
}

Kategoritë e lejuara:
${categoryListBlock(categories)}`;

const getSystemPrompt = (language: string, currency: string, categories: string[]) => {
  switch (language) {
    case "ar":
      return ARABIC_SYSTEM_PROMPT(currency, categories);
    case "en":
      return ENGLISH_SYSTEM_PROMPT(currency, categories);
    case "sq":
      return ALBANIAN_SYSTEM_PROMPT(currency, categories);
    default:
      return ARABIC_SYSTEM_PROMPT(currency, categories);
  }
};

async function extractWithGroq(
  key: string,
  systemPrompt: string,
  text: string
): Promise<{ ok: boolean; raw?: string; error?: string }> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: text },
      ],
    }),
  });
  if (!res.ok) {
    return { ok: false, error: `Groq extraction failed (${res.status}): ${await res.text()}` };
  }
  const data = await res.json();
  return { ok: true, raw: data.choices?.[0]?.message?.content ?? "" };
}

async function extractWithGemini(
  key: string,
  systemPrompt: string,
  text: string
): Promise<{ ok: boolean; raw?: string; error?: string }> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${systemPrompt}\n\nVoice note:\n${text}` }],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    }
  );
  if (!res.ok) {
    return { ok: false, error: `Gemini extraction failed (${res.status}): ${await res.text()}` };
  }
  const data = await res.json();
  const raw = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("")
    .trim();
  return { ok: true, raw };
}

export async function POST(req: Request) {
  try {
    const rl = rateLimit(getClientIdentifier(req) + ":extract");
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded, try again later" }, { status: 429 });
    }
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const b = body as Record<string, unknown>;
    const text = typeof b.text === "string" ? b.text.trim().slice(0, MAX_TEXT_LENGTH) : "";
    const rawCurrency = typeof b.currency === "string" ? b.currency : "EGP";
    const currency = ALLOWED_CURRENCIES.includes(rawCurrency) ? rawCurrency : "EGP";
    const language = typeof b.language === "string" ? b.language : "ar";

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    if (!SUPPORTED_LANGUAGES.includes(language)) {
      return NextResponse.json(
        { error: `Unsupported language: ${language}. Supported: ${SUPPORTED_LANGUAGES.join(", ")}` },
        { status: 400 }
      );
    }

    const { userId, groqKey, geminiKey } = await resolveUserKeys();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!groqKey && !geminiKey) {
      return NextResponse.json(
        { error: "No API key configured. Add your Groq or Gemini key in Settings." },
        { status: 400 }
      );
    }

    let allowedCategories = [...DEFAULT_CATEGORIES];
    if (userId) {
      const userCategories = await prisma.category.findMany({
        where: { userId },
        select: { name: true },
      });
      allowedCategories = Array.from(
        new Set([...DEFAULT_CATEGORIES, ...userCategories.map((c) => c.name)])
      );
    }

    const systemPrompt = getSystemPrompt(language, currency, allowedCategories);

    let raw = "";
    let lastError = "";

    if (groqKey) {
      const result = await extractWithGroq(groqKey, systemPrompt, text);
      if (result.ok && result.raw) {
        raw = result.raw;
      } else {
        lastError = "AI extraction failed";
      }
    }

    if (!raw && geminiKey) {
      const result = await extractWithGemini(geminiKey, systemPrompt, text);
      if (result.ok && result.raw) {
        raw = result.raw;
      } else if (result.error) {
        lastError = lastError ? `${lastError} | AI extraction failed` : "AI extraction failed";
      }
    }

    if (!raw) {
      return NextResponse.json(
        { error: lastError || "Extraction failed" },
        { status: 502 }
      );
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      try {
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) parsed = JSON.parse(match[0]);
        else return NextResponse.json({ error: "Model returned invalid JSON" }, { status: 502 });
      } catch {
        return NextResponse.json({ error: "Model returned invalid JSON" }, { status: 502 });
      }
    }

    // Parse Items array if multiple items were extracted
    const rawItems = Array.isArray(parsed.Items)
      ? parsed.Items
      : Array.isArray(parsed.items)
      ? parsed.items
      : [];
    const items: Array<{ Amount: number; Description: string; Category: string }> = [];

    for (const item of rawItems) {
      if (typeof item === "object" && item !== null) {
        const itemObj = item as Record<string, unknown>;
        const itemAmt = Number(itemObj.Amount ?? itemObj.amount ?? 0);
        const itemDesc =
          typeof itemObj.Description === "string"
            ? itemObj.Description
            : typeof itemObj.description === "string"
            ? itemObj.description
            : "";
        let itemCat = String(itemObj.Category ?? itemObj.category ?? "").trim();
        if (!allowedCategories.includes(itemCat)) itemCat = "Not Settled";

        if (Number.isFinite(itemAmt) && itemAmt > 0) {
          items.push({
            Amount: itemAmt,
            Description: itemDesc || text,
            Category: itemCat,
          });
        }
      }
    }

    let totalAmount = Number(parsed.Amount ?? parsed.amount ?? 0);
    if (items.length > 0) {
      const calculatedSum = items.reduce((sum, i) => sum + i.Amount, 0);
      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        totalAmount = calculatedSum;
      }
    }

    const description =
      typeof parsed.Description === "string"
        ? parsed.Description
        : typeof parsed.description === "string"
        ? parsed.description
        : items.map((i) => i.Description).join("، ") || text;

    let category = String(parsed.Category ?? parsed.category ?? "").trim();
    if (!allowedCategories.includes(category)) {
      category = items[0]?.Category || "Not Settled";
    }

    // If model didn't return an Items array but returned a valid single amount, wrap it
    if (items.length === 0 && Number.isFinite(totalAmount) && totalAmount > 0) {
      items.push({
        Amount: totalAmount,
        Description: description,
        Category: category,
      });
    }

    return NextResponse.json({
      Amount: Number.isFinite(totalAmount) ? totalAmount : 0,
      Description: description,
      Category: category,
      Items: items,
    });
  } catch (err) {
    console.error("extract error:", err);
    return NextResponse.json(
      { error: "Failed to extract expense details" },
      { status: 500 }
    );
  }
}
