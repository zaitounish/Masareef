export const MAX_BANK_SENDER_TEXT_LENGTH = 16_384;

// The same normalization is used at registration and at intake. No substring or pattern matching.
export function normalizeBankSender(input: string) {
  if (input.length > 64 || /[\p{Cc}\p{Cf}]/u.test(input)) return null;
  const sender = input
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
  if (/^[+\d(). -]+$/.test(sender)) {
    const number = sender.replace(/[(). -]/g, "");
    return /^\+?\d{1,16}$/.test(number) ? number : null;
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._&'()-]*$/u.test(sender)) return null;
  const normalized = sender.toUpperCase();
  return normalized.length <= 64 ? normalized : null;
}

type SenderListResult =
  | { allowedSenders: string[] }
  | { reason: "empty" | "too_long" }
  | { reason: "invalid"; line: number };

export function parseBankSenderList(lines: string[]): SenderListResult {
  // Count newlines the same way a textarea does. Normalization can expand some characters.
  const length = (items: string[]) =>
    items.reduce(
      (total, item) => total + item.length,
      Math.max(0, items.length - 1),
    );
  if (length(lines) > MAX_BANK_SENDER_TEXT_LENGTH)
    return { reason: "too_long" };
  const senders = new Set<string>();
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (!text) continue;
    const sender = normalizeBankSender(text);
    if (!sender) return { reason: "invalid", line: index + 1 };
    senders.add(sender);
  }
  if (!senders.size) return { reason: "empty" };
  const allowedSenders = [...senders];
  return length(allowedSenders) > MAX_BANK_SENDER_TEXT_LENGTH
    ? { reason: "too_long" }
    : { allowedSenders };
}
