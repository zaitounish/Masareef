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
 * GET /api/goals
 * Returns all savings goals for the authenticated user.
 */
export async function GET(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const goals = await prisma.goal.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ goals: goals.map(serializeGoal) });
}

/**
 * POST /api/goals
 * Creates a new savings goal for the authenticated user.
 * Body: { title, targetAmount, targetDate? }
 */
export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const { title, targetAmount, targetDate } = body;

    if (!title || typeof targetAmount !== "number") {
      return NextResponse.json({ error: "title and targetAmount are required" }, { status: 400 });
    }

    const goal = await prisma.goal.create({
      data: {
        userId,
        title,
        targetAmount,
        currentAmount: 0,
        ...(targetDate && { targetDate: new Date(targetDate) }),
      },
    });

    return NextResponse.json(serializeGoal(goal));
  } catch (err) {
    console.error("create goal error:", err);
    return NextResponse.json({ error: "Failed to create goal" }, { status: 500 });
  }
}