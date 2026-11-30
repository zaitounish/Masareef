import { prisma } from "@/lib/prisma";
import type { ProviderName } from "@/lib/account-profile";
import { encryptProviderKey, decryptProviderKey } from "./provider-cipher.mjs";
import { selectProviderKeys } from "./voice";

const columns = { groq: "groqKey", gemini: "geminiKey" } as const;
export { encryptProviderKey };

async function readKey(
  userId: string,
  provider: ProviderName,
  stored: string | null,
) {
  if (!stored) return "";
  if (!stored.startsWith("enc:")) {
    // Existing installs can read their original credential during a staged rollout.
    const secret = process.env.MASAREEF_KEYS_SECRET;
    if (secret) {
      if (secret.length < 32) {
        console.error("[api-keys] MASAREEF_KEYS_SECRET must be at least 32 characters.");
        throw new Error("Provider key encryption is misconfigured.");
      }
      const column = columns[provider];
      await prisma.user.updateMany({
        where: { id: userId, [column]: stored },
        data: { [column]: encryptProviderKey(userId, provider, stored) },
      });
    }
    return stored;
  }
  return decryptProviderKey(userId, provider, stored);
}

export async function resolveUserKeys(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { groqKey: true, geminiKey: true, currency: true },
  });
  const [groqKey, geminiKey] = await Promise.all([
    readKey(userId, "groq", user.groqKey),
    readKey(userId, "gemini", user.geminiKey),
  ]);
  const resolved = selectProviderKeys(
    { groqKey, geminiKey },
    process.env.GEMINI_API_KEY ?? "",
  );
  return { ...resolved, currency: user.currency };
}
