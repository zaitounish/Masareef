import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/session";
import { resolveUserKeys } from "@/lib/api-keys";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { LedgerError } from "@/lib/finance-db";
import { assertSameOrigin, readJsonBody } from "@/lib/finance-http";

export const runtime = "nodejs";

const requestSchema = z
  .object({
    provider: z.enum(["groq", "gemini"]),
    key: z.string().trim().min(10).max(1024).optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const id = await getUserId();
    if (!id) {
      return Response.json(
        { ok: false, status: 401, code: "unauthorized", error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const quota = await rateLimit("integration-test", id, 20);
    if (!quota.allowed) return limitedResponse(quota.retryAfter);

    const parsedBody = await readJsonBody(req, 8_192);
    const parsed = requestSchema.safeParse(parsedBody);
    if (!parsed.success) {
      return Response.json(
        {
          ok: false,
          status: 400,
          code: "invalid_request",
          error: "Invalid integration test request.",
        },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const { provider, key } = parsed.data;
    let apiKey = key ?? "";
    if (!apiKey) {
      const saved = await prisma.user.findUniqueOrThrow({
        where: { id },
        select: { groqKey: true, geminiKey: true },
      });
      const hasSaved =
        provider === "groq" ? Boolean(saved.groqKey) : Boolean(saved.geminiKey);
      if (!hasSaved) {
        return Response.json(
          { ok: false, status: 400, code: "missing_key" },
          { status: 400, headers: { "Cache-Control": "private, no-store" } },
        );
      }
      const resolved = await resolveUserKeys(id);
      apiKey = provider === "groq" ? resolved.groqKey : resolved.geminiKey;
    }

    if (!apiKey) {
      return Response.json(
        { ok: false, status: 400, code: "missing_key" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    let response: Response;
    try {
      response =
        provider === "groq"
          ? await fetch("https://api.groq.com/openai/v1/models", {
              method: "GET",
              headers: { Authorization: `Bearer ${apiKey}` },
              cache: "no-store",
              signal: AbortSignal.timeout(10_000),
            })
          : await fetch(
              "https://generativelanguage.googleapis.com/v1beta/models",
              {
                method: "GET",
                headers: { "x-goog-api-key": apiKey },
                cache: "no-store",
                signal: AbortSignal.timeout(10_000),
              },
            );
    } catch {
      return Response.json(
        { ok: false, status: 0, code: "unreachable" },
        { status: 200, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (response.ok) {
      return Response.json(
        { ok: true },
        { status: 200, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const code =
      response.status === 401 || response.status === 403
        ? "invalid_key"
        : "unreachable";
    return Response.json(
      { ok: false, status: response.status, code },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof LedgerError) {
      return Response.json(
        { ok: false, status: err.status, code: "forbidden", error: err.message },
        { status: err.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (err instanceof SyntaxError) {
      return Response.json(
        { ok: false, status: 400, code: "invalid_json", error: "Invalid JSON" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return Response.json(
      { ok: false, status: 500, code: "unreachable" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
