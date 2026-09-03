import { NextResponse } from "next/server";
import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { validateSchema, categorySchema } from "@/lib/validation";
import { z } from "zod";

const categoryPatchSchema = categorySchema.partial().extend({
  isDefault: z.boolean().optional(),
});

export const runtime = "nodejs";

async function requireAuth(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }
  return session.user.id;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireAuth();
    const { id } = await params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const validation = validateSchema(categoryPatchSchema, body);
    if (!validation.success) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }
    const { name, color, isDefault } = validation.data;

    const category = await prisma.category.findFirst({
      where: { id, userId },
    });

    if (!category) {
      return NextResponse.json({ error: "Category not found" }, { status: 404 });
    }

    // Prevent removing the last default category
    if (isDefault === false && category.isDefault) {
      const defaultCount = await prisma.category.count({
        where: { userId, isDefault: true },
      });
      if (defaultCount <= 1) {
        return NextResponse.json(
          { error: "Cannot remove default status from the only default category" },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.category.update({
      where: { id },
      data: {
        name: name !== undefined ? name : category.name,
        color: color !== undefined ? color : category.color,
        isDefault: isDefault !== undefined ? isDefault : category.isDefault,
      },
    }).catch((err: { code?: string }) => {
      if (err?.code === "P2002") return null;
      throw err;
    });
    if (!updated) {
      return NextResponse.json({ error: "Category name already exists" }, { status: 409 });
    }

    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("Failed to update category:", err);
    return NextResponse.json(
      { error: "Failed to update category" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireAuth();
    const { id } = await params;

    const category = await prisma.category.findFirst({
      where: { id, userId },
    });

    if (!category) {
      return NextResponse.json({ error: "Category not found" }, { status: 404 });
    }

    // Prevent deleting the last default category
    if (category.isDefault) {
      const defaultCount = await prisma.category.count({
        where: { userId, isDefault: true },
      });
      if (defaultCount <= 1) {
        return NextResponse.json(
          { error: "Cannot delete the only default category" },
          { status: 400 }
        );
      }
    }

    await prisma.category.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof Error && err.message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error("Failed to delete category:", err);
    return NextResponse.json(
      { error: "Failed to delete category" },
      { status: 500 }
    );
  }
}