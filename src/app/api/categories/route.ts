import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

async function requireAuth() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return session.user.id;
}

export async function GET(req: Request) {
  try {
    const userId = await requireAuth();
    const categories = await prisma.category.findMany({
      where: { userId },
      orderBy: { order: "asc" },
    });
    return NextResponse.json(categories);
  } catch (err) {
    console.error("Failed to fetch categories:", err);
    return NextResponse.json(
      { error: "Failed to fetch categories" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const userId = await requireAuth();
    const body = await req.json();
    const { name, color } = body;

    if (!name) {
      return NextResponse.json({ error: "Category name is required" }, { status: 400 });
    }

    // Check if category already exists for this user
    const existing = await prisma.category.findFirst({
      where: { userId, name },
    });

    if (existing) {
      return NextResponse.json({ error: "Category already exists" }, { status: 409 });
    }

    const category = await prisma.category.create({
      data: {
        userId,
        name,
        color: color || "#908fa0",
        isDefault: false,
        order: 0,
      },
    });

    return NextResponse.json(category);
  } catch (err) {
    console.error("Failed to create category:", err);
    return NextResponse.json(
      { error: "Failed to create category" },
      { status: 500 }
    );
  }
}