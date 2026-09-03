import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { validateSchema, categorySchema } from "@/lib/validation";

export const runtime = "nodejs";

async function requireAuth(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }
  return session.user.id;
}

export async function GET() {
  try {
    const userId = await requireAuth();
    const categories = await prisma.category.findMany({
      where: { userId },
      orderBy: { order: "asc" },
    });
    return NextResponse.json(categories);
  } catch (err) {
    console.error("Failed to fetch categories:", err);
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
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

    const validation = validateSchema(categorySchema, body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    // Check if category already exists for this user
    const existing = await prisma.category.findFirst({
      where: { userId, name: validation.data.name },
    });

    if (existing) {
      return NextResponse.json({ error: "Category already exists" }, { status: 409 });
    }

    const category = await prisma.category.create({
      data: {
        userId,
        name: validation.data.name,
        color: validation.data.color || "#908fa0",
        isDefault: false,
        order: 0,
      },
    }).catch((err: { code?: string }) => {
      if (err?.code === "P2002") return null;
      throw err;
    });
    if (!category) {
      return NextResponse.json({ error: "Category already exists" }, { status: 409 });
    }

    return NextResponse.json(category);
  } catch (err) {
    console.error("Failed to create category:", err);
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json(
      { error: "Failed to create category" },
      { status: 500 }
    );
  }
}