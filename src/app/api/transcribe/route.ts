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

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    const key = await resolveKey();
    if (!key) {
      return NextResponse.json(
        { error: "No Groq API key. Add one in Settings." },
        { status: 400 }
      );
    }
    if (!(file instanceof Blob) || file.size === 0) {
      return NextResponse.json({ error: "Missing audio file" }, { status: 400 });
    }

    const body = new FormData();
    body.append("file", file, "audio.webm");
    const lang = formData.get("language") as string;
    body.append("model", "whisper-large-v3");
    if (lang && lang !== "auto") {
      body.append("language", lang);
    }

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body,
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Groq transcription failed (${res.status}): ${errText}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    return NextResponse.json({ text: data.text ?? "" });
  } catch (err) {
    console.error("transcribe error:", err);
    return NextResponse.json(
      { error: "Failed to transcribe audio" },
      { status: 500 }
    );
  }
}
