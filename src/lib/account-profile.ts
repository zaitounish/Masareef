import { createHash } from "node:crypto";

export type Language = "ar-eg" | "en";
export type Theme = "light" | "dark";
export type ProviderName = "groq" | "gemini";

export function avatarUrl(image: string | null | undefined) {
  if (!image) return null;
  if (/^\/api\/account\/avatar(?:\?v=[\w-]+)?$/.test(image)) return image;
  if (/^data:image\/(?:png|jpeg|webp);base64,/.test(image)) {
    const version = createHash("sha256")
      .update(image)
      .digest("hex")
      .slice(0, 12);
    return `/api/account/avatar?v=${version}`;
  }
  return null;
}

export function accountAppearance(row: { language: string; theme: string }) {
  return {
    language: row.language === "en" ? ("en" as const) : ("ar-eg" as const),
    theme: row.theme === "dark" ? ("dark" as const) : ("light" as const),
  };
}
