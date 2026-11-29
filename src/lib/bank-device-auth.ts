import { createHash, createHmac, randomBytes } from "node:crypto";

export function newBankToken() {
  return "mbd_" + randomBytes(32).toString("base64url");
}

export function bankTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function bankBearer(header: string | null) {
  if (!header) return null;
  const parts = header.split(" ");
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") return null;
  return /^mbd_[A-Za-z0-9_-]{43}$/.test(parts[1]) ? parts[1] : null;
}

export { normalizeBankSender } from "./bank-sender";

export function deviceEventKey(
  token: string,
  sender: string,
  eventId?: string,
  receivedAt?: string,
  reference?: string | null,
) {
  // A phone clock alone cannot distinguish two genuine payments in the same second.
  const identity = eventId
    ? ["event", eventId]
    : receivedAt && reference
      ? ["bank-receipt", sender, receivedAt, reference]
      : null;
  return identity
    ? createHmac("sha256", token).update(JSON.stringify(identity)).digest("hex")
    : undefined;
}
