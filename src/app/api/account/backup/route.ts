import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/session";
import { rateLimit, limitedResponse } from "@/lib/rate-limit";
import { cairoDate, dateColumn } from "@/lib/finance";
import {
  serializeCategory,
  serializeCycle,
  serializeDebt,
  serializeGameya,
  serializeGoal,
  serializeInstallment,
  serializeRecurringExpense,
  serializeReminderPreference,
  serializeSettings,
  serializeTransaction,
  serializeWallet,
} from "@/lib/serializers";

export const runtime = "nodejs";

export async function GET() {
  try {
    const id = await getUserId();
    if (!id) {
      return Response.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const quota = await rateLimit("account-backup", id, 10);
    if (!quota.allowed) return limitedResponse(quota.retryAfter);

    const backup = await prisma.$transaction(
      async (tx) => {
        const [
          user,
          categories,
          budgetCycles,
          monthlySettings,
          goals,
          installments,
          recurringExpenses,
          gameyas,
          transactions,
          merchantRules,
          bankMessageFormats,
          bankAlerts,
          bankDeviceTokens,
          wallets,
          debts,
          reminderPreference,
        ] = await Promise.all([
          tx.user.findUniqueOrThrow({
            where: { id },
            select: {
              id: true,
              email: true,
              name: true,
              currency: true,
              currencyConfirmedAt: true,
              currencyLockedAt: true,
              language: true,
              theme: true,
              preferredAddMode: true,
              discreetMode: true,
              createdAt: true,
              updatedAt: true,
            },
          }),
          tx.category.findMany({
            where: { userId: id },
            orderBy: [{ order: "asc" }, { name: "asc" }],
          }),
          tx.budgetCycle.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.monthlySettings.findMany({
            where: { userId: id },
            orderBy: { month: "desc" },
          }),
          tx.goal.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.installment.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.recurringExpense.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.gameya.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.transaction.findMany({
            where: { userId: id },
            orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
          }),
          tx.merchantRule.findMany({
            where: { userId: id },
            orderBy: [{ hitCount: "desc" }, { merchantKey: "asc" }],
          }),
          tx.bankMessageFormat.findMany({
            where: { userId: id },
            orderBy: [{ senderNormalized: "asc" }, { nameKey: "asc" }],
          }),
          tx.bankAlert.findMany({
            where: { userId: id },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          }),
          tx.bankDeviceToken.findMany({
            where: { userId: id },
            select: {
              id: true,
              name: true,
              tokenHint: true,
              allowedSenders: true,
              currency: true,
              createdAt: true,
              lastUsedAt: true,
              revokedAt: true,
            },
            orderBy: { createdAt: "desc" },
          }),
          tx.wallet.findMany({
            where: { userId: id },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          }),
          tx.debt.findMany({
            where: { userId: id },
            orderBy: { createdAt: "desc" },
          }),
          tx.reminderPreference.findUnique({
            where: { userId: id },
          }),
        ]);

        return {
          exportedAt: new Date().toISOString(),
          version: 3,
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            currency: user.currency,
            currencyConfirmedAt: user.currencyConfirmedAt?.toISOString() ?? null,
            currencyLockedAt: user.currencyLockedAt?.toISOString() ?? null,
            language: user.language,
            theme: user.theme,
            preferredAddMode: user.preferredAddMode,
            discreetMode: user.discreetMode,
            createdAt: user.createdAt.toISOString(),
            updatedAt: user.updatedAt.toISOString(),
          },
          categories: categories.map((c) => ({
            ...serializeCategory(c),
            order: c.order,
          })),
          budgetCycles: budgetCycles.map(serializeCycle),
          monthlySettings: monthlySettings.map(serializeSettings),
          goals: goals.map(serializeGoal),
          installments: installments.map(serializeInstallment),
          recurringExpenses: recurringExpenses.map(serializeRecurringExpense),
          gameyas: gameyas.map(serializeGameya),
          transactions: transactions.map((t) => ({
            ...serializeTransaction(t),
            notes: t.notes ?? null,
          })),
          merchantRules: merchantRules.map((r) => ({
            id: r.id,
            merchantKey: r.merchantKey,
            category: r.category,
            hitCount: r.hitCount,
            createdAt: r.createdAt.toISOString(),
            updatedAt: r.updatedAt.toISOString(),
          })),
          bankMessageFormats: bankMessageFormats.map((f) => ({
            id: f.id,
            name: f.name,
            sender: f.senderNormalized,
            pattern: f.pattern,
            direction: f.direction,
            currency: f.currency,
            defaultCategory: f.defaultCategory,
            dateOrder: f.dateOrder,
            createdAt: f.createdAt.toISOString(),
            updatedAt: f.updatedAt.toISOString(),
          })),
          bankAlerts: bankAlerts.map((a) => ({
            id: a.id,
            source: a.source,
            status: a.status,
            sender: a.sender,
            direction: a.direction,
            amount: a.amount === null ? null : Number(a.amount),
            currency: a.currency,
            postedOn: a.postedOn ? dateColumn(a.postedOn) : null,
            description: a.description,
            reference: a.reference,
            receivedAt: a.receivedAt?.toISOString() ?? null,
            possibleDuplicate: a.possibleDuplicate,
            createdAt: a.createdAt.toISOString(),
            decidedAt: a.decidedAt?.toISOString() ?? null,
            transactionId: a.transactionId,
          })),
          bankDeviceTokens: bankDeviceTokens.map((d) => ({
            id: d.id,
            name: d.name,
            tokenHint: d.tokenHint,
            allowedSenders: d.allowedSenders,
            currency: d.currency,
            createdAt: d.createdAt.toISOString(),
            lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
            revokedAt: d.revokedAt?.toISOString() ?? null,
          })),
          wallets: wallets.map(serializeWallet),
          debts: debts.map(serializeDebt),
          reminderPreference: reminderPreference
            ? serializeReminderPreference(reminderPreference)
            : null,
        };
      },
      { isolationLevel: "RepeatableRead", timeout: 15000 },
    );

    return new Response(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="Masareef-backup_${cairoDate()}.json"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[backup-error]", err instanceof Error ? err.name : "unknown");
    return Response.json(
      { error: "Could not generate backup." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
