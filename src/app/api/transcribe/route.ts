import { NextResponse } from "next/server";
import { resolveUserKeys } from "@/lib/api-keys";
import { rateLimit, getClientIdentifier } from "@/lib/rate-limit";

export const runtime = "nodejs";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
const ALLOWED_MIME_TYPES = ["audio/webm", "audio/mp4", "audio/mpeg", "audio/wav", "audio/ogg", "audio/x-m4a", "audio/aac", "video/mp4"];
const ALLOWED_LANGUAGES = ["en", "ar", "sq", "auto"];

type TranscribeResult = { ok: true; text: string } | { ok: false; error: string };

async function transcribeWithGroq(key: string, body: FormData): Promise<TranscribeResult> {
  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  });
  if (!res.ok) {
    return { ok: false, error: `Groq transcription failed (${res.status}): ${await res.text()}` };
  }
  const data = await res.json();
  return { ok: true, text: data.text ?? "" };
}

async function transcribeWithGemini(key: string, file: Blob): Promise<TranscribeResult> {
  const buffer = Buffer.from(await file.arrayBuffer());
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                inline_data: {
                  mime_type: file.type || "audio/webm",
                  data: buffer.toString("base64"),
                },
              },
              {
                text: "Transcribe this voice note verbatim in its original language. Output ONLY the transcription text, nothing else.",
              },
            ],
          },
        ],
      }),
    }
  );
  if (!res.ok) {
    return { ok: false, error: `Gemini transcription failed (${res.status}): ${await res.text()}` };
  }
  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("")
    .trim();
  return { ok: true, text };
}

export async function POST(req: Request) {
  try {
    const rl = rateLimit(getClientIdentifier(req) + ":transcribe");
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded, try again later" }, { status: 429 });
    }
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof Blob) || file.size === 0) {
      return NextResponse.json({ error: "Missing audio file" }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: `File too large. Maximum size is ${MAX_FILE_SIZE / (1024 * 1024)}MB` }, { status: 400 });
    }

    const rawMime = (file.type || "").toLowerCase().trim();
    const baseMime = rawMime.split(";")[0].trim();

    // Determine correct filename extension for Whisper API
    let filename = "audio.webm";
    if (baseMime === "audio/mp4" || baseMime === "video/mp4" || baseMime === "audio/x-m4a" || baseMime === "audio/aac") {
      filename = "audio.mp4";
    } else if (baseMime === "audio/wav") {
      filename = "audio.wav";
    } else if (baseMime === "audio/ogg") {
      filename = "audio.ogg";
    } else if (baseMime === "audio/mpeg") {
      filename = "audio.mp3";
    }

    if (baseMime && !ALLOWED_MIME_TYPES.includes(baseMime)) {
      return NextResponse.json({ error: `Unsupported audio format (${baseMime}). Allowed: ${ALLOWED_MIME_TYPES.join(", ")}` }, { status: 400 });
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

    let result: TranscribeResult;
    if (groqKey) {
      const body = new FormData();
      body.append("file", file, filename);
      const langRaw = formData.get("language");
      const lang = typeof langRaw === "string" ? langRaw : "auto";
      if (lang && lang !== "auto" && ALLOWED_LANGUAGES.includes(lang)) body.append("language", lang);
      body.append("model", "whisper-large-v3");
      result = await transcribeWithGroq(groqKey, body);
      if (!result.ok && geminiKey) {
        result = await transcribeWithGemini(geminiKey, file);
      }
    } else {
      result = await transcribeWithGemini(geminiKey, file);
    }

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 502 });
    }
    return NextResponse.json({ text: result.text });
  } catch (err) {
    console.error("transcribe error:", err);
    return NextResponse.json(
      { error: "Failed to transcribe audio" },
      { status: 500 }
    );
  }
}
