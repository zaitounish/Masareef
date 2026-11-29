import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { readLegacySnapshot } = load("../src/lib/legacy-records.ts");
test("an earlier client's empty settings shadow preserves its explicitly configured monthly cycle", () => {
  const zero = { income: 0, budget: 0, sadqaGoal: 0 };
  const snapshot = readLegacySnapshot(
    JSON.stringify({
      cycles: [
        {
          id: "nov",
          mode: "monthly",
          month: "2026-11",
          income: 300,
          budget: 180,
        },
      ],
      monthlySettings: { "2026-11": zero, "2026-12": zero },
    }),
  );
  assert.deepEqual(
    snapshot.items.map((i) => [
      i.row.type,
      i.row.data.month,
      i.row.data.budget,
    ]),
    [
      ["cycle", "2026-11", 180],
      ["month", "2026-12", 0],
    ],
  );
});
const fare = {
  date: "2024-02-29",
  amount: 3.15,
  description: "Metro",
  category: "Transportation",
};

test("device recovery keeps repeated fares and validates the actual calendar and money precision", () => {
  const read = (transactions) =>
    readLegacySnapshot(JSON.stringify({ transactions }));
  const snapshot = read([fare, fare]);
  assert.deepEqual(
    snapshot.items.map((i) => i.ordinal),
    [0, 1],
  );
  assert.equal(snapshot.expenseMinor, 630);
  for (const date of [
    "2024-02-30",
    "2024-02-30T10:00:00Z",
    "2023-02-29",
    "2024-01-01 junk",
  ])
    assert.throws(() => read([{ ...fare, date }]));
  for (const amount of [0.0001, 3.151, 3.1499])
    assert.throws(() => read([{ ...fare, amount }]));
  assert.throws(() =>
    read([
      { ...fare, id: "same" },
      { ...fare, id: "same" },
    ]),
  );
});

test("past recovery signatures flag potential matches without conflating their identities", () => {
  const raw = JSON.stringify({
    transactions: [
      { ...fare, id: "a" },
      { ...fare, id: "b" },
    ],
    goals: [{ title: "Trip", targetAmount: 100, currentAmount: 10 }],
    monthlySettings: { "2024-02": { income: 0, budget: 0 } },
  });
  const old = {
    complete: false,
    signatures: new Set(["2024-02-29|3.15|Metro|Transportation"]),
  };
  const snapshot = readLegacySnapshot(raw, old);
  assert.deepEqual(
    snapshot.items.map((i) => i.priorImport),
    [true, true, false, false],
  );
  assert.equal(snapshot.savedMinor, 1000);
  assert.deepEqual(
    readLegacySnapshot(raw, { ...old, complete: true }).items.map(
      (i) => i.priorImport,
    ),
    [true, true, true, false],
  );
  assert.ok(readLegacySnapshot(raw).items.every((i) => !i.priorImport));
});
