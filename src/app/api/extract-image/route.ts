import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/session";
import { resolveUserKeys } from "@/lib/api-keys";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { ensureCategories, LedgerError } from "@/lib/finance-db";
import { assertSameOrigin } from "@/lib/finance-http";
import { cairoDate } from "@/lib/finance";
import { civilDate } from "@/lib/validation";
import {
  extractGeminiText,
  geminiEndpoint,
  normalizeVoiceDraft,
  providerJsonDetailed,
  voiceError,
} from "@/lib/voice";

export const runtime = "nodejs";
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_BYTES + 65_536;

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
    if (!id) {
      return voiceError(401, "unauthorized", "Sign in to scan a receipt.");
    }
    const tooLarge = () =>
      voiceError(
        413,
        "image_size",
        "This image is too large. Choose an image up to 5 MB.",
      );
    if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) {
      return tooLarge();
    }

    const form = await readBoundedFormData(req);
    const file = form?.get("file");
    if (!(file instanceof Blob) || !file.size) {
      return voiceError(
        400,
        "missing_image",
        "Choose a receipt or screenshot image.",
      );
    }
    if (file.size > MAX_BYTES) return tooLarge();

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    if (rawBuffer.byteLength > MAX_BYTES) return tooLarge();

    let normalized: Buffer;
    try {
      const image = sharp(rawBuffer, {
        limitInputPixels: 24_000_000,
        failOn: "error",
      });
      const metadata = await image.metadata();
      if (
        !metadata.format ||
        !["jpeg", "png", "webp"].includes(metadata.format)
      ) {
        return voiceError(
          415,
          "image_format",
          "Choose a JPEG, PNG or WebP image.",
        );
      }
      normalized = await image
        .rotate()
        .resize({
          width: 1600,
          height: 1600,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 82 })
        .toBuffer();
    } catch {
      return voiceError(
        415,
        "image_format",
        "Choose a valid JPEG, PNG or WebP image.",
      );
    }

    const rawLang = form?.get("language");
    const language = rawLang === "en" ? "en" : "ar";
    const rawDate = form?.get("date");
    const parsedDate = civilDate.safeParse(
      typeof rawDate === "string" && rawDate ? rawDate : cairoDate(),
    );
    const today = parsedDate.success ? parsedDate.data : cairoDate();

    const keys = await resolveUserKeys(id);
    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
    if (!keys.geminiKey) {
      return voiceError(
        400,
        "missing_key",
        "Configure a Gemini key in Account.",
      );
    }

    const quota = await rateLimit(
      "extract-image",
      id,
      keys.usingSharedFallback ? 20 : 60,
    );
    if (!quota.allowed) return limitedResponse(quota.retryAfter);

    let sharedQuotaChecked = false;
    const ensureSharedQuota = async () => {
      if (sharedQuotaChecked) return null;
      const sharedQuota = await rateLimit("extraction-shared", "global", 200);
      if (!sharedQuota.allowed) return limitedResponse(sharedQuota.retryAfter);
      sharedQuotaChecked = true;
      return null;
    };

    if (
      keys.usingSharedFallback ||
      (Boolean(serverGeminiKey) && keys.geminiKey === serverGeminiKey)
    ) {
      const limitErr = await ensureSharedQuota();
      if (limitErr) return limitErr;
    }

    await ensureCategories(prisma, id);
    const categories = (
      await prisma.category.findMany({
        where: { userId: id, archived: false },
        select: { name: true },
      })
    ).map((row) => row.name);

    const prompt = `Extract transaction drafts from this receipt, InstaPay transfer screenshot, or bank notification screenshot in ${language === "ar" ? "Egyptian Arabic" : "English"}. Return JSON with an Items array.
Each separate item has Amount (positive number or null for an unclear or missing amount), Description (merchant, recipient, or brief summary), Category, Date (YYYY-MM-DD), and Kind ("expense", "receipt", or "refund").
Use Kind = "expense" by default for purchases, POS receipts, bills, or outgoing transfers; Kind = "receipt" for incoming transfers or money received; Kind = "refund" for refunds or cashback.
Use ${today} if no date is shown. If a date is visible but ambiguous, set Date to null.
Amounts are in ${keys.currency} unless another currency is explicitly shown. Do not invent amounts, dates, or merchants.
Select a category from ${JSON.stringify(categories)}. Charity is Sadqa. Unclear categories use Not Settled.`;

    const base64Image = normalized.toString("base64");
    async function callGemini(apiKey: string) {
      return providerJsonDetailed(geminiEndpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  inline_data: {
                    mime_type: "image/jpeg",
                    data: base64Image,
                  },
                },
                {
                  text: "Extract the transaction items from this image as JSON.",
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json" },
        }),
      });
    }

    function normalize(raw: unknown) {
      if (typeof raw !== "string" || !raw.trim()) return null;
      try {
        return normalizeVoiceDraft(raw, "", categories, today);
      } catch {
        return null;
      }
    }

    let draft = null;
    let personalAuthFailed = false;
    const res = await callGemini(keys.geminiKey);
    if (res.ok) {
      draft = normalize(extractGeminiText(res.data));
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
          draft = normalize(extractGeminiText(fallbackRes.data));
        }
      }
    }

    if (!draft) {
      return voiceError(
        502,
        "extraction",
        "The image could not be read. Enter the expense manually.",
      );
    }
    if (!draft.Items.length) {
      return voiceError(
        422,
        "no_expense",
        "No transaction was detected in that image.",
      );
    }

    return Response.json(
      personalAuthFailed
        ? { ...draft, warning: "personal_key_auth_failed" }
        : draft,
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof LedgerError) {
      return voiceError(
        err.status,
        err.status === 413 ? "image_size" : "forbidden",
        err.message,
      );
    }
    console.error(
      "[extract-image-error]",
      err instanceof Error ? err.name : "unknown",
    );
    return voiceError(
      503,
      "unavailable",
      "Image scanning is temporarily unavailable.",
    );
  }
}
