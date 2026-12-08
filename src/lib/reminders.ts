import { sendNotification, type PushSubscription as WebPushSubscription, type RequestOptions } from "web-push";
import { prisma } from "@/lib/prisma";
import { sendReminderDigestEmail } from "@/lib/email";
import { addDays, cairoDate, cents, formatMoney, sqlDay } from "@/lib/finance";
import { overviewFor } from "@/lib/finance-db";
import { categoryLabel } from "@/lib/i18n/categories";
import { serializeReminderPreference } from "@/lib/serializers";
import type {
  FinanceOverview,
  Occurrence,
  ReminderPreferenceRecord,
} from "@/lib/types";

export interface BudgetAlertItem {
  category: string;
  spent: number;
  limit: number;
  percent: number;
  exceeded: boolean;
}

export interface ReminderDigest {
  overdue: Occurrence[];
  dueSoon: Occurrence[];
  budgetAlerts: BudgetAlertItem[];
  hasAlerts: boolean;
  title: string;
  summary: string;
}

export interface DispatchRemindersSummary {
  today: string;
  processedUsers: number;
  pushSent: number;
  pushRemoved: number;
  emailsSent: number;
  skippedNoAlerts: number;
  vapidConfigured: boolean;
  errors: number;
}

export interface DispatchReminderDeps {
  sendPush?: (
    subscription: WebPushSubscription,
    payload: string,
    options: RequestOptions,
  ) => Promise<unknown>;
  sendEmail?: (params: {
    to: string;
    language: string;
    subject: string;
    html: string;
    text: string;
  }) => Promise<unknown>;
}

export function getVapidConfig() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function isVapidConfigured(): boolean {
  return getVapidConfig() !== null;
}

export function defaultReminderPreference(): ReminderPreferenceRecord {
  return {
    inAppEnabled: true,
    pushEnabled: false,
    emailDigestEnabled: false,
    daysBefore: 3,
    dailyBudgetAlert: true,
  };
}

export async function readReminderPreference(
  userId: string,
): Promise<ReminderPreferenceRecord> {
  const row = await prisma.reminderPreference.findUnique({
    where: { userId },
  });
  return row ? serializeReminderPreference(row) : defaultReminderPreference();
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dedupeOccurrences(items: Occurrence[]): Occurrence[] {
  const seen = new Map<string, Occurrence>();
  for (const item of items) {
    if (item.paid) continue;
    const key = `${item.kind}|${item.commitmentId}|${item.dueDate}`;
    if (!seen.has(key)) seen.set(key, item);
  }
  return Array.from(seen.values()).sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.name.localeCompare(b.name) ||
      a.commitmentId.localeCompare(b.commitmentId),
  );
}

export function buildReminderDigest(
  overview: Pick<
    FinanceOverview,
    "occurrences" | "overdueOccurrences" | "categories" | "breakdown" | "currency"
  > & { language?: string },
  pref: Pick<
    ReminderPreferenceRecord,
    "daysBefore" | "dailyBudgetAlert"
  > &
    Partial<ReminderPreferenceRecord>,
  today = cairoDate(),
  language?: "ar-eg" | "en",
): ReminderDigest {
  const lang =
    language ?? (overview.language === "en" ? "en" : "ar-eg");
  const en = lang === "en";
  const daysBefore = Math.max(0, Math.min(30, Math.floor(pref.daysBefore ?? 3)));
  const horizon = addDays(today, daysBefore);

  const overdue = dedupeOccurrences([
    ...(overview.overdueOccurrences ?? []).filter((o) => o.dueDate < today),
    ...(overview.occurrences ?? []).filter((o) => o.dueDate < today),
  ]);

  const dueSoon = dedupeOccurrences(
    (overview.occurrences ?? []).filter(
      (o) => o.dueDate >= today && o.dueDate <= horizon,
    ),
  );

  const budgetAlerts: BudgetAlertItem[] = [];
  if (pref.dailyBudgetAlert !== false) {
    const spentByCategory = new Map<string, number>();
    for (const row of overview.breakdown ?? []) {
      spentByCategory.set(row.category, row.total);
    }
    for (const cat of overview.categories ?? []) {
      if (cat.archived || !cat.monthlyLimit || cat.monthlyLimit <= 0) continue;
      const spent = spentByCategory.get(cat.name) ?? 0;
      const limitCents = cents(cat.monthlyLimit);
      const spentCents = cents(spent);
      if (limitCents > 0 && spentCents * 100 >= limitCents * 80) {
        budgetAlerts.push({
          category: cat.name,
          spent,
          limit: cat.monthlyLimit,
          percent: Math.round((spentCents / limitCents) * 100),
          exceeded: spentCents > limitCents,
        });
      }
    }
    budgetAlerts.sort(
      (a, b) => b.percent - a.percent || a.category.localeCompare(b.category),
    );
  }

  const hasAlerts =
    overdue.length > 0 || dueSoon.length > 0 || budgetAlerts.length > 0;

  const title = en ? "Masareef Daily Reminder" : "تذكير مصاريف اليومي";

  let summary: string;
  if (!hasAlerts) {
    summary = en
      ? "No overdue bills, upcoming commitments, or budget alerts."
      : "لا توجد التزامات متأخرة أو مستحقة قريباً أو تنبيهات ميزانية.";
  } else {
    const parts: string[] = [];
    if (overdue.length > 0) {
      parts.push(
        en
          ? `${overdue.length} overdue`
          : `${overdue.length} التزام متأخر`,
      );
    }
    if (dueSoon.length > 0) {
      parts.push(
        en
          ? `${dueSoon.length} due within ${daysBefore}d`
          : `${dueSoon.length} مستحق خلال ${daysBefore} يوم`,
      );
    }
    if (budgetAlerts.length > 0) {
      parts.push(
        en
          ? `${budgetAlerts.length} category budget alert(s)`
          : `${budgetAlerts.length} تنبيه ميزانية فئة`,
      );
    }
    summary = parts.join(" · ");
  }

  return {
    overdue,
    dueSoon,
    budgetAlerts,
    hasAlerts,
    title,
    summary,
  };
}

function renderReminderEmailContent(
  digest: ReminderDigest,
  currency: string,
  today: string,
  language: "ar-eg" | "en",
) {
  const en = language === "en";
  const textLines: string[] = [
    `${digest.title} (${today})`,
    digest.summary,
    "",
  ];
  const htmlSections: string[] = [
    `<p style="color:#5D6975;margin:0 0 16px">${escapeHtml(digest.summary)}</p>`,
  ];

  if (digest.overdue.length > 0) {
    const heading = en ? "Overdue commitments" : "التزامات متأخرة";
    textLines.push(`${heading}:`);
    htmlSections.push(
      `<h3 style="font-size:15px;margin:16px 0 8px;color:#9B2C2C">${heading}</h3><ul style="margin:0;padding-${en ? "left" : "right"}:18px">`,
    );
    for (const item of digest.overdue) {
      const amt = formatMoney(item.amount, currency, language);
      textLines.push(`- ${item.name} (${item.dueDate}): ${amt}`);
      htmlSections.push(
        `<li style="margin-bottom:4px"><strong>${escapeHtml(item.name)}</strong> (${escapeHtml(item.dueDate)}) — ${escapeHtml(amt)}</li>`,
      );
    }
    htmlSections.push("</ul>");
    textLines.push("");
  }

  if (digest.dueSoon.length > 0) {
    const heading = en ? "Due soon" : "مستحقة قريباً";
    textLines.push(`${heading}:`);
    htmlSections.push(
      `<h3 style="font-size:15px;margin:16px 0 8px;color:#202B36">${heading}</h3><ul style="margin:0;padding-${en ? "left" : "right"}:18px">`,
    );
    for (const item of digest.dueSoon) {
      const amt = formatMoney(item.amount, currency, language);
      textLines.push(`- ${item.name} (${item.dueDate}): ${amt}`);
      htmlSections.push(
        `<li style="margin-bottom:4px"><strong>${escapeHtml(item.name)}</strong> (${escapeHtml(item.dueDate)}) — ${escapeHtml(amt)}</li>`,
      );
    }
    htmlSections.push("</ul>");
    textLines.push("");
  }

  if (digest.budgetAlerts.length > 0) {
    const heading = en ? "Category budget alerts" : "تنبيهات ميزانية الفئات";
    textLines.push(`${heading}:`);
    htmlSections.push(
      `<h3 style="font-size:15px;margin:16px 0 8px;color:#9C5A00">${heading}</h3><ul style="margin:0;padding-${en ? "left" : "right"}:18px">`,
    );
    for (const alert of digest.budgetAlerts) {
      const label = categoryLabel(alert.category, !en);
      const spent = formatMoney(alert.spent, currency, language);
      const limit = formatMoney(alert.limit, currency, language);
      textLines.push(`- ${label}: ${spent} / ${limit} (${alert.percent}%)`);
      htmlSections.push(
        `<li style="margin-bottom:4px"><strong>${escapeHtml(label)}</strong>: ${escapeHtml(spent)} / ${escapeHtml(limit)} (${alert.percent}%)</li>`,
      );
    }
    htmlSections.push("</ul>");
    textLines.push("");
  }

  const appUrl = process.env.NEXTAUTH_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    const safeUrl = escapeHtml(appUrl);
    const cta = en ? "Open Masareef" : "افتح مصاريف";
    htmlSections.push(
      `<p style="margin:20px 0 0"><a href="${safeUrl}" style="background:#254B8D;color:white;padding:10px 18px;display:inline-block;border-radius:6px;text-decoration:none">${cta}</a></p>`,
    );
    textLines.push(appUrl);
  }

  return {
    html: htmlSections.join(""),
    text: textLines.join("\n").trim(),
  };
}

export async function dispatchRemindersForDueUsers(
  now = new Date(),
  deps: DispatchReminderDeps = {},
): Promise<DispatchRemindersSummary> {
  const today = cairoDate(now);
  const todaySql = sqlDay(today);
  const vapid = getVapidConfig();
  const sendPush = deps.sendPush ?? sendNotification;
  const sendEmail = deps.sendEmail ?? sendReminderDigestEmail;

  const duePrefs = await prisma.reminderPreference.findMany({
    where: {
      OR: [{ pushEnabled: true }, { emailDigestEnabled: true }],
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          language: true,
          pushSubscriptions: {
            select: {
              id: true,
              endpoint: true,
              p256dh: true,
              auth: true,
            },
          },
        },
      },
    },
  });

  let pushSent = 0;
  let pushRemoved = 0;
  let emailsSent = 0;
  let skippedNoAlerts = 0;
  let errors = 0;

  for (const pref of duePrefs) {
    try {
      // Compute user overview inside a short DB transaction and close it before any network I/O.
      const overview = await prisma.$transaction(
        (tx) => overviewFor(tx, pref.userId),
        { isolationLevel: "RepeatableRead", timeout: 15000 },
      );

      const lang: "ar-eg" | "en" =
        pref.user.language === "en" ? "en" : "ar-eg";
      const digest = buildReminderDigest(
        overview,
        serializeReminderPreference(pref),
        today,
        lang,
      );

      if (!digest.hasAlerts) {
        skippedNoAlerts += 1;
        continue;
      }

      if (pref.pushEnabled && vapid && pref.user.pushSubscriptions.length > 0) {
        const payload = JSON.stringify({
          title: digest.title,
          body: digest.summary,
          url: "/",
          tag: `masareef-reminder-${today}`,
        });
        const staleIds: string[] = [];

        for (const sub of pref.user.pushSubscriptions) {
          try {
            await sendPush(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
              {
                vapidDetails: vapid,
                TTL: 86400,
              },
            );
            pushSent += 1;
          } catch (err) {
            const status =
              err && typeof err === "object" && "statusCode" in err
                ? Number((err as { statusCode?: unknown }).statusCode)
                : 0;
            if (status === 404 || status === 410) {
              staleIds.push(sub.id);
            } else {
              errors += 1;
              console.error(
                "[reminder-push-error]",
                err instanceof Error ? err.name : "unknown",
                status || "",
              );
            }
          }
        }

        if (staleIds.length > 0) {
          const deleted = await prisma.pushSubscription.deleteMany({
            where: { id: { in: staleIds } },
          });
          pushRemoved += deleted.count;
        }
      }

      if (pref.emailDigestEnabled && pref.user.email) {
        const claimed = await prisma.reminderPreference.updateMany({
          where: {
            userId: pref.userId,
            OR: [
              { lastDigestSentOn: null },
              { lastDigestSentOn: { lt: todaySql } },
            ],
          },
          data: { lastDigestSentOn: todaySql },
        });

        if (claimed.count === 1) {
          const content = renderReminderEmailContent(
            digest,
            overview.currency,
            today,
            lang,
          );
          try {
            await sendEmail({
              to: pref.user.email,
              language: lang,
              subject: digest.title,
              html: content.html,
              text: content.text,
            });
            emailsSent += 1;
          } catch (err) {
            errors += 1;
            console.error(
              "[reminder-email-error]",
              err instanceof Error ? err.name : "unknown",
            );
            await prisma.reminderPreference
              .updateMany({
                where: {
                  userId: pref.userId,
                  lastDigestSentOn: todaySql,
                },
                data: { lastDigestSentOn: pref.lastDigestSentOn },
              })
              .catch(() => undefined);
          }
        }
      }
    } catch (err) {
      errors += 1;
      console.error(
        "[reminder-user-error]",
        err instanceof Error ? err.name : "unknown",
      );
    }
  }

  return {
    today,
    processedUsers: duePrefs.length,
    pushSent,
    pushRemoved,
    emailsSent,
    skippedNoAlerts,
    vapidConfigured: Boolean(vapid),
    errors,
  };
}
