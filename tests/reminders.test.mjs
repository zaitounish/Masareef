import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const src = fileURLToPath(new URL("../src", import.meta.url));
const load = createJiti(import.meta.url, {
  alias: { "@": src },
  tryNative: false,
});

const {
  isVapidConfigured,
  buildReminderDigest,
} = load("../src/lib/reminders.ts");

test("isVapidConfigured requires all three VAPID environment variables", () => {
  const prevPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const prevPriv = process.env.VAPID_PRIVATE_KEY;
  const prevSub = process.env.VAPID_SUBJECT;
  try {
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    assert.equal(isVapidConfigured(), false);

    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub-key-test";
    process.env.VAPID_PRIVATE_KEY = "priv-key-test";
    assert.equal(isVapidConfigured(), false);

    process.env.VAPID_SUBJECT = "mailto:alerts@masareef.test";
    assert.equal(isVapidConfigured(), true);
  } finally {
    if (prevPub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prevPub;
    if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPriv;
    if (prevSub === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = prevSub;
  }
});

test("buildReminderDigest detects overdue, due-soon, and 80%/100%+ cap alerts in EN and AR", () => {
  const overview = {
    ownerId: "u-rem",
    currency: "EGP",
    currencyLocked: false,
    currencyConfirmed: true,
    cycles: [],
    activeCycle: null,
    selectedCycle: null,
    categories: [
      { id: "c1", name: "Food", color: "#965242", order: 0, isDefault: true, archived: false, monthlyLimit: 1000 },
      { id: "c2", name: "Transportation", color: "#407073", order: 1, isDefault: true, archived: false, monthlyLimit: 500 },
      { id: "c3", name: "Lifestyle", color: "#78658a", order: 2, isDefault: true, archived: false, monthlyLimit: 500 },
    ],
    installments: [],
    recurringExpenses: [],
    gameyas: [],
    goals: [],
    overdueOccurrences: [
      {
        kind: "recurring",
        commitmentId: "r1",
        name: "Internet",
        category: "Bills",
        dueDate: "2026-12-06",
        amount: 250,
        paid: false,
      },
    ],
    occurrences: [
      {
        kind: "installment",
        commitmentId: "i1",
        name: "Phone",
        category: "Instalments",
        dueDate: "2026-12-10",
        amount: 400,
        paid: false,
      },
      {
        kind: "recurring",
        commitmentId: "r2",
        name: "Paid Bill",
        category: "Bills",
        dueDate: "2026-12-09",
        amount: 100,
        paid: true,
      },
      {
        kind: "gameya",
        commitmentId: "g1",
        name: "Far Future",
        category: "Gam'eya",
        dueDate: "2026-12-20",
        amount: 500,
        paid: false,
      },
    ],
    totals: {
      income: 5000,
      budget: 3000,
      sadqaGoal: 0,
      spent: 1500,
      sadqaSpent: 0,
      remaining: 1500,
      reserved: 400,
      savingsTransfers: 0,
      available: 1100,
      cashOut: 1500,
      receipts: 0,
      spentToday: 0,
      paceDelta: null,
      safeDaily: null,
      daysLeft: 23,
    },
    recent: [],
    breakdown: [
      { category: "Food", total: 850, percent: 0.5 },
      { category: "Transportation", total: 600, percent: 0.35 },
      { category: "Lifestyle", total: 100, percent: 0.15 },
    ],
    pacing: [],
  };

  const enDigest = buildReminderDigest(
    overview,
    { daysBefore: 3, dailyBudgetAlert: true },
    "2026-12-08",
    "en",
  );
  assert.equal(enDigest.hasAlerts, true);
  assert.equal(enDigest.overdue.length, 1);
  assert.equal(enDigest.dueSoon.length, 1);
  assert.equal(enDigest.dueSoon[0].name, "Phone");
  assert.equal(enDigest.budgetAlerts.length, 2);

  const foodAlert = enDigest.budgetAlerts.find((a) => a.category === "Food");
  const transAlert = enDigest.budgetAlerts.find((a) => a.category === "Transportation");
  assert.equal(foodAlert?.percent, 85);
  assert.equal(foodAlert?.exceeded, false);
  assert.equal(transAlert?.percent, 120);
  assert.equal(transAlert?.exceeded, true);
  assert.ok(enDigest.title.length > 0 && enDigest.summary.length > 0);
  assert.match(enDigest.summary, /overdue|due|budget/i);

  const arDigest = buildReminderDigest(
    overview,
    { daysBefore: 3, dailyBudgetAlert: true },
    "2026-12-08",
    "ar-eg",
  );
  assert.equal(arDigest.hasAlerts, true);
  assert.ok(/[\u0600-\u06FF]/.test(arDigest.title));
  assert.ok(/[\u0600-\u06FF]/.test(arDigest.summary));

  const noBudgetDigest = buildReminderDigest(
    { ...overview, overdueOccurrences: [], occurrences: [] },
    { daysBefore: 3, dailyBudgetAlert: false },
    "2026-12-08",
    "en",
  );
  assert.equal(noBudgetDigest.hasAlerts, false);
  assert.equal(noBudgetDigest.budgetAlerts.length, 0);
});

const testUrl = process.env.MASAREEF_TEST_DATABASE_URL;
function verifiedDbUrl() {
  const url = new URL(testUrl);
  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
    "The database must be on loopback",
  );
  assert.match(
    url.pathname,
    /^\/masareef_(finance|test|qa)(_[a-z0-9]+)?$/,
    "Use a disposable finance database",
  );
  return url.toString();
}

test("/api/cron/reminders enforces 503 when CRON_SECRET unset and 401 on bad bearer", async () => {
  const cronRoute = load("../src/app/api/cron/reminders/route.ts");
  const prevSecret = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    const res503 = await cronRoute.GET(new Request("http://localhost/api/cron/reminders"));
    assert.equal(res503.status, 503);

    process.env.CRON_SECRET = "qa-cron-secret-value";
    const res401Missing = await cronRoute.GET(new Request("http://localhost/api/cron/reminders"));
    assert.equal(res401Missing.status, 401);

    const res401Wrong = await cronRoute.POST(
      new Request("http://localhost/api/cron/reminders", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      }),
    );
    assert.equal(res401Wrong.status, 401);
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

test(
  "dispatchRemindersForDueUsers enforces per-Cairo-day email idempotency, cleans 410 push subs, and /api/cron/reminders returns 200",
  { skip: !testUrl },
  async () => {
    process.env.DATABASE_URL = verifiedDbUrl();
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || randomBytes(32).toString("hex");
    process.env.MASAREEF_KEYS_SECRET =
      process.env.MASAREEF_KEYS_SECRET || randomBytes(32).toString("hex");

    const { prisma } = load("../src/lib/prisma.ts");
    const { cairoDate } = load("../src/lib/finance.ts");
    const { dispatchRemindersForDueUsers } = load("../src/lib/reminders.ts");
    const cronRoute = load("../src/app/api/cron/reminders/route.ts");

    const prevCron = process.env.CRON_SECRET;
    const prevPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const prevPriv = process.env.VAPID_PRIVATE_KEY;
    const prevSub = process.env.VAPID_SUBJECT;

    const email = `${randomUUID()}@qa.invalid`;
    const ownerRow = await prisma.user.create({
      data: {
        email,
        language: "en",
        currency: "EGP",
        currencyConfirmedAt: new Date(),
      },
    });
    const owner = ownerRow.id;

    try {
      const today = cairoDate();
      const month = today.slice(0, 7);
      await prisma.budgetCycle.create({
        data: {
          userId: owner,
          mode: "monthly",
          month,
          income: 5000,
          budget: 2000,
          sadqaGoal: 0,
          isActive: true,
        },
      });
      await prisma.category.create({
        data: {
          userId: owner,
          name: "Food",
          color: "#965242",
          order: 0,
          isDefault: true,
          monthlyLimit: 100,
        },
      });
      await prisma.transaction.create({
        data: {
          userId: owner,
          date: new Date(`${today}T00:00:00Z`),
          amount: 120,
          description: "Cap exceeded meal",
          category: "Food",
          kind: "expense",
        },
      });
      await prisma.reminderPreference.create({
        data: {
          userId: owner,
          inAppEnabled: true,
          pushEnabled: true,
          emailDigestEnabled: true,
          daysBefore: 3,
          dailyBudgetAlert: true,
        },
      });

      const validEndpoint = `https://push.qa.invalid/${randomUUID()}`;
      const expiredEndpoint = `https://push.qa.invalid/${randomUUID()}`;
      await prisma.pushSubscription.createMany({
        data: [
          {
            userId: owner,
            endpoint: validEndpoint,
            p256dh: "p256dh-valid",
            auth: "auth-valid",
          },
          {
            userId: owner,
            endpoint: expiredEndpoint,
            p256dh: "p256dh-expired",
            auth: "auth-expired",
          },
        ],
      });

      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "vapid-pub-test";
      process.env.VAPID_PRIVATE_KEY = "vapid-priv-test";
      process.env.VAPID_SUBJECT = "mailto:qa@masareef.test";

      const emailsToOwner = [];
      const pushCalls = [];
      const deps = {
        async sendEmail(args) {
          if (args.to === email) emailsToOwner.push(args);
        },
        async sendPush(sub) {
          pushCalls.push(sub.endpoint);
          if (sub.endpoint === expiredEndpoint) {
            const err = new Error("Gone");
            err.statusCode = 410;
            throw err;
          }
        },
      };

      const firstRun = await dispatchRemindersForDueUsers(new Date(), deps);
      assert.equal(firstRun.today, today);
      assert.equal(emailsToOwner.length, 1);
      assert.ok(pushCalls.includes(validEndpoint));
      assert.ok(pushCalls.includes(expiredEndpoint));
      assert.ok(firstRun.pushRemoved >= 1);

      const remainingSubs = await prisma.pushSubscription.findMany({
        where: { userId: owner },
      });
      assert.equal(remainingSubs.length, 1);
      assert.equal(remainingSubs[0].endpoint, validEndpoint);

      const prefAfterFirst = await prisma.reminderPreference.findUniqueOrThrow({
        where: { userId: owner },
      });
      assert.equal(prefAfterFirst.lastDigestSentOn.toISOString().slice(0, 10), today);

      // Second run on the same Cairo day must NOT send another email digest
      const secondRun = await dispatchRemindersForDueUsers(new Date(), deps);
      assert.equal(secondRun.today, today);
      assert.equal(emailsToOwner.length, 1);

      // /api/cron/reminders returns 200 with valid Bearer secret
      process.env.CRON_SECRET = "qa-cron-valid";
      const res200 = await cronRoute.GET(
        new Request("http://localhost/api/cron/reminders", {
          headers: { authorization: "Bearer qa-cron-valid" },
        }),
      );
      assert.equal(res200.status, 200);
      const json200 = await res200.json();
      assert.equal(json200.ok, true);
      assert.equal(json200.today, today);
    } finally {
      await prisma.user.deleteMany({ where: { id: owner } });
      await prisma.$disconnect();
      if (prevCron === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevCron;
      if (prevPub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = prevPub;
      if (prevPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prevPriv;
      if (prevSub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prevSub;
    }
  },
);
