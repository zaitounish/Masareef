import { createHmac } from "node:crypto";

export const EMAIL_CODE_TTL_MS = 15 * 60 * 1000;

function otpSecret() {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error("Session secret is not configured.");
  return secret;
}

/**
 * Normalizes a 6-digit sign-in code, converting Arabic-Indic digits and
 * stripping spaces or dashes. Returns "" when invalid.
 */
export function normalizeEmailCode(raw: string): string {
  const digits = raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s-]+/g, "");
  return /^\d{6}$/.test(digits) ? digits : "";
}

/** Computes a domain-separated HMAC digest for a 6-digit email sign-in code. */
export function hashEmailCode(email: string, code: string): string {
  return createHmac("sha256", otpSecret())
    .update("email-otp\0")
    .update(email.trim().toLowerCase())
    .update("\0")
    .update(code)
    .digest("hex");
}
