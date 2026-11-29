import { updateCategory, deleteCategory, archiveCategory } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
import { z } from "zod";
type Context = { params: Promise<{ id: string }> };
export const runtime = "nodejs";
export async function PATCH(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    const id = (await params).id,
      body = await readJsonBody(req);
    if (body && typeof body === "object" && Object.hasOwn(body, "archived"))
      return archiveCategory(
        id,
        z.object({ archived: z.boolean() }).strict().parse(body).archived,
      );
    return updateCategory(
      id,
      body as Parameters<typeof updateCategory>[1],
    );
  });
}
export async function DELETE(req: Request, { params }: Context) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return deleteCategory((await params).id);
  });
}
