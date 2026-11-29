import { prisma } from "@/lib/prisma";
import { ownerId, LedgerError } from "@/lib/finance-db";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { cairoDate } from "@/lib/finance";
import { csvHeader, csvEntry } from "@/lib/ledger-csv";
import { serializeTransaction } from "@/lib/serializers";

export const runtime = "nodejs";
export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  let userId: string;
  try {
    userId = await ownerId(query.get("ownerId") ?? undefined);
  } catch (e) {
    if (e instanceof LedgerError)
      return Response.json({ error: e.message }, {
        status: e.status,
        headers: { "Cache-Control": "private, no-store" },
      });
    throw e;
  }
  try {
    const quota = await rateLimit("csv-export", userId, 30);
    if (!quota.allowed) return limitedResponse(quota.retryAfter);
    const [prefs, clock] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { currency: true, language: true },
      }),
      prisma.$queryRaw<{ now: Date }[]>`SELECT CURRENT_TIMESTAMP AS now`,
    ]);
    const language = query.get("language") ?? prefs.language;
    const arabic = language === "ar-eg" || language === "ar";
    const encoder = new TextEncoder();
    const asOf = clock[0]?.now ?? new Date();
    let after: { id: string; postedOn: Date } | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(csvHeader(arabic)));
      },
      async pull(controller) {
        try {
          const cursor = after;
          const rows = await prisma.transaction.findMany({
            where: {
              userId,
              createdAt: { lte: asOf },
              ...(cursor
                ? {
                    OR: [
                      { postedOn: { lt: cursor.postedOn } },
                      { postedOn: cursor.postedOn, id: { lt: cursor.id } },
                    ],
                  }
                : {}),
            },
            orderBy: [{ postedOn: "desc" }, { id: "desc" }],
            take: 300,
          });
          if (rows.length) {
            controller.enqueue(
              encoder.encode(
                rows
                  .map((row) =>
                    csvEntry(serializeTransaction(row), prefs.currency, arabic),
                  )
                  .join(""),
              ),
            );
            const last = rows[rows.length - 1];
            after = { id: last.id, postedOn: last.postedOn };
          }
          if (rows.length < 300) controller.close();
        } catch (err) {
          console.error(
            "[export-stream-error]",
            err instanceof Error ? err.name : "unknown",
          );
          controller.error(err);
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="Masareef_' + cairoDate() + '.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[export-error]", err instanceof Error ? err.name : "unknown");
    return Response.json(
      { error: "Could not export ledger." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
