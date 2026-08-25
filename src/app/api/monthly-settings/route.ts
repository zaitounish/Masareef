import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function serializeSettings(s: {
  id: string;
  userId: string;
  month: string;
  income: number;
  budget: number;
  sadqaGoal: number;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...s,
    income: Number(s.income),
    budget: Number(s.budget),
    sadqaGoal: Number(s.sadqaGoal),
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
 * GET /api/monthly-settings
 * Returns all monthly settings for the authenticated user, or a specific month.
 * Query params: month (YYYY-MM)
 */
export async function GET(req: Request) {
  try {
    const userId = await requireAuth();
    const { searchParams } = new URL(req.url);
    const month = searchParams.get("month");

    if (month) {
      const settings = await prisma.monthlySettings.findUnique({
        where: { userId_month: { userId, month } },
      });
      return NextResponse.json(settings ? serializeSettings(settings) : null);
    }

    const all = await prisma.monthlySettings.findMany({
      where: { userId },
      orderBy: { month: "desc" },
    });
    return NextResponse.json({ settings: all.map(serializeSettings) });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("Failed to fetch monthly settings:", err);
    return NextResponse.json({ error: "Failed to fetch monthly settings" }, { status: 500 });
  }
}

/**
 * POST /api/monthly-settings
 * Creates or updates monthly settings for the authenticated user.
 * Body: { month, income, budget, sadqaGoal }
 */
export async function POST(req: Request) {
  try {
    const userId = await requireAuth();
    const body = await req.json();
    const { month, income, budget, sadqaGoal } = body;

    if (!month || typeof income !== "number") {
      return NextResponse.json({ error: "month and income are required" }, { status: 400 });
    }

    const settings = await prisma.monthlySettings.upsert({
      where: { userId_month: { userId, month } },
      update: {
        income,
        budget: budget ?? income,
        sadqaGoal: sadqaGoal ?? 0,
      },
      create: {
        userId,
        month,
        income,
        budget: budget ?? income,
        sadqaGoal: sadqaGoal ?? 0,
      },
    });

    return NextResponse.json(serializeSettings(settings));
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("upsert monthly settings error:", err);
    return NextResponse.json({ error: "Failed to save monthly settings" }, { status: 500 });
  }
}