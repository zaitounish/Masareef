import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/**
 * GET /api/transactions
 * Returns all transactions for the authenticated user, optionally filtered by month.
 * Query params: month (YYYY-MM)
 */
export async function GET(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month");

  const where: { userId: string; date?: { gte: Date; lt: Date } } = { userId };

  if (month) {
    const year = Number(month.slice(0, 4));
    const monthNum = Number(month.slice(5, 7)) - 1;
    const start = new Date(year, monthNum, 1);
    const end = new Date(year, monthNum + 1, 1);
    where.date = { gte: start, lt: end };
  }

  const transactions = await prisma.transaction.findMany({
    where,
    orderBy: { date: "desc" },
  });

  // Map Prisma Decimal/Float to number
  return NextResponse.json({
    transactions: transactions.map((t) => ({
      ...t,
      amount: Number(t.amount),
      date: t.date.toISOString(),
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    })),
  });
}

/**
 * POST /api/transactions
 * Creates a new transaction for the authenticated user.
 * Body: { date, amount, description, category }
 */
export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const { date, amount, description, category } = body;

    if (!date || typeof amount !== "number" || !description || !category) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const transaction = await prisma.transaction.create({
      data: {
        userId,
        date: new Date(date),
        amount,
        description,
        category,
      },
    });

    return NextResponse.json({
      ...transaction,
      amount: Number(transaction.amount),
      date: transaction.date.toISOString(),
      createdAt: transaction.createdAt.toISOString(),
      updatedAt: transaction.updatedAt.toISOString(),
    });
  } catch (err) {
    console.error("create transaction error:", err);
    return NextResponse.json({ error: "Failed to create transaction" }, { status: 500 });
  }
}