import { createGoal, getGoals } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
export const runtime = "nodejs";
export async function GET() {
  return financialResponse(async () => ({ goals: await getGoals() }));
}
export async function POST(req: Request) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return createGoal(
      await readJsonBody<Parameters<typeof createGoal>[0]>(req),
      req.headers.get("Idempotency-Key") ?? undefined,
    );
  });
}
