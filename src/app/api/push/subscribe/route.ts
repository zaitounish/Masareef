import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/session";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { LedgerError } from "@/lib/finance-db";
import { assertSameOrigin, readJsonBody } from "@/lib/finance-http";
import { getVapidConfig } from "@/lib/reminders";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };

const httpsEndpointSchema = z
  .string()
  .trim()
  .min(10)
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        Boolean(url.hostname) &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "Push endpoint must be a valid HTTPS URL.");

const subscribePayloadSchema = z.union([
  z.object({
    endpoint: httpsEndpointSchema,
    keys: z.object({
      p256dh: z.string().trim().min(10).max(512),
      auth: z.string().trim().min(6).max(256),
    }),
  }),
  z.object({
    endpoint: httpsEndpointSchema,
    p256dh: z.string().trim().min(10).max(512),
    auth: z.string().trim().min(6).max(256),
  }),
]);

const deletePayloadSchema = z.object({
  endpoint: httpsEndpointSchema.optional(),
});

export async function GET(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers });
    }
    const vapid = getVapidConfig();
    const url = new URL(req.url);
    const endpoint = url.searchParams.get("endpoint")?.trim() || undefined;
    const count = await prisma.pushSubscription.count({
      where: endpoint ? { userId, endpoint } : { userId },
    });
    return Response.json(
      {
        configured: Boolean(vapid),
        publicKey: vapid?.publicKey ?? null,
        subscribed: count > 0,
      },
      { status: 200, headers },
    );
  } catch {
    return Response.json(
      { error: "Could not check push subscription." },
      { status: 500, headers },
    );
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const userId = await getUserId();
    if (!userId) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers });
    }
    const quota = await rateLimit("push-subscribe", userId, 30);
    if (!quota.allowed) return limitedResponse(quota.retryAfter);

    const raw = await readJsonBody(req, 8_192);
    const parsed = subscribePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Invalid push subscription payload.",
        },
        { status: 400, headers },
      );
    }

    const endpoint = parsed.data.endpoint;
    const p256dh =
      "keys" in parsed.data ? parsed.data.keys.p256dh : parsed.data.p256dh;
    const auth =
      "keys" in parsed.data ? parsed.data.keys.auth : parsed.data.auth;
    const userAgent = req.headers.get("user-agent")?.slice(0, 500) ?? null;

    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId,
        endpoint,
        p256dh,
        auth,
        userAgent,
      },
      update: {
        userId,
        p256dh,
        auth,
        userAgent,
      },
    });

    return Response.json({ ok: true, subscribed: true }, { status: 200, headers });
  } catch (err) {
    if (err instanceof LedgerError) {
      return Response.json(
        { error: err.message },
        { status: err.status, headers },
      );
    }
    if (err instanceof SyntaxError) {
      return Response.json({ error: "Invalid JSON" }, { status: 400, headers });
    }
    console.error(
      "[push-subscribe-error]",
      err instanceof Error ? err.name : "unknown",
    );
    return Response.json(
      { error: "Could not save push subscription." },
      { status: 500, headers },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const userId = await getUserId();
    if (!userId) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers });
    }
    const quota = await rateLimit("push-subscribe", userId, 30);
    if (!quota.allowed) return limitedResponse(quota.retryAfter);

    let endpoint: string | undefined;
    const contentLength = req.headers.get("content-length");
    if (req.body && contentLength !== "0") {
      const rawText = (await req.text()).trim();
      if (rawText) {
        if (rawText.length > 8_192) {
          return Response.json(
            { error: "Request body is too large" },
            { status: 413, headers },
          );
        }
        const parsedJson = JSON.parse(rawText) as unknown;
        const parsed = deletePayloadSchema.safeParse(parsedJson);
        if (!parsed.success) {
          return Response.json(
            { error: "Invalid unsubscribe payload." },
            { status: 400, headers },
          );
        }
        endpoint = parsed.data.endpoint;
      }
    }

    await prisma.pushSubscription.deleteMany({
      where: endpoint ? { userId, endpoint } : { userId },
    });
    const remaining = await prisma.pushSubscription.count({
      where: { userId },
    });
    return Response.json(
      { ok: true, subscribed: remaining > 0 },
      { status: 200, headers },
    );
  } catch (err) {
    if (err instanceof LedgerError) {
      return Response.json(
        { error: err.message },
        { status: err.status, headers },
      );
    }
    if (err instanceof SyntaxError) {
      return Response.json({ error: "Invalid JSON" }, { status: 400, headers });
    }
    console.error(
      "[push-unsubscribe-error]",
      err instanceof Error ? err.name : "unknown",
    );
    return Response.json(
      { error: "Could not remove push subscription." },
      { status: 500, headers },
    );
  }
}
