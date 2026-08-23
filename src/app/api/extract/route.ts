import { NextResponse } from "next/server";
import { auth } from "@/lib/session";

export const runtime = "nodejs";

// ── Auth + key resolution ─────────────────────────────────────────────────────
async function resolveKey() {
  const serverKey = process.env.GROQ_API_KEY;
  if (serverKey) return serverKey;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return "";
  const { prisma } = await import("@/lib/prisma");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { groqKey: true, geminiKey: true } });
  // Try Groq key first, then Gemini key
  if (user?.groqKey) return user.groqKey;
  return user?.geminiKey ?? "";
}

const SUPPORTED_LANGUAGES = ["en", "ar", "sq"];

const ARABIC_SYSTEM_PROMPT = (currency: string) => `You extract expense details from short Egyptian Arabic voice notes.
Return ONLY a JSON object with exactly these keys:
{"Amount": <number, in ${currency}, 0 if not mentioned>, "Description": <short English summary>, "Category": <one of the allowed categories>}

Allowed categories (choose exactly one, strictly):
- Food
- Transportation
- Lifestyle
- Not a necessity
- Sadqa
- Not Settled

Rules:
- Amount must be a plain number (no currency symbols).
- If the category is unclear or missing, use "Not Settled".
- Sadqa and charity money goes to "Sadqa".
- If the person is unsure whether an amount was paid or returned, use "Not Settled"`;

const ENGLISH_SYSTEM_PROMPT = (currency: string) => `You extract expense details from short English voice notes.
Return ONLY a JSON object with exactly these keys:
{"Amount": <number, in ${currency}, 0 if not mentioned>, "Description": <short English summary>, "Category": <one of the allowed categories>}

Allowed categories (choose exactly one, strictly):
- Food
- Transportation
- Lifestyle
- Not a necessity
- Sadqa
- Not Settled

Rules:
- Amount must be a plain number (no currency symbols).
- If the category is unclear or missing, use "Not Settled".
- Sadqa and charity money goes to "Sadqa".
- If the person is unsure whether an amount was paid or returned, use "Not Settled"`;

const ALBANIAN_SYSTEM_PROMPT = (currency: string) => `You extract expense details from short Albanian voice notes.
Çdo rezultat duhet të zgjidhet në formatin JSON me këtë çelësim exact:
{"Amount": <number, në ${currency}, 0 nëse jo i shpeshuar>, "Description": <summary angleshkë të thjeshtë>, "Category": <një prej kategorive permitë>}

Kategorite allowed (zgjedhni të njëjtën, vetëm e njëjtë):
- Food
- Transportation
- Lifestyle
- Not a necessity
- Sadqa
- Not Settled

Rregull:
- Amounti duhet të jetë numër i thjeshtë (nuk përfshij symbole valute).
- Nëse kategori i keqenangtësisht ose i mungosur, përdorni "Not Settled".
- Sadqa dhe shpenzurë charity japemi "Sadqa".
- Nëse persona është duke pakëngjallur nëse amount i pagesë payet ose kthehet, përdorni "Not Settled"`;

const getSystemPrompt = (language: string, currency: string) => {
  switch (language) {
    case "ar":
      return ARABIC_SYSTEM_PROMPT(currency);
    case "en":
      return ENGLISH_SYSTEM_PROMPT(currency);
    case "sq":
      return ALBANIAN_SYSTEM_PROMPT(currency);
    default:
      return ARABIC_SYSTEM_PROMPT(currency);
  }
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const currency = typeof body.currency === "string" ? body.currency : "EGP";
    const language = typeof body.language === "string" ? body.language : "ar";

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    if (!SUPPORTED_LANGUAGES.includes(language)) {
      return NextResponse.json(
        { error: `Unsupported language: ${language}. Supported: ${SUPPORTED_LANGUAGES.join(", ")}` },
        { status: 400 }
      );
    }

    const key = await resolveKey();
    if (!key) {
      return NextResponse.json(
        { error: "No Groq API key. Add one in Settings." },
        { status: 400 }
      );
    }

    const systemPrompt = getSystemPrompt(language, currency);

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-specdec",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: text },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Groq extraction failed (${res.status}): ${errText}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content ?? "";
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
      else return NextResponse.json({ error: "Model returned invalid JSON" }, { status: 502 });
    }

    const amount = Number(parsed.Amount ?? parsed.amount ?? 0);
    const description =
      typeof parsed.Description === "string"
        ? parsed.Description
        : typeof parsed.description === "string"
          ? parsed.description
          : text;
    const defaultCategories = ["Food", "Transportation", "Lifestyle", "Not a necessity", "Sadqa", "Not Settled"];
    let category = String(parsed.Category ?? parsed.category ?? "").trim();
    if (!defaultCategories.includes(category)) {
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
