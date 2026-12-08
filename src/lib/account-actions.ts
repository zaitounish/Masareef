"use server";

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId, requireUserId } from "@/lib/session";
import {
  accountAppearance,
  avatarUrl,
  type Language,
  type ProviderName,
  type Theme,
} from "@/lib/account-profile";
import { encryptProviderKey } from "@/lib/api-keys";
import { LedgerError, ledgerWrite, setLedgerCurrency } from "@/lib/finance-db";
import { rateLimit } from "@/lib/rate-limit";
import type { LedgerContext } from "@/lib/types";
import { writeAppearance } from "@/lib/appearance";
import { readReminderPreference } from "@/lib/reminders";
import { serializeReminderPreference } from "@/lib/serializers";
import { reminderPreferenceSchema } from "@/lib/validation";

const fields = {
  name: true,
  image: true,
  currency: true,
  currencyConfirmedAt: true,
  theme: true,
  language: true,
  preferredAddMode: true,
  discreetMode: true,
  groqKey: true,
  geminiKey: true,
} as const;
const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(100).nullable().optional(),
    image: z.null().optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    language: z.enum(["ar-eg", "en"]).optional(),
    theme: z.enum(["light", "dark"]).optional(),
    preferredAddMode: z.enum(["voice", "manual"]).optional(),
    discreetMode: z.boolean().optional(),
  })
  .strict();

function snapshot(row: {
  name: string | null;
  image: string | null;
  currency: string;
  currencyConfirmedAt: Date | null;
  theme: string;
  language: string;
  preferredAddMode: string;
  discreetMode: boolean;
  groqKey: string | null;
  geminiKey: string | null;
}) {
  return {
    name: row.name,
    image: avatarUrl(row.image),
    currency: row.currency,
    currencyNeedsReview: !row.currencyConfirmedAt,
    ...accountAppearance(row),
    preferredAddMode:
      row.preferredAddMode === "manual"
        ? ("manual" as const)
        : ("voice" as const),
    discreetMode: Boolean(row.discreetMode),
    integrations: {
      groq: Boolean(row.groqKey),
      gemini: Boolean(row.geminiKey),
    },
  };
}

export async function getAccountSettings(expectedOwner?: string) {
  const id = await requireUserId();
  if (expectedOwner !== undefined && expectedOwner !== id)
    throw new Error("The account has changed. Refresh your preferences.");
  return snapshot(
    await prisma.user.findUniqueOrThrow({ where: { id }, select: fields }),
  );
}

export async function confirmLedgerCurrency(
  currency: string,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  return ledgerWrite(
    id,
    expected,
    async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: fields,
      });
      if (user.currency !== currency)
        throw new Error(
          "The recorded currency has changed. Refresh the account.",
        );
      if (user.currencyConfirmedAt) return snapshot(user);
      return snapshot(
        await tx.user.update({
          where: { id },
          data: { currencyConfirmedAt: new Date() },
          select: fields,
        }),
      );
    },
    { allowUnconfirmed: true },
  );
}

export async function saveAccountSettings(
  patch: z.infer<typeof patchSchema>,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  const { currency, language, theme, name, image, preferredAddMode, discreetMode } =
    patchSchema.parse(patch);
  const row = await ledgerWrite(
    id,
    expected,
    async (tx) => {
      if (currency) await setLedgerCurrency(tx, id, currency);
      return tx.user.update({
        where: { id },
        data: {
          language,
          theme,
          name,
          preferredAddMode,
          discreetMode,
          ...(image === null && {
            image: null,
            avatarData: null,
            avatarMime: null,
          }),
        },
        select: fields,
      });
    },
    { allowUnconfirmed: true },
  );
  if (language || theme) await writeAppearance(accountAppearance(row), id);
  return snapshot(row);
}

// Public sign-in pages share the appearance controls with the account screen.
export async function saveAppearance(
  patch: { language?: Language; theme?: Theme },
  expectedOwner?: string | null,
) {
  const valid = patchSchema.pick({ language: true, theme: true }).parse(patch);
  const id = await getUserId();
  if (expectedOwner !== undefined && expectedOwner !== id)
    throw new Error("The account has changed. Refresh your preferences.");
  if (id) {
    const row = await prisma.user.update({
      where: { id },
      data: valid,
      select: { theme: true, language: true },
    });
    await writeAppearance(accountAppearance(row), id);
  } else {
    await writeAppearance(valid);
  }
}

export async function setIntegrationKey(
  provider: ProviderName,
  key: string | null,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  if (provider !== "groq" && provider !== "gemini")
    throw new Error("Unknown integration.");
  const clean =
    key === null ? null : z.string().trim().min(10).max(1024).parse(key);
  const stored =
    clean === null ? null : encryptProviderKey(id, provider, clean);
  const row = await ledgerWrite(
    id,
    expected,
    (tx) =>
      tx.user.update({
        where: { id },
        data: provider === "groq" ? { groqKey: stored } : { geminiKey: stored },
        select: { groqKey: true, geminiKey: true },
      }),
    { allowUnconfirmed: true },
  );
  return { groq: Boolean(row.groqKey), gemini: Boolean(row.geminiKey) };
}

export async function setAccountAvatar(
  form: FormData,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  const quota = await rateLimit("avatar-upload", id, 20);
  if (!quota.allowed)
    throw new LedgerError("Too many uploads. Try again later.", 429);
  const photo = form.get("avatar");
  if (!(photo instanceof Blob) || !photo.size || photo.size > 2 * 1024 * 1024)
    throw new Error("Choose an image up to 2 MB.");
  const input = sharp(Buffer.from(await photo.arrayBuffer()), {
    limitInputPixels: 24_000_000,
    failOn: "error",
  });
  const metadata = await input.metadata();
  if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format))
    throw new Error("Choose a JPEG, PNG or WebP image.");
  const thumbnail = await input
    .rotate()
    .resize(192, 192, { fit: "cover", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  const image = `/api/account/avatar?v=${randomUUID()}`;
  await ledgerWrite(
    id,
    expected,
    (tx) =>
      tx.user.update({
        where: { id },
        data: {
          image,
          avatarData: new Uint8Array(thumbnail),
          avatarMime: "image/webp",
        },
        select: { id: true },
      }),
    { allowUnconfirmed: true },
  );
  return image;
}

export async function resetLedgerData(
  confirmation: string,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  const clean = confirmation.trim();
  if (
    clean.toUpperCase() !== "RESET" &&
    clean !== "مسح" &&
    clean !== "إعادة ضبط"
  ) {
    throw new LedgerError("Type RESET to confirm clearing your ledger", 400);
  }
  await ledgerWrite(
    id,
    expected,
    async (tx) => {
      await tx.bankAlert.deleteMany({ where: { userId: id } });
      await tx.transaction.deleteMany({ where: { userId: id } });
      await tx.debt.deleteMany({ where: { userId: id } });
      await tx.wallet.deleteMany({ where: { userId: id } });
      await tx.reminderPreference.deleteMany({ where: { userId: id } });
      await tx.pushSubscription.deleteMany({ where: { userId: id } });
      await tx.budgetCycle.deleteMany({ where: { userId: id } });
      await tx.monthlySettings.deleteMany({ where: { userId: id } });
      await tx.goal.deleteMany({ where: { userId: id } });
      await tx.installment.deleteMany({ where: { userId: id } });
      await tx.recurringExpense.deleteMany({ where: { userId: id } });
      await tx.gameya.deleteMany({ where: { userId: id } });
      await tx.merchantRule.deleteMany({ where: { userId: id } });
      await tx.ledgerOperation.deleteMany({ where: { userId: id } });
      await tx.category.updateMany({
        where: { userId: id },
        data: { monthlyLimit: null, icon: null },
      });
      await tx.user.update({
        where: { id },
        data: { currencyLockedAt: null },
      });
    },
    { allowUnconfirmed: true },
  );
  return { success: true };
}

export async function deleteUserAccount(confirmationEmail: string) {
  const id = await requireUserId();
  const cleanEmail = confirmationEmail.trim().toLowerCase();
  if (!cleanEmail) {
    throw new LedgerError("Enter your account email to confirm deletion", 400);
  }
  await ledgerWrite(
    id,
    undefined,
    async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id },
        select: { email: true },
      });
      if (cleanEmail !== user.email.trim().toLowerCase()) {
        throw new LedgerError(
          "Enter your account email to confirm deletion",
          400,
        );
      }
      await tx.user.delete({ where: { id } });
    },
    { allowUnconfirmed: true },
  );
  return { success: true };
}

export async function getReminderPreference(expectedOwner?: string) {
  const id = await requireUserId();
  if (expectedOwner !== undefined && expectedOwner !== id)
    throw new Error("The account has changed. Refresh your preferences.");
  return readReminderPreference(id);
}

export async function updateReminderPreference(
  patch: z.infer<typeof reminderPreferenceSchema>,
  expected?: LedgerContext,
) {
  const id = await requireUserId();
  const valid = reminderPreferenceSchema.parse(patch);
  return ledgerWrite(
    id,
    expected,
    async (tx) => {
      const row = await tx.reminderPreference.upsert({
        where: { userId: id },
        create: {
          userId: id,
          inAppEnabled: valid.inAppEnabled ?? true,
          pushEnabled: valid.pushEnabled ?? false,
          emailDigestEnabled: valid.emailDigestEnabled ?? false,
          daysBefore: valid.daysBefore ?? 3,
          dailyBudgetAlert: valid.dailyBudgetAlert ?? true,
        },
        update: valid,
      });
      return serializeReminderPreference(row);
    },
    { allowUnconfirmed: true },
  );
}
