import { auth } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export async function resolveUserKeys(): Promise<{
  groqKey: string;
  geminiKey: string;
}> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { groqKey: "", geminiKey: "" };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { groqKey: true, geminiKey: true },
  });
  return { groqKey: user?.groqKey ?? "", geminiKey: user?.geminiKey ?? "" };
}
