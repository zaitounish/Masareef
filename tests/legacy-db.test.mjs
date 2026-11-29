import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import context from "./support/backend-context.cjs";

const fixture =
  process.env.MASAREEF_LEGACY_TEST_URL ||
  process.env.MASAREEF_TEST_DATABASE_URL;
const month = (key, income = 600, budget = 0) => ({
  row: { type: "month", data: { month: key, income, budget, sadqaGoal: 0 } },
  ordinal: 0,
});
const purchase = (id) => ({
  row: {
    type: "transaction",
    data: {
      ...(id && { id }),
      date: "2026-11-19T12:00:00Z",
      description: "Metro",
      category: "Transportation",
      amount: 3.49,
    },
  },
  ordinal: 0,
});
const savings = (id, currentAmount) => ({
  row: {
    type: "goal",
    data: { id, title: "Books", targetAmount: 200, currentAmount },
  },
  ordinal: 0,
  priorImport: true,
});

test(
  "legacy recovery reconciles monthly plans, interrupted imports and old expense and goal matches",
  { skip: !fixture },
  async (suite) => {
    const url = new URL(fixture);
    assert.ok(
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
        /^\/masareef_(legacy|finance|test|qa)(_[a-z0-9]+)?$/.test(url.pathname),
      "Use disposable local PostgreSQL.",
    );
    process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
    const shim = fileURLToPath(
      new URL("support/backend-context.cjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: {
        "@/lib/session": shim,
        "@": fileURLToPath(new URL("../src", import.meta.url)),
      },
    });
    const { prisma } = load("../src/lib/prisma.ts");
    const { importLegacyBatch } = load("../src/lib/legacy-import.ts");
    const users = [];
    async function account() {
      const row = await prisma.user.create({
        data: { email: randomUUID() + "@example.invalid" },
        select: { id: true },
      });
      users.push(row.id);
      return row.id;
    }
    const run = (owner, items, currency = "EGP", sourceNamespace) =>
      context.run(owner, () =>
        importLegacyBatch({ owner, items, currency, sourceNamespace }),
      );
    const fault = (reason, index = 0) => ({
      ok: false,
      index,
      reason,
      candidates: [],
    });
    try {
      await suite.test(
        "currency must match the ledger; monthly settings regain their live period and preserve a zero budget",
        async () => {
          const owner = await account();
          const item = month("2026-08", 100.25);
          await prisma.monthlySettings.create({
            data: { userId: owner, ...item.row.data },
          });
          assert.deepEqual(await run(owner, [item], "USD"), fault("currency"));
          assert.deepEqual(
            await context.run(owner, () =>
              importLegacyBatch({ owner, items: [item] }),
            ),
            fault("currency"),
          );
          assert.equal(
            await prisma.budgetCycle.count({ where: { userId: owner } }),
            0,
          );
          assert.equal((await run(owner, [item])).added, 1);
          const restored = await prisma.budgetCycle.findFirstOrThrow({
            where: { userId: owner },
          });
          assert.equal(restored.month, "2026-08");
          assert.equal(Number(restored.income), 100.25);
          assert.equal(Number(restored.budget), 0);
          await prisma.budgetCycle.update({
            where: { id: restored.id },
            data: { budget: 20 },
          });
          assert.equal((await run(owner, [item])).added, 0);
          assert.deepEqual(
            await run(owner, [month("2026-08", 150)]),
            fault("conflict"),
          );
          assert.equal(
            Number(
              (
                await prisma.budgetCycle.findUnique({
                  where: { id: restored.id },
                })
              ).budget,
            ),
            20,
          );
          const matching = month("2026-09", 0, 10);
          const cycle = {
            row: {
              type: "cycle",
              data: { id: randomUUID(), mode: "monthly", ...matching.row.data },
            },
            ordinal: 0,
          };
          assert.equal((await run(owner, [cycle, matching])).ok, true);
          assert.equal(
            await prisma.budgetCycle.count({
              where: { userId: owner, month: "2026-09" },
            }),
            1,
          );
        },
      );
      await suite.test(
        "incompatible income and custom period overlaps roll the batch back at the problem row",
        async () => {
          const owner = await account();
          await prisma.budgetCycle.create({
            data: {
              userId: owner,
              mode: "custom",
              startDate: new Date("2026-10-21"),
              endDate: new Date("2026-11-19"),
              income: 900,
              budget: 100,
              sadqaGoal: 0,
            },
          });
          const first = purchase(randomUUID());
          assert.deepEqual(
            await run(owner, [first, month("2026-11", 750)]),
            fault("conflict", 1),
          );
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            0,
          );
          assert.equal(
            await prisma.ledgerOperation.count({ where: { userId: owner } }),
            0,
          );
          const overlap = {
            row: {
              type: "cycle",
              data: {
                id: randomUUID(),
                mode: "custom",
                startDate: "2026-11-19",
                endDate: "2026-12-01",
                income: 0,
                budget: 40,
              },
            },
            ordinal: 0,
          };
          assert.deepEqual(await run(owner, [overlap]), fault("conflict"));
          assert.equal(
            (await run(owner, [first, month("2026-11", 0, 30)])).ok,
            true,
          );
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            1,
          );
        },
      );
      await suite.test(
        "separate purchases stay distinct; pairing claims a target once and survives both server edits and network retries",
        async () => {
          const owner = await account();
          const template = purchase();
          const seedExpense = () =>
            prisma.transaction.create({
              data: {
                userId: owner,
                description: "Metro",
                category: "Transportation",
                amount: 3.49,
                date: new Date("2026-11-19T12:00:00Z"),
                postedOn: new Date("2026-11-19"),
              },
            });
          const a = await seedExpense(),
            b = await seedExpense();
          const first = { ...purchase(randomUUID()), priorImport: true };
          const second = { ...purchase(randomUUID()), priorImport: true };
          const review = await run(owner, [first]);
          assert.equal(review.reason, "priorImport");
          assert.deepEqual(
            new Set(review.candidates.map((c) => c.id)),
            new Set([a.id, b.id]),
          );
          assert.notEqual(
            review.candidates[0].label,
            review.candidates[1].label,
          );
          const pair = { ...first, resolution: { targetId: a.id } };
          const results = await Promise.all([
            run(owner, [pair]),
            run(owner, [pair]),
          ]);
          assert.ok(results.every((result) => result.ok && result.added === 0));
          assert.deepEqual(
            (await run(owner, [second])).candidates.map((c) => c.id),
            [b.id],
          );
          assert.deepEqual(
            await run(owner, [{ ...second, resolution: { targetId: a.id } }]),
            fault("conflict"),
          );
          assert.equal(
            (await run(owner, [{ ...second, resolution: "separate" }])).added,
            1,
          );
          await prisma.transaction.update({
            where: { id: a.id },
            data: { amount: 5, description: "Corrected" },
          });
          assert.equal((await run(owner, [first])).added, 0);
          assert.deepEqual(
            await run(owner, [
              {
                ...first,
                row: { ...first.row, data: { ...first.row.data, amount: 2 } },
              },
            ]),
            fault("conflict"),
          );
          assert.equal(
            Number(
              (await prisma.transaction.findUnique({ where: { id: a.id } }))
                .amount,
            ),
            5,
          );
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            3,
          );
          const anonymous = [template, { ...template, ordinal: 1 }];
          assert.equal((await run(owner, anonymous)).added, 2);
          assert.equal((await run(owner, anonymous)).added, 0);
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            5,
          );
        },
      );
      await suite.test(
        "anonymous sources have stable positions within a device and independent identities across devices",
        async () => {
          const owner = await account(),
            first = randomUUID(),
            second = randomUUID();
          const item = { ...purchase(), sourceIndex: 0 };
          const sameAmountElsewhere = { ...item, sourceIndex: 1, ordinal: 1 };
          assert.equal(
            (await run(owner, [item, sameAmountElsewhere], "EGP", first)).added,
            2,
          );
          assert.equal((await run(owner, [item], "EGP", second)).added, 1);
          assert.equal(
            (await run(owner, [item, sameAmountElsewhere], "EGP", first)).added,
            0,
          );
          assert.deepEqual(
            await run(owner, [purchase()], "EGP", first),
            fault("conflict"),
          );
          const changed = {
            ...item,
            row: { ...item.row, data: { ...item.row.data, amount: 10 } },
          };
          assert.deepEqual(
            await run(owner, [changed], "EGP", first),
            fault("conflict"),
          );
          const withId = purchase(randomUUID());
          assert.equal((await run(owner, [withId], "EGP", first)).added, 1);
          assert.equal((await run(owner, [withId], "EGP", second)).added, 0);
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            4,
          );
        },
      );
      await suite.test(
        "an interrupted old recovery can transfer its binding exactly once after a ledger edit",
        async () => {
          const owner = await account(),
            device = randomUUID(),
            other = randomUUID();
          const item = { ...purchase(), sourceIndex: 0 };
          assert.equal((await run(owner, [item])).added, 1);
          const target = await prisma.transaction.findFirstOrThrow({
            where: { userId: owner },
          });
          await prisma.transaction.update({
            where: { id: target.id },
            data: { amount: 8, description: "Revised" },
          });
          const adoption = await run(owner, [item], "EGP", device);
          assert.equal(adoption.reason, "priorImport");
          assert.deepEqual(
            adoption.candidates.map((c) => c.id),
            [target.id],
          );
          const bound = { ...item, resolution: { targetId: target.id } };
          assert.equal((await run(owner, [bound], "EGP", device)).added, 0);
          assert.equal((await run(owner, [item])).added, 0);
          assert.equal((await run(owner, [item], "EGP", device)).added, 0);
          assert.deepEqual(
            await run(owner, [bound], "EGP", other),
            fault("conflict"),
          );
          assert.equal(
            (
              await run(
                owner,
                [{ ...item, resolution: "separate" }],
                "EGP",
                other,
              )
            ).added,
            1,
          );
          assert.equal(
            Number(
              (
                await prisma.transaction.findUnique({
                  where: { id: target.id },
                })
              ).amount,
            ),
            8,
          );
        },
      );
      await suite.test(
        "an unmarked older purchase asks for confirmation and a matched payment plan resumes only once",
        async () => {
          const owner = await account(),
            device = randomUUID(),
            other = randomUUID();
          const item = { ...purchase(), sourceIndex: 0 };
          const plan = {
            row: {
              type: "installment",
              data: {
                name: "Notebook",
                totalAmount: 300,
                monthlyAmount: 100,
                totalMonths: 3,
                startDate: "2026-10-01",
              },
            },
            ordinal: 0,
            sourceIndex: 0,
          };
          assert.equal((await run(owner, [item, plan])).added, 2);
          await prisma.ledgerOperation.deleteMany({ where: { userId: owner } });
          const candidate = await run(owner, [item], "EGP", device);
          assert.equal(candidate.reason, "priorImport");
          assert.equal(candidate.candidates.length, 1);
          const bound = {
            ...item,
            resolution: { targetId: candidate.candidates[0].id },
          };
          assert.equal(
            (await run(owner, [bound, plan], "EGP", device)).added,
            0,
          );
          assert.equal((await run(owner, [item, plan])).added, 0);
          assert.equal((await run(owner, [plan], "EGP", other)).added, 1);
          assert.equal((await run(owner, [plan], "EGP", device)).added, 0);
          assert.equal(
            await prisma.installment.count({ where: { userId: owner } }),
            2,
          );
        },
      );
      await suite.test(
        "bills with missing anchors require an explicit first due date, with month-end and weekly schedules preserved",
        async () => {
          const owner = await account(),
            device = randomUUID();
          const item = {
            row: {
              type: "recurring",
              data: {
                name: "Internet",
                amount: 9,
                billingCycle: "monthly",
                dueDay: 31,
              },
            },
            ordinal: 0,
            sourceIndex: 0,
          };
          const first = purchase(randomUUID());
          assert.deepEqual(
            await run(owner, [first, item], "EGP", device),
            fault("firstDate", 1),
          );
          assert.equal(
            await prisma.transaction.count({ where: { userId: owner } }),
            0,
          );
          assert.deepEqual(
            await run(
              owner,
              [{ ...item, firstDate: "2027-02-20" }],
              "EGP",
              device,
            ),
            fault("firstDate"),
          );
          assert.equal(
            (
              await run(
                owner,
                [first, { ...item, firstDate: "2027-02-28" }],
                "EGP",
                device,
              )
            ).added,
            2,
          );
          assert.equal((await run(owner, [item], "EGP", device)).added, 0);
          assert.equal(
            (
              await run(
                owner,
                [{ ...item, firstDate: "2028-02-29" }],
                "EGP",
                device,
              )
            ).added,
            0,
          );
          const restored = await prisma.recurringExpense.findFirstOrThrow({
            where: { userId: owner },
          });
          assert.equal(
            restored.startDate.toISOString().slice(0, 10),
            "2027-02-28",
          );
          assert.equal(restored.dueDay, 31);
          const weekly = {
            row: {
              type: "recurring",
              data: {
                id: randomUUID(),
                name: "Bus pass",
                amount: 5,
                billingCycle: "weekly",
              },
            },
            ordinal: 0,
          };
          assert.equal(
            (await run(owner, [{ ...weekly, firstDate: "2027-01-16" }])).added,
            1,
          );
          assert.equal(
            (
              await prisma.recurringExpense.findUnique({
                where: { id: weekly.row.data.id },
              })
            ).startDate
              .toISOString()
              .slice(0, 10),
            "2027-01-16",
          );
        },
      );
      await suite.test(
        "matching older commitments checks the original schedule and known last payment dates",
        async () => {
          const owner = await account();
          const rows = [
            {
              row: {
                type: "installment",
                data: {
                  id: randomUUID(),
                  name: "Desk",
                  totalAmount: 60,
                  monthlyAmount: 20,
                  totalMonths: 3,
                  paidMonths: 1,
                  startDate: "2026-09-01",
                  lastPaidDate: "2026-09-02",
                },
              },
              ordinal: 0,
            },
            {
              row: {
                type: "recurring",
                data: {
                  id: randomUUID(),
                  name: "Phone",
                  amount: 20,
                  createdAt: "2026-08-01",
                  lastPaidDate: "2026-09-02",
                },
              },
              ordinal: 0,
            },
            {
              row: {
                type: "gameya",
                data: {
                  id: randomUUID(),
                  name: "Family",
                  monthlyShare: 10,
                  totalMonths: 6,
                  payoutMonth: 3,
                  payoutAmount: 60,
                  paidMonths: 1,
                  startDate: "2026-09-01",
                  lastPaidDate: "2026-09-02",
                },
              },
              ordinal: 0,
            },
          ];
          assert.equal((await run(owner, rows)).added, 3);
          await prisma.ledgerOperation.deleteMany({ where: { userId: owner } });
          for (const item of rows) {
            const anchorName =
              item.row.type === "recurring" ? "createdAt" : "startDate";
            for (const change of [
              { [anchorName]: "2026-08-20" },
              { lastPaidDate: "2026-08-20" },
            ]) {
              const changed = {
                ...item,
                row: { ...item.row, data: { ...item.row.data, ...change } },
              };
              assert.deepEqual(await run(owner, [changed]), fault("conflict"));
            }
          }
          assert.equal((await run(owner, rows)).added, 0);
        },
      );
      await suite.test(
        "a partial zero-balance goal is restored only by explicit pairing and only without transfer history",
        async () => {
          const owner = await account();
          const seedGoal = () =>
            prisma.goal.create({
              data: {
                userId: owner,
                title: "Books",
                targetAmount: 200,
                currentAmount: 0,
              },
            });
          const target = await seedGoal();
          const item = savings(randomUUID(), 42.75);
          assert.equal((await run(owner, [item])).reason, "priorImport");
          assert.equal(
            Number(
              (await prisma.goal.findUnique({ where: { id: target.id } }))
                .currentAmount,
            ),
            0,
          );
          assert.equal(
            (
              await run(owner, [
                { ...item, resolution: { targetId: target.id } },
              ])
            ).savedMinor,
            4275,
          );
          assert.equal(
            Number(
              (await prisma.goal.findUnique({ where: { id: target.id } }))
                .currentAmount,
            ),
            42.75,
          );
          await prisma.goal.update({
            where: { id: target.id },
            data: { title: "Renamed", currentAmount: 77 },
          });
          assert.equal((await run(owner, [item])).ok, true);
          const withHistory = await seedGoal();
          await prisma.ledgerOperation.create({
            data: {
              userId: owner,
              key: randomUUID(),
              fingerprint: "fixture",
              result: {
                transaction: {
                  sourceType: "goal",
                  sourceId: withHistory.id,
                  kind: "transfer",
                },
              },
            },
          });
          const later = savings(randomUUID(), 13);
          assert.deepEqual(
            await run(owner, [
              { ...later, resolution: { targetId: withHistory.id } },
            ]),
            fault("conflict"),
          );
          assert.equal(
            Number(
              (await prisma.goal.findUnique({ where: { id: withHistory.id } }))
                .currentAmount,
            ),
            0,
          );
          assert.equal(
            (await run(owner, [{ ...later, resolution: "separate" }])).added,
            1,
          );
          const another = await account();
          assert.deepEqual(
            await run(another, [
              {
                ...savings(randomUUID(), 10),
                resolution: { targetId: target.id },
              },
            ]),
            fault("conflict"),
          );
        },
      );
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.$disconnect();
    }
  },
);
