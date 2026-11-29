import { ZodError } from "zod";
import { LedgerError } from "./finance-db";

export function assertSameOrigin(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new LedgerError("Forbidden", 403);
  const origin = req.headers.get("origin");
  if (!origin) return;
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new LedgerError("Forbidden", 403);
  }
  const expected = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!expected || originHost !== expected)
    throw new LedgerError("Forbidden", 403);
}

export async function readJsonBody<T = unknown>(
  req: Request,
  maxBytes = 65_536,
): Promise<T> {
  const media = req.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (
    media &&
    media !== "application/json" &&
    !media.startsWith("text/plain")
  )
    throw new LedgerError("Content-Type must be application/json", 415);
  const length = req.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))
    throw new LedgerError("Request body is too large", 413);
  const reader = req.body?.getReader();
  if (!reader) throw new SyntaxError("Empty request body");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new LedgerError("Request body is too large", 413);
      }
      chunks.push(value);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.concat(chunks, bytes),
      ),
    ) as T;
  } finally {
    reader.releaseLock();
  }
}

export async function financialResponse(work: () => Promise<unknown>) {
  try {
    return Response.json(await work(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof LedgerError)
      return Response.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "private, no-store" } },
      );
    if (error instanceof ZodError)
      return Response.json(
        { error: error.issues.map((i) => i.message).join(", ") },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    if (error instanceof SyntaxError)
      return Response.json(
        { error: "Invalid JSON" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    if (error instanceof Error && error.message === "Unauthorized")
      return Response.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    console.error("[api-error]", error instanceof Error ? error.name : "unknown");
    return Response.json(
      { error: "Could not complete this request" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
