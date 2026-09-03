import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { validateSchema, transactionSchema } from "@/lib/validation";

export const runtime = "nodejs";

async function requireAuth(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }
  return session.user.id;
}

/**
 * GET /api/transactions
 * Returns all transactions for the authenticated user, optionally filtered by month.
 * Query params: month (YYYY-MM)
 */
export async function GET(req: Request) {
  try {
    const userId = await requireAuth();
    const { searchParams } = new URL(req.url);
    const month = searchParams.get("month");

    const where: { userId: string; date?: { gte: Date; lt: Date } } = { userId };

    if (month) {
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return NextResponse.json({ error: "Invalid month format, expected YYYY-MM" }, { status: 400 });
      }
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
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("Failed to fetch transactions:", err);
    return NextResponse.json({ error: "Failed to fetch transactions" }, { status: 500 });
  }
}

/**
 * POST /api/transactions
 * Creates a new transaction for the authenticated user.
 * Body: { date, amount, description, category }
 */
export async function POST(req: Request) {
  try {
    const userId = await requireAuth();
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const validation = validateSchema(transactionSchema, body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const transaction = await prisma.transaction.create({
      data: {
        userId,
        date: new Date(validation.data.date),
        amount: validation.data.amount,
        description: validation.data.description,
        category: validation.data.category,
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
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("create transaction error:", err);
    return NextResponse.json({ error: "Failed to create transaction" }, { status: 500 });
  }
}