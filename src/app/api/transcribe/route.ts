import { getUserId } from "@/lib/session";
import { resolveUserKeys } from "@/lib/api-keys";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { assertSameOrigin } from "@/lib/finance-http";
import { LedgerError } from "@/lib/finance-db";
import {
  extractGeminiText,
  geminiEndpoint,
  providerJsonDetailed,
  voiceError,
} from "@/lib/voice";

export const runtime = "nodejs";
const MAX_BYTES = 4_000_000;
const MAX_BODY_BYTES = MAX_BYTES + 65_536;
const extensions: Record<string, string> = {
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/mp4": "mp4",
  "video/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/aac": "aac",
};
const geminiMime: Record<string, string> = {
  "video/webm": "audio/webm",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/x-wav": "audio/wav",
};

function hasSafeAudioBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // Reject obvious non-audio payloads (HTML/SVG/JSON/PDF/executables).
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 8));
  if (/^(?:<!|<html|<svg|\s*[{\[]|%PDF|MZ|\x7fELF|#\s*!)/i.test(head))
    return false;
  if (bytes.length < 12) return true;
  // WebM/MKV EBML, Ogg, WAV/RIFF, MP4/M4A ftyp, ID3/MP3, ADTS AAC, FLAC.
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  )
    return true;
  if (head.startsWith("OggS") || head.startsWith("RIFF") || head.startsWith("fLaC"))
    return true;
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  )
    return true;
  if (head.startsWith("ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
    return true;
  return false;
}

async function readBoundedFormData(req: Request): Promise<FormData | null> {
  if (!req.body) return req.formData().catch(() => null);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new LedgerError("Request body is too large", 413);
      }
      chunks.push(value);
    }
    const headers = new Headers();
    const contentType = req.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    return await new Response(Buffer.concat(chunks, total), { headers })
      .formData()
      .catch(() => null);
  } finally {
    reader.releaseLock();
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const id = await getUserId();
    if (!id)
      return voiceError(
        401,
        "unauthorized",
        "Sign in to transcribe a recording.",
      );
    const tooLarge = () =>
      voiceError(
        413,
        "audio_size",
        "This recording is too large. Record a shorter note.",
      );
    if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES)
      return tooLarge();
    const form = await readBoundedFormData(req);
    const file = form?.get("file");
    if (!(file instanceof Blob) || !file.size)
      return voiceError(400, "missing_audio", "Choose a recording.");
    if (file.size > MAX_BYTES) return tooLarge();
    const mime = file.type.toLowerCase().split(";")[0].trim();
    if (!extensions[mime])
      return voiceError(
        415,
        "audio_format",
        "This audio format is unsupported.",
      );
    const audioBytes = new Uint8Array(await file.arrayBuffer());
    if (!hasSafeAudioBytes(audioBytes))
      return voiceError(
        415,
        "audio_format",
        "This audio format is unsupported.",
      );
    const keys = await resolveUserKeys(id);
    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
    if (!keys.groqKey && !keys.geminiKey)
      return voiceError(
        400,
        "missing_key",
        "Configure a voice provider in Account.",
      );
    const quota = await rateLimit(
      "transcription",
      id,
      keys.usingSharedFallback ? 20 : 60,
    );
    if (!quota.allowed) return limitedResponse(quota.retryAfter);
    let sharedQuotaChecked = false;
    if (keys.usingSharedFallback) {
      const sharedQuota = await rateLimit(
        "transcription-shared",
        "global",
        200,
      );
      if (!sharedQuota.allowed) return limitedResponse(sharedQuota.retryAfter);
      sharedQuotaChecked = true;
    }
    const ensureSharedQuota = async () => {
      if (sharedQuotaChecked) return null;
      const sharedQuota = await rateLimit(
        "transcription-shared",
        "global",
        200,
      );
      if (!sharedQuota.allowed) return limitedResponse(sharedQuota.retryAfter);
      sharedQuotaChecked = true;
      return null;
    };
    async function callGemini(apiKey: string) {
      return providerJsonDetailed(geminiEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inline_data: {
                    mime_type: geminiMime[mime] ?? mime,
                    data: Buffer.from(audioBytes).toString("base64"),
                  },
                },
                {
                  text: "Transcribe the recording verbatim in its original language. Return only the words spoken.",
                },
              ],
            },
          ],
        }),
      });
    }
    let text = "";
    let personalAuthFailed = false;
    if (keys.groqKey) {
      const body = new FormData();
      body.append("file", file, `note.${extensions[mime]}`);
      body.append("model", "whisper-large-v3");
      const language = form?.get("language");
      if (typeof language === "string" && ["en", "ar"].includes(language))
        body.append("language", language);
      const res = await providerJsonDetailed(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        {
          method: "POST",
          body,
          headers: { Authorization: `Bearer ${keys.groqKey}` },
        },
      );
      if (!res.ok && (res.status === 401 || res.status === 403)) {
        personalAuthFailed = true;
      }
      if (res.ok) {
        const data = res.data as { text?: unknown } | null;
        if (typeof data?.text === "string") text = data.text.trim();
      }
    }
    if (!text && keys.geminiKey) {
      const usingServerKey =
        Boolean(serverGeminiKey) &&
        keys.geminiKey === serverGeminiKey &&
        !keys.usingSharedFallback;
      if (usingServerKey) {
        const limitErr = await ensureSharedQuota();
        if (limitErr) return limitErr;
      }
      const res = await callGemini(keys.geminiKey);
      if (res.ok) {
        text = extractGeminiText(res.data).trim();
      } else if (
        (res.status === 401 || res.status === 403) &&
        keys.geminiKey !== serverGeminiKey
      ) {
        personalAuthFailed = true;
        if (serverGeminiKey) {
          const limitErr = await ensureSharedQuota();
          if (limitErr) return limitErr;
          const fallbackRes = await callGemini(serverGeminiKey);
          if (fallbackRes.ok) {
            text = extractGeminiText(fallbackRes.data).trim();
          }
        }
      }
    }
    if (!text)
      return voiceError(
        502,
        "transcription",
        "The recording could not be transcribed.",
      );
    return Response.json(
      personalAuthFailed
        ? { text, warning: "personal_key_auth_failed" }
        : { text },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof LedgerError)
      return voiceError(err.status, err.status === 413 ? "audio_size" : "forbidden", err.message);
    console.error("[transcribe-error]", err instanceof Error ? err.name : "unknown");
    return voiceError(
      503,
      "unavailable",
      "Transcription is temporarily unavailable.",
    );
  }
}
