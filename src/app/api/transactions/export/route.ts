import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { ownerId, LedgerError, ledgerWhere } from "@/lib/finance-db";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { cairoDate } from "@/lib/finance";
import { csvHeader, csvEntry } from "@/lib/ledger-csv";
import { serializeTransaction } from "@/lib/serializers";
import { ledgerQuerySchema } from "@/lib/validation";

const exportFilterSchema = ledgerQuerySchema.omit({
  cursor: true,
  limit: true,
  sort: true,
});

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
    const opt = (key: string) => {
      const value = query.get(key);
      return value && value.length ? value : undefined;
    };
    const filters = exportFilterSchema.parse({
      cycleId: opt("cycleId"),
      month: opt("month"),
      from: opt("from"),
      to: opt("to"),
      category: opt("category"),
      kind: opt("kind"),
      search: opt("search"),
    });
    const [baseWhere, prefs, clock] = await Promise.all([
      ledgerWhere(prisma, userId, filters),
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
              AND: [
                baseWhere,
                { createdAt: { lte: asOf } },
                ...(cursor
                  ? [
                      {
                        OR: [
                          { postedOn: { lt: cursor.postedOn } },
                          { postedOn: cursor.postedOn, id: { lt: cursor.id } },
                        ],
                      },
                    ]
                  : []),
              ],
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
    if (err instanceof ZodError) {
      return Response.json(
        { error: err.issues.map((x) => x.message).join(", ") },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (err instanceof LedgerError) {
      return Response.json(
        { error: err.message },
        { status: err.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    console.error("[export-error]", err instanceof Error ? err.name : "unknown");
    return Response.json(
      { error: "Could not export ledger." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
