import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { validateSchema, goalSchema } from "@/lib/validation";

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

async function requireAuth(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }
  return session.user.id;
}

/**
 * GET /api/goals
 * Returns all savings goals for the authenticated user.
 */
export async function GET() {
  try {
    const userId = await requireAuth();
    const goals = await prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ goals: goals.map(serializeGoal) });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("Failed to fetch goals:", err);
    return NextResponse.json({ error: "Failed to fetch goals" }, { status: 500 });
  }
}

/**
 * POST /api/goals
 * Creates a new savings goal for the authenticated user.
 * Body: { title, targetAmount, targetDate? }
 */
export async function POST(req: Request) {
  try {
    const userId = await requireAuth();
    const body = await req.json();

    const validation = validateSchema(goalSchema, body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const goal = await prisma.goal.create({
      data: {
        userId,
        title: validation.data.title,
        targetAmount: validation.data.targetAmount,
        currentAmount: 0,
        ...(validation.data.targetDate && { targetDate: new Date(validation.data.targetDate) }),
      },
    });

    return NextResponse.json(serializeGoal(goal));
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("create goal error:", err);
    return NextResponse.json({ error: "Failed to create goal" }, { status: 500 });
  }
}