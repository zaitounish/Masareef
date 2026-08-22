import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function serializeTransaction(t: {
  id: string;
  userId: string;
  date: Date;
  amount: number;
  description: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...t,
    amount: Number(t.amount),
    date: t.date.toISOString(),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

/**
 * PATCH /api/transactions/[id]
 * Updates a transaction owned by the authenticated user.
 * Body: { date?, amount?, description?, category? }
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;

  try {
    const body = await req.json();
    const { date, amount, description, category } = body;

    // Verify ownership
    const existing = await prisma.transaction.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.userId !== userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const updateData: Record<string, unknown> = {};
    if (date) updateData.date = new Date(date);
    if (typeof amount === "number") updateData.amount = amount;
    if (description) updateData.description = description;
    if (category) updateData.category = category;

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const transaction = await prisma.transaction.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(serializeTransaction(transaction));
  } catch (err) {
    console.error("update transaction error:", err);
    return NextResponse.json({ error: "Failed to update transaction" }, { status: 500 });
  }
}

/**
 * DELETE /api/transactions/[id]
 * Deletes a transaction owned by the authenticated user.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;

  try {
    const existing = await prisma.transaction.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.userId !== userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    await prisma.transaction.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("delete transaction error:", err);
    return NextResponse.json({ error: "Failed to delete transaction" }, { status: 500 });
  }
}