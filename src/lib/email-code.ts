import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  EMAIL_CODE_TTL_MS,
  hashEmailCode,
  normalizeEmailCode,
} from "./email-code-core";

export { EMAIL_CODE_TTL_MS, hashEmailCode, normalizeEmailCode };

function otpIdentifier(email: string) {
  return `otp:${email.trim().toLowerCase()}`;
}

/** Issues a fresh single-use 6-digit email sign-in code, replacing any prior one. */
export async function createEmailCode(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const identifier = otpIdentifier(normalized);
  const code = randomInt(100_000, 1_000_000).toString();
  const token = hashEmailCode(normalized, code);
  const expires = new Date(Date.now() + EMAIL_CODE_TTL_MS);

  await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { identifier } }),
    prisma.verificationToken.create({ data: { identifier, token, expires } }),
  ]);
  return code;
}

/** Atomically consumes a matching, unexpired 6-digit email sign-in code. */
export async function verifyEmailCode(
  email: string,
  rawCode: string,
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const code = normalizeEmailCode(rawCode);
  if (!normalized || !code) return false;
  const deleted = await prisma.verificationToken.deleteMany({
    where: {
      identifier: otpIdentifier(normalized),
      token: hashEmailCode(normalized, code),
      expires: { gt: new Date() },
    },
  });
  return deleted.count > 0;
}

/** Invalidates any pending 6-digit email sign-in code for an address. */
export async function clearEmailCode(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return;
  await prisma.verificationToken.deleteMany({
    where: { identifier: otpIdentifier(normalized) },
  });
}
