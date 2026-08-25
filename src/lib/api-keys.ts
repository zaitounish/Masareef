import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export async function resolveUserKeys(): Promise<{
  userId: string | null;
  groqKey: string;
  geminiKey: string;
}> {
  const session = await auth();
  const userId: string | null = session?.user?.id ?? null;
  if (!userId) return { userId: null, groqKey: "", geminiKey: "" };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { groqKey: true, geminiKey: true },
  });
  return { userId, groqKey: user?.groqKey ?? "", geminiKey: user?.geminiKey ?? "" };
}
