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

const ARABIC_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from short Egyptian Arabic voice notes.
Return ONLY a JSON object with exactly these keys:
{"Amount": <number, in ${currency}, 0 if not mentioned>, "Description": <short English summary>, "Category": <one of the allowed categories>}

Allowed categories (choose exactly one, strictly):
${categoryListBlock(categories)}

Rules:
- Amount must be a plain number (no currency symbols).
- If the category is unclear or missing, use "Not Settled".
- Sadqa and charity money goes to "Sadqa".
- If the person is unsure whether an amount was paid or returned, use "Not Settled"`;

const ENGLISH_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from short English voice notes.
Return ONLY a JSON object with exactly these keys:
{"Amount": <number, in ${currency}, 0 if not mentioned>, "Description": <short English summary>, "Category": <one of the allowed categories>}

Allowed categories (choose exactly one, strictly):
${categoryListBlock(categories)}

Rules:
- Amount must be a plain number (no currency symbols).
- If the category is unclear or missing, use "Not Settled".
- Sadqa and charity money goes to "Sadqa".
- If the person is unsure whether an amount was paid or returned, use "Not Settled"`;

const ALBANIAN_SYSTEM_PROMPT = (currency: string, categories: string[]) => `You extract expense details from short Albanian voice notes.
Çdo rezultat duhet të zgjidhet në formatin JSON me këtë çelës saktë:
{"Amount": <number, në ${currency}, 0 nëse nuk përmendet>, "Description": <përmbledhje e thjeshtë në anglisht>, "Category": <një nga kategoritë e lejuara>}

Kategoritë e lejuara (zgjidh vetëm një, rreptësisht):
${categoryListBlock(categories)}

Rregulla:
- Amounti duhet të jetë numër i thjeshtë (pa simbole valute).
- Nëse kategoria është e paqartë ose mungon, përdor "Not Settled".
- Sadqa dhe paratë e bamirësisë shkojnë te "Sadqa".
- Nëse personi nuk është i sigurt nëse shuma është paguar apo kthyer, përdor "Not Settled"`;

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

    const amount = Number(parsed.Amount ?? parsed.amount ?? 0);
    const description =
      typeof parsed.Description === "string"
        ? parsed.Description
        : typeof parsed.description === "string"
          ? parsed.description
          : text;
    let category = String(parsed.Category ?? parsed.category ?? "").trim();
    if (!allowedCategories.includes(category)) {
      category = "Not Settled";
    }

    return NextResponse.json({
      Amount: Number.isFinite(amount) ? amount : 0,
      Description: description,
      Category: category,
    });
  } catch (err) {
    console.error("extract error:", err);
    return NextResponse.json(
      { error: "Failed to extract expense details" },
      { status: 500 }
    );
  }
}
