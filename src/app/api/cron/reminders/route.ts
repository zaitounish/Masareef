import { createHash, timingSafeEqual } from "node:crypto";
import { dispatchRemindersForDueUsers } from "@/lib/reminders";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function authorizeCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret) {
    return Response.json(
      { error: "Cron secret is not configured." },
      { status: 503, headers },
    );
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const supplied = match?.[1]?.trim() ?? "";
  if (!supplied) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: {
          ...headers,
          "WWW-Authenticate": 'Bearer realm="Masareef Cron"',
        },
      },
    );
  }
  const expectedDigest = sha256(secret);
  const suppliedDigest = sha256(supplied);
  if (
    expectedDigest.length !== suppliedDigest.length ||
    !timingSafeEqual(expectedDigest, suppliedDigest)
  ) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: {
          ...headers,
          "WWW-Authenticate": 'Bearer realm="Masareef Cron"',
        },
      },
    );
  }
  return null;
}

async function handleCron(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;
  try {
    const summary = await dispatchRemindersForDueUsers();
    return Response.json({ ok: true, ...summary }, { status: 200, headers });
  } catch (err) {
    console.error(
      "[cron-reminders-error]",
      err instanceof Error ? err.name : "unknown",
    );
    return Response.json(
      { error: "Could not dispatch reminders." },
      { status: 500, headers },
    );
  }
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
