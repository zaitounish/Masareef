import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export const ENCRYPTED_KEY_PREFIX = "enc:v1:";

export function providerCipherKey() {
  const value = process.env.MASAREEF_KEYS_SECRET;
  if (!value || value.length < 32)
    throw new Error("Provider key encryption is not configured.");
  return createHash("sha256").update(value).digest();
}

/** @param {string} userId @param {"groq"|"gemini"} provider @param {string} value */
export function encryptProviderKey(userId, provider, value) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", providerCipherKey(), nonce);
  cipher.setAAD(Buffer.from(`masareef:${userId}:${provider}`));
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return (
    ENCRYPTED_KEY_PREFIX +
    [nonce, cipher.getAuthTag(), encrypted]
      .map((part) => part.toString("base64url"))
      .join(":")
  );
}

/** @param {string} userId @param {"groq"|"gemini"} provider @param {string} stored */
export function decryptProviderKey(userId, provider, stored) {
  if (!stored.startsWith(ENCRYPTED_KEY_PREFIX))
    throw new Error("Unsupported provider key format.");
  const parts = stored
    .slice(ENCRYPTED_KEY_PREFIX.length)
    .split(":")
    .map((part) => Buffer.from(part, "base64url"));
  if (parts.length !== 3 || parts[0].length !== 12 || parts[1].length !== 16)
    throw new Error("Invalid provider key format.");
  const [nonce, tag, ciphertext] = parts;
  const cipher = createDecipheriv("aes-256-gcm", providerCipherKey(), nonce);
  cipher.setAAD(Buffer.from(`masareef:${userId}:${provider}`));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString(
    "utf8",
  );
}
