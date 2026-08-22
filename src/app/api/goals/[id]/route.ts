import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function serializeGoal(g: {
  id: string;
  userId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...g,
    targetAmount: Number(g.targetAmount),
    currentAmount: Number(g.currentAmount),
    targetDate: g.targetDate ? g.targetDate.toISOString() : undefined,
  };
}

/**
 * PATCH /api/goals/[id]
 * Updates a goal owned by the authenticated user.
 * Body: { title?, targetAmount?, currentAmount?, targetDate? }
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
    const { title, targetAmount, currentAmount, targetDate } = body;

    const existing = await prisma.goal.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.userId !== userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const updateData: Record<string, unknown> = {};
    if (title) updateData.title = title;
    if (typeof targetAmount === "number") updateData.targetAmount = targetAmount;
    if (typeof currentAmount === "number") updateData.currentAmount = currentAmount;
    if (targetDate !== undefined) updateData.targetDate = targetDate ? new Date(targetDate) : null;

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const goal = await prisma.goal.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(serializeGoal(goal));
  } catch (err) {
    console.error("update goal error:", err);
    return NextResponse.json({ error: "Failed to update goal" }, { status: 500 });
  }
}

/**
 * DELETE /api/goals/[id]
 * Deletes a goal owned by the authenticated user.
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
    const existing = await prisma.goal.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.userId !== userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    await prisma.goal.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("delete goal error:", err);
    return NextResponse.json({ error: "Failed to delete goal" }, { status: 500 });
  }
}