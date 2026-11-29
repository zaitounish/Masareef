import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const testUrl = process.env.MASAREEF_TEST_DATABASE_URL;

test(
  "stored bank formats and stable alert delivery on disposable PostgreSQL",
  { skip: !testUrl },
  async (t) => {
    const target = new URL(testUrl);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(target.hostname));
    assert.match(
      target.pathname,
      /^\/masareef_(finance|test|qa)(_[a-z0-9]+)?$/,
    );
    process.env.DATABASE_URL = target.toString();
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const session = fileURLToPath(
      new URL("./support/finance-session.mjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: { "@/lib/session": session, "@": src },
      tryNative: false,
    });
    const { asOwner } = load(session);
    const { prisma } = load("../src/lib/prisma.ts");
    const formats = load("../src/lib/bank-formats.ts");
    const { findBankFormatsForSender } = load("../src/lib/bank-format-db.ts");
    const { findBankDelivery, intakeBankAlert } = load("../src/lib/bank-db.ts");
    const accounts = await Promise.all(
      [1, 2].map(() =>
        prisma.user.create({ data: { email: randomUUID() + "@qa.invalid" } }),
      ),
    );
    const [owner, other] = accounts.map((a) => a.id);
    const ctx = { ownerId: owner, currency: "EGP" };
    const otherCtx = { ownerId: other, currency: "EGP" };
    const rule = {
      name: "Card purchase",
      sender: "  test bank ",
      pattern: "Purchase amount {amount} EGP at {merchant}.",
      direction: "expense",
      currency: "egp",
      dateOrder: "auto",
    };
    const candidate = {
      direction: "expense",
      amount: 10.55,
      currency: "EGP",
      postedOn: "2026-11-19",
      description: "Retailer",
      reference: null,
    };
    const signed = (text) =>
      createHmac("sha256", "synthetic-test-key").update(text).digest("hex");
    try {
      await asOwner(owner, async () => {
        await t.test(
          "distinct sender rules, reusable names, duplicate create retries, validation and account isolation",
          async () => {
            const [a, b] = await Promise.all([
              formats.createBankFormat(rule, ctx),
              formats.createBankFormat(rule, ctx),
            ]);
            assert.equal(a.id, b.id);
            assert.equal(a.sender, "TEST BANK");
            assert.equal(a.currency, "EGP");
            await formats.createBankFormat(
              { ...rule, name: "Payroll", direction: "income" },
              ctx,
            );
            await formats.createBankFormat(
              { ...rule, sender: "Second Bank" },
              ctx,
            );
            assert.equal((await formats.listBankFormats(owner)).length, 3);
            assert.deepEqual(
              (await findBankFormatsForSender(owner, "Test BANK")).map(
                (row) => row.name,
              ),
              ["Card purchase", "Payroll"],
            );
            assert.deepEqual(await findBankFormatsForSender(owner, "BANK"), []);
            await assert.rejects(
              formats.createBankFormat(
                { ...rule, name: "CARD PURCHASE", direction: "income" },
                ctx,
              ),
              /already has a format/,
            );
            await assert.rejects(
              formats.createBankFormat({ ...rule, pattern: "{amount}" }, ctx),
              /Invalid bank message pattern/,
            );
            await assert.rejects(
              formats.createBankFormat({ ...rule, currency: "FAKE" }, ctx),
            );
            await assert.rejects(
              formats.createBankFormat({ ...rule, sender: ".*" }, ctx),
            );
            await assert.rejects(
              formats.createBankFormat(
                { ...rule, name: "Another" },
                { ...ctx, currency: "EUR" },
              ),
              /currency changed/,
            );
            await assert.rejects(formats.deleteBankFormat(undefined, ctx));
            await asOwner(other, async () => {
              assert.deepEqual(
                await findBankFormatsForSender(other, "TEST BANK"),
                [],
              );
              await assert.rejects(
                formats.listBankFormats(owner),
                /account changed/,
              );
              await assert.rejects(
                formats.updateBankFormat(a.id, rule, otherCtx),
                /not found/,
              );
              assert.deepEqual(await formats.deleteBankFormat(a.id, otherCtx), {
                deleted: false,
              });
              await assert.rejects(
                formats.createBankFormat(rule, ctx),
                /account changed/,
              );
              assert.notEqual(
                (await formats.createBankFormat(rule, otherCtx)).id,
                a.id,
              );
            });
            const unchanged = await prisma.user.findUniqueOrThrow({
              where: { id: owner },
              select: { currencyLockedAt: true },
            });
            assert.equal(unchanged.currencyLockedAt, null);
          },
        );
        await t.test(
          "rename and move preserve both formats on conflict and detect stale edits and deletes",
          async () => {
            const original = (
              await findBankFormatsForSender(owner, "TEST BANK")
            )[0];
            await assert.rejects(
              formats.updateBankFormat(
                original.id,
                { ...rule, sender: "Second Bank" },
                ctx,
                original.updatedAt,
              ),
              /already has a format/,
            );
            const changed = await formats.updateBankFormat(
              original.id,
              {
                ...rule,
                sender: "Second Bank",
                name: "New card",
                direction: "income",
                dateOrder: "dmy",
              },
              ctx,
              original.updatedAt,
            );
            assert.equal(changed.id, original.id);
            assert.notEqual(changed.updatedAt, original.updatedAt);
            assert.equal(
              (await findBankFormatsForSender(owner, "TEST BANK")).length,
              1,
            );
            await assert.rejects(
              formats.updateBankFormat(
                changed.id,
                rule,
                ctx,
                original.updatedAt,
              ),
              /changed/,
            );
            await assert.rejects(
              formats.deleteBankFormat(changed.id, ctx, original.updatedAt),
              /changed/,
            );
            assert.deepEqual(
              await formats.deleteBankFormat(
                changed.id,
                ctx,
                changed.updatedAt,
              ),
              { deleted: true },
            );
            assert.deepEqual(await formats.deleteBankFormat(changed.id, ctx), {
              deleted: false,
            });
          },
        );
        await t.test(
          "signed deliveries replay original fields through format edits and deletion, and reject altered content",
          async () => {
            const template = await formats.createBankFormat(
              { ...rule, name: "Delivery signing" },
              ctx,
            );
            const input = {
              source: "manual",
              eventKey: "stable-manual",
              sender: "TEST BANK",
              contentSignature: signed(
                "Purchase amount 10.55 EGP at Retailer.",
              ),
            };
            const recorded = await intakeBankAlert(
              owner,
              { ...input, candidate },
              undefined,
              ctx,
            );
            const changed = await formats.updateBankFormat(
              template.id,
              { ...rule, name: "Delivery signing", direction: "income" },
              ctx,
              template.updatedAt,
            );
            assert.equal(
              (await findBankDelivery(owner, input, undefined, ctx)).direction,
              "expense",
            );
            const replay = await intakeBankAlert(
              owner,
              {
                ...input,
                candidate: { ...candidate, direction: "income", amount: null },
              },
              undefined,
              ctx,
            );
            assert.equal(replay.id, recorded.id);
            await formats.deleteBankFormat(template.id, ctx, changed.updatedAt);
            assert.equal(
              (await findBankDelivery(owner, input, undefined, ctx)).id,
              recorded.id,
            );
            await assert.rejects(
              findBankDelivery(
                owner,
                {
                  ...input,
                  contentSignature: signed("Different original message"),
                },
                undefined,
                ctx,
              ),
              /different details/,
            );
            assert.equal(
              await prisma.bankAlert.count({ where: { id: recorded.id } }),
              1,
            );
          },
        );
        await t.test(
          "legacy parsed receipts adopt a signature after verification and replay still checks the device",
          async () => {
            const device = await prisma.bankDeviceToken.create({
              data: {
                userId: owner,
                name: "Fixture",
                tokenHash: randomUUID(),
                tokenHint: "test",
                allowedSenders: ["TEST BANK"],
                currency: "EGP",
              },
            });
            const old = {
              source: "device",
              sender: "TEST BANK",
              eventKey: "pre-format-event",
            };
            const received = await intakeBankAlert(
              owner,
              { ...old, candidate },
              device.id,
            );
            const delivery = {
              ...old,
              contentSignature: signed("legacy message"),
            };
            assert.equal(
              await findBankDelivery(owner, delivery, device.id),
              null,
            );
            await assert.rejects(
              findBankDelivery(owner, delivery, device.id, undefined, {
                ...candidate,
                amount: 30,
              }),
              /different details/,
            );
            assert.equal(
              (
                await findBankDelivery(
                  owner,
                  delivery,
                  device.id,
                  undefined,
                  candidate,
                )
              ).id,
              received.id,
            );
            assert.equal(
              (await findBankDelivery(owner, delivery, device.id)).id,
              received.id,
            );
            await assert.rejects(
              findBankDelivery(
                owner,
                { ...delivery, sender: "OTHER" },
                device.id,
              ),
              /Sender unavailable/,
            );
            await prisma.bankDeviceToken.update({
              where: { id: device.id },
              data: { revokedAt: new Date() },
            });
            await assert.rejects(
              findBankDelivery(owner, delivery, device.id),
              /Device unavailable/,
            );
          },
        );
      });
    } finally {
      await prisma.user.deleteMany({
        where: { id: { in: accounts.map((a) => a.id) } },
      });
      await prisma.$disconnect();
    }
  },
);
