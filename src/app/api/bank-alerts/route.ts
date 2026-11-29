import { isIP } from "node:net";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { limitedResponse, rateLimit } from "@/lib/rate-limit";
import {
  bankBearer,
  bankTokenHash,
  normalizeBankSender,
} from "@/lib/bank-device-auth";
import { receiveBankMessage } from "@/lib/bank-import";

export const runtime = "nodejs";

const MAX_BYTES = 8192;
const eventIdentifier = z.union([
  z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:+/-]{0,127}$/),
  z.number().int().safe().nonnegative().transform(String),
]);
const receiptTime = z
  .union([
    z.iso.datetime({ offset: true }).max(40),
    // Some automation apps supply the original SMS timestamp as Unix seconds or milliseconds.
    z
      .number()
      .int()
      .min(1_000_000_000)
      .max(9_999_999_999_999)
      .transform((n) =>
        new Date(n < 10_000_000_000 ? n * 1000 : n).toISOString(),
      ),
  ])
  .refine((value) => Number.isFinite(Date.parse(value)))
  .transform((value) => new Date(value).toISOString());
const payload = z
  .object({
    sender: z.string().max(64),
    text: z.string().min(1).max(2000),
    eventId: eventIdentifier.optional(),
    receivedAt: receiptTime.optional(),
  })
  .strict();

function reply(status: number, code: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (status === 401)
    headers.set("WWW-Authenticate", 'Bearer realm="Masareef"');
  return Response.json({ accepted: status === 202, code }, { status, headers });
}

function isLoopback(hostname: string) {
  return (
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]"
  );
}

function secureTransport(url: URL, request: Request) {
  if (url.protocol === "https:") return true;
  if (
    url.protocol !== "http:" ||
    process.env.VERCEL ||
    !isLoopback(url.hostname)
  )
    return false;
  // Next can construct its Request URL with the server's local bind address.
  const host = request.headers.get("host");
  if (!host) return true;
  try {
    return isLoopback(new URL("http://" + host).hostname);
  } catch {
    return false;
  }
}

class InvalidBody extends Error {
  constructor(readonly status: number) {
    super("Invalid request body");
  }
}

async function readBody(request: Request) {
  const size = request.headers.get("content-length");
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > MAX_BYTES))
    throw new InvalidBody(413);
  const reader = request.body?.getReader();
  if (!reader) throw new InvalidBody(400);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new InvalidBody(413);
      }
      chunks.push(value);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.concat(chunks, bytes),
      ),
    ) as unknown;
  } catch (error) {
    if (error instanceof InvalidBody) throw error;
    throw new InvalidBody(400);
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    if (
      !secureTransport(url, request) ||
      url.search ||
      url.username ||
      url.password
    )
      return reply(400, "invalid_endpoint");
    const token = bankBearer(request.headers.get("authorization"));
    if (!token) return reply(401, "invalid_device");

    const ip = process.env.VERCEL
      ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
      : process.env.TRUST_PROXY_IP === "1"
        ? request.headers.get("x-forwarded-for")?.split(",")[0].trim()
        : undefined;
    // A fixed fallback limits anonymous lookups without allocating a quota bucket per unknown token.
    const network = await rateLimit(
      "bank-intake-network",
      ip && isIP(ip) ? ip : "shared",
      1200,
    );
    if (!network.allowed) return limitedResponse(network.retryAfter);
    const device = await prisma.bankDeviceToken.findUnique({
      where: { tokenHash: bankTokenHash(token) },
      select: { id: true, userId: true, revokedAt: true, allowedSenders: true },
    });
    if (!device || device.revokedAt) return reply(401, "invalid_device");
    const activity = await rateLimit("bank-intake-device", device.id, 120);
    if (!activity.allowed) return limitedResponse(activity.retryAfter);
    const ownerQuota = await rateLimit(
      "bank-intake-account",
      device.userId,
      360,
    );
    if (!ownerQuota.allowed) return limitedResponse(ownerQuota.retryAfter);

    const media = request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    const encoding = request.headers
      .get("content-encoding")
      ?.trim()
      .toLowerCase();
    if (media !== "application/json" || (encoding && encoding !== "identity"))
      return reply(415, "unsupported_media");
    const parsed = payload.safeParse(await readBody(request));
    if (!parsed.success) return reply(400, "invalid_request");
    const { sender: input, text, receivedAt, eventId } = parsed.data;
    const sender = normalizeBankSender(input);
    if (!sender || !device.allowedSenders.includes(sender))
      return reply(403, "sender_denied");
    const headerId = request.headers.get("idempotency-key");
    if (
      headerId !== null &&
      (!eventIdentifier.safeParse(headerId).success ||
        (eventId && headerId !== eventId))
    )
      return reply(400, "invalid_event_id");
    const result = await receiveBankMessage(
      device.userId,
      { sender, text, receivedAt },
      {
        source: "device",
        deviceId: device.id,
        token,
        eventId: eventId ?? headerId ?? undefined,
      },
    );
    if (result.status === "ignored") return reply(422, "ignored_message");
    return reply(202, "received");
  } catch (error) {
    if (error instanceof InvalidBody)
      return reply(
        error.status,
        error.status === 413 ? "request_too_large" : "invalid_request",
      );
    if (error instanceof Error && "status" in error) {
      if (error.status === 401 || error.status === 404)
        return reply(401, "invalid_device");
      if (error.status === 403) return reply(403, "device_denied");
      if (error.status === 409) return reply(409, "intake_conflict");
      if (error.status === 400 || error.status === 422)
        return reply(422, "ignored_message");
    }
    // Provider and database diagnostics can include request values. Only static responses leave this route.
    console.error("[bank-alerts-error]", error instanceof Error ? error.name : "unknown");
    return reply(503, "intake_unavailable");
  }
}
