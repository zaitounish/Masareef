import { updateGoal, deleteGoal } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";
export async function PATCH(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return updateGoal(
      (await params).id,
      await readJsonBody<Parameters<typeof updateGoal>[1]>(req),
    );
  });
}
export async function DELETE(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return deleteGoal((await params).id);
  });
}
