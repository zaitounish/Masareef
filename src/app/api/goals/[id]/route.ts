import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { serializeGoal } from "@/lib/serializers";
import { validateSchema, goalSchema } from "@/lib/validation";
import { z } from "zod";

const goalPatchSchema = goalSchema.partial().extend({
  currentAmount: z.number().nonnegative().optional(),
});

export const runtime = "nodejs";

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
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const validation = validateSchema(goalPatchSchema, body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const existing = await prisma.goal.findFirst({ where: { id, userId } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const { title, targetAmount, currentAmount, targetDate } = validation.data;
    const updateData: { title?: string; targetAmount?: number; currentAmount?: number; targetDate?: Date | null } = {};
    if (title !== undefined) updateData.title = title;
    if (targetAmount !== undefined) updateData.targetAmount = targetAmount;
    if (currentAmount !== undefined) updateData.currentAmount = currentAmount;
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
    const existing = await prisma.goal.findFirst({ where: { id, userId } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await prisma.goal.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("delete goal error:", err);
    return NextResponse.json({ error: "Failed to delete goal" }, { status: 500 });
  }
}