import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";

const HOUR = 3_600_000;

export async function rateLimit(scope: string, subject: string, maximum = 5) {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error("Session secret is not configured.");
  const id = createHmac("sha256", secret)
    .update(scope)
    .update("\0")
    .update(subject)
    .digest("hex");
  const now = new Date();
  const resetAt = new Date((Math.floor(now.getTime() / HOUR) + 1) * HOUR);
  const [bucket] = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("id", "count", "expiresAt") VALUES (${id}, 1, ${resetAt})
    ON CONFLICT ("id") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now}
        THEN 1 ELSE LEAST("RateLimitBucket"."count" + 1, ${maximum + 1}) END,
      "expiresAt" = EXCLUDED."expiresAt"
    RETURNING "count"`;
  if (bucket.count === 1) {
    await prisma.rateLimitBucket.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - 24 * HOUR) } },
    });
  }
  return {
    allowed: bucket.count <= maximum,
    retryAfter: Math.ceil((resetAt.getTime() - now.getTime()) / 1000),
  };
}

export function limitedResponse(retryAfter: number) {
  return Response.json(
    { error: "Too many requests. Please try again later.", code: "rate_limit" },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "Cache-Control": "private, no-store",
      },
    },
  );
}
