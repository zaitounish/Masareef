import { createHmac } from "node:crypto";
import { findBankDelivery, intakeBankAlert } from "./bank-db";
import { deviceEventKey } from "./bank-device-auth";
import { findBankFormatsForSender } from "./bank-format-db";
import { parseBankSmsWithFormats } from "./bank-format-parser";
import {
  bankMessageRejection,
  parseBankSms,
  type ParsedBankAlert,
} from "./bank-parser";
import { normalizeBankSender } from "./bank-sender";
import type { BankAlertView } from "./bank-types";
import type { LedgerContext } from "./types";

type Origin =
  | { source: "manual"; operationKey: string; context: LedgerContext }
  | { source: "device"; deviceId: string; token: string; eventId?: string };
type ImportResult =
  | { status: "queued"; alert: BankAlertView }
  | {
      status: "ignored";
      reason: "verification" | "not_transaction" | "invalid_message";
    };

function candidate({ date, ...fields }: ParsedBankAlert) {
  return { ...fields, postedOn: date };
}

export async function receiveBankMessage(
  owner: string,
  message: { text: string; sender?: string; receivedAt?: string },
  origin: Origin,
): Promise<ImportResult> {
  const { text, receivedAt } = message;
  const rejected = bankMessageRejection(text);
  if (rejected) return { status: "ignored", reason: rejected };
  const sender = message.sender ? normalizeBankSender(message.sender) : null;
  if ((message.sender || origin.source === "device") && !sender)
    return { status: "ignored", reason: "invalid_message" };
  const original = parseBankSms(text, sender ?? undefined, receivedAt);
  const legacyCandidate = original.ok ? candidate(original.alert) : undefined;
  const eventKey =
    origin.source === "manual"
      ? origin.operationKey
      : deviceEventKey(
          origin.token,
          sender ?? "",
          origin.eventId,
          receivedAt,
          legacyCandidate?.reference,
        );
  const deviceId = origin.source === "device" ? origin.deviceId : undefined;
  const context = origin.source === "manual" ? origin.context : undefined;
  const secret =
    origin.source === "device"
      ? origin.token
      : process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error("Session secret is not configured.");
  // A delivery's identity must survive subsequent edits to the owner's formats.
  const contentSignature = createHmac("sha256", secret)
    .update(
      JSON.stringify([
        "bank-sms-v2",
        owner,
        origin.source,
        sender,
        receivedAt ?? null,
        text,
      ]),
    )
    .digest("hex");
  // A saved format may be the only way to recognize a receipt number. Look up
  // its original signed message even after that format has been edited or removed.
  const receiptKey =
    origin.source === "device" && receivedAt && !eventKey
      ? contentSignature
      : undefined;
  const lookupKey = eventKey ?? receiptKey;
  const delivery = {
    source: origin.source,
    sender,
    receivedAt,
    contentSignature,
  };
  if (lookupKey) {
    const previous = await findBankDelivery(
      owner,
      { ...delivery, eventKey: lookupKey },
      deviceId,
      context,
      legacyCandidate,
    );
    if (previous) return { status: "queued", alert: previous };
  }
  const formats = sender ? await findBankFormatsForSender(owner, sender) : [];
  const parsed = formats.length
    ? parseBankSmsWithFormats(text, sender ?? undefined, receivedAt, formats)
    : original;
  if (!parsed.ok) return { status: "ignored", reason: parsed.reason };
  const alert = await intakeBankAlert(
    owner,
    {
      ...delivery,
      eventKey: eventKey ?? (parsed.alert.reference ? receiptKey : undefined),
      legacyCandidate,
      candidate: candidate(parsed.alert),
    },
    deviceId,
    context,
  );
  return { status: "queued", alert };
}
