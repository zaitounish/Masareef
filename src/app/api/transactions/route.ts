import { createTransaction, getTransactions, listLedger } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
import { ledgerQuerySchema } from "@/lib/validation";

export const runtime = "nodejs";
export async function GET(req: Request) {
  return financialResponse(async () => {
    const p = new URL(req.url).searchParams;
    if ([...p.keys()].some((k) => k !== "month")) {
      const input = Object.fromEntries(p);
      const query = ledgerQuerySchema.parse({
        ...input,
        ...(input.limit ? { limit: Number(input.limit) } : {}),
      });
      const result = await listLedger(query);
      return { ...result, transactions: result.items };
    }
    return { transactions: await getTransactions(p.get("month") ?? undefined) };
  });
}
export async function POST(req: Request) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return createTransaction(
      await readJsonBody<Parameters<typeof createTransaction>[0]>(req),
      req.headers.get("Idempotency-Key") ?? undefined,
    );
  });
}
