import { createCategory, getCategories } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
export const runtime = "nodejs";
export async function GET() {
  return financialResponse(() => getCategories());
}
export async function POST(req: Request) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return createCategory(
      await readJsonBody<Parameters<typeof createCategory>[0]>(req),
    );
  });
}
