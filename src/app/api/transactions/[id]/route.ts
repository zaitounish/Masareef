import { updateTransaction, deleteTransaction } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";
export async function PATCH(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return updateTransaction(
      (await params).id,
      await readJsonBody<Parameters<typeof updateTransaction>[1]>(req),
    );
  });
}
export async function DELETE(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return deleteTransaction((await params).id);
  });
}
