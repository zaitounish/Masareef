import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getUserId } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  accountAppearance,
  type Language,
  type Theme,
} from "@/lib/account-profile";

const defaults = { language: "ar-eg", theme: "light" } as const;
function signature(owner: string, language: Language, theme: Theme) {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  return secret
    ? createHmac("sha256", secret)
        .update(JSON.stringify(["appearance", owner, language, theme]))
        .digest("hex")
    : "";
}

export async function readAppearance() {
  const jar = await cookies();
  const local = accountAppearance({
    language: jar.get("masareef-language")?.value ?? "ar-eg",
    theme: jar.get("masareef-theme")?.value ?? "light",
  });
  const userId = await getUserId();
  if (!userId) return local;
  const verified = () => {
    const expected = signature(userId, local.language, local.theme);
    const saved = jar.get("masareef-appearance-signature")?.value ?? "";
    return expected &&
      /^[a-f0-9]{64}$/.test(saved) &&
      timingSafeEqual(Buffer.from(saved), Buffer.from(expected))
      ? local
      : defaults;
  };
  try {
    const prefs = await prisma.user.findUnique({
      where: { id: userId },
      select: { language: true, theme: true },
    });
    return prefs ? accountAppearance(prefs) : verified();
  } catch {
    return verified();
  }
}

export async function writeAppearance(
  prefs: { language?: Language; theme?: Theme },
  owner?: string,
) {
  const jar = await cookies();
  const options = {
    path: "/",
    sameSite: "lax" as const,
    maxAge: 31_536_000,
    secure: process.env.NODE_ENV === "production",
  };
  if (prefs.language) jar.set("masareef-language", prefs.language, options);
  if (prefs.theme) jar.set("masareef-theme", prefs.theme, options);
  if (owner && prefs.language && prefs.theme) {
    jar.set(
      "masareef-appearance-signature",
      signature(owner, prefs.language, prefs.theme),
      { ...options, httpOnly: true },
    );
  }
}
