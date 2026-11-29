import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const fixture =
  process.env.MASAREEF_BANK_DEVICE_TEST_URL ||
  process.env.MASAREEF_TEST_DATABASE_URL;

test(
  "custom-only device deliveries survive format edits and deletion while ambiguous unreferenced messages stay separate",
  { skip: !fixture },
  async () => {
    const url = new URL(fixture);
    assert.ok(
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        /^\/masareef_(bank_device|finance|test|qa)(_[a-z0-9]+)?$/.test(
          url.pathname,
        ),
      "Use disposable loopback PostgreSQL.",
    );
    process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
    process.env.NEXTAUTH_SECRET = randomBytes(32).toString("hex");
    const session = fileURLToPath(
      new URL("./support/finance-session.mjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: {
        "@/lib/session": session,
        "@": fileURLToPath(new URL("../src", import.meta.url)),
      },
      tryNative: false,
    });
    const { asOwner } = load(session);
    const { prisma } = load("../src/lib/prisma.ts");
    const { newBankToken, bankTokenHash } = load(
      "../src/lib/bank-device-auth.ts",
    );
    const { POST } = load("../src/app/api/bank-alerts/route.ts");
    const { parseBankSms } = load("../src/lib/bank-parser.ts");
    const formats = load("../src/lib/bank-formats.ts");
    const { approveBankMessage, denyBankMessage } = load(
      "../src/lib/bank-pending.ts",
    );
    const { id: owner } = await prisma.user.create({
      data: { email: randomUUID() + "@example.invalid" },
      select: { id: true },
    });
    const context = { ownerId: owner, currency: "EGP" },
      sender = "EXAMPLE BANK";
    const token = newBankToken();
    const receivedAt = "2026-11-19T12:00:00Z";
    async function send(text, time = receivedAt) {
      const response = await POST(
        new Request("https://example.invalid/api/bank-alerts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          body: JSON.stringify({ sender, text, receivedAt: time }),
        }),
      );
      assert.equal(response.status, 202);
      assert.deepEqual(await response.json(), {
        accepted: true,
        code: "received",
      });
    }
    try {
      await prisma.bankDeviceToken.create({
        data: {
          userId: owner,
          name: "Synthetic phone",
          allowedSenders: [sender],
          currency: context.currency,
          tokenHash: bankTokenHash(token),
          tokenHint: token.slice(-6),
        },
      });
      await asOwner(owner, async () => {
        const definition = {
          name: "Counter slip",
          sender,
          direction: "income",
          currency: "EGP",
          dateOrder: "auto",
          pattern:
            "Branch envelope: {amount} EGP | kiosk {merchant} | slip {reference}.",
        };
        const format = await formats.createBankFormat(definition, context);
        const unreferenced = {
          ...definition,
          name: "Counter stub",
          pattern: "Branch stub: {amount} EGP | kiosk {merchant}.",
        };
        await formats.createBankFormat(unreferenced, context);
        const first = "Branch envelope: 38.50 EGP | kiosk Books | slip V50794.";
        const second =
          "Branch envelope: 62.10 EGP | kiosk Market | slip V61002.";
        const missing = "Branch stub: 15.25 EGP | kiosk Museum.";
        for (const text of [first, second, missing])
          assert.equal(parseBankSms(text, sender, receivedAt).ok, false);

        await Promise.all([send(first), send(second)]);
        const initial = await prisma.bankAlert.findMany({
          where: { userId: owner },
          orderBy: { reference: "asc" },
        });
        assert.deepEqual(
          initial.map((r) => r.reference),
          ["V50794", "V61002"],
        );
        const [deny, accept] = initial;
        await denyBankMessage(deny.id, randomUUID(), context);
        const decision = await approveBankMessage(
          accept.id,
          {
            direction: "income",
            amount: 62.1,
            currency: "EGP",
            postedOn: "2026-11-19",
            description: "Market",
          },
          randomUUID(),
          context,
        );
        assert.equal(decision.status, "approved");
        assert.ok(decision.transactionId);

        const edited = await formats.updateBankFormat(
          format.id,
          {
            ...definition,
            direction: "expense",
            pattern:
              "Replacement voucher {currency}{amount}; code {reference}.",
          },
          context,
          format.updatedAt,
        );
        const replay = () =>
          Promise.all([
            send(first),
            send(first),
            send(second, Date.parse(receivedAt) / 1000),
          ]);
        await replay();
        assert.equal(
          (await formats.deleteBankFormat(edited.id, context, edited.updatedAt))
            .deleted,
          true,
        );
        await replay();
        const decisions = await prisma.bankAlert.findMany({
          where: { userId: owner },
          orderBy: { reference: "asc" },
          select: { id: true, status: true, transactionId: true },
        });
        assert.deepEqual(decisions, [
          { id: deny.id, status: "denied", transactionId: null },
          {
            id: accept.id,
            status: "approved",
            transactionId: decision.transactionId,
          },
        ]);
        assert.equal(
          await prisma.transaction.count({ where: { userId: owner } }),
          1,
        );

        await Promise.all([send(missing), send(missing)]);
        const unresolved = await prisma.bankAlert.findMany({
          where: { userId: owner, status: "pending" },
        });
        assert.equal(unresolved.length, 2);
        assert.ok(
          unresolved.every((r) => r.possibleDuplicate && r.reference === null),
        );
        assert.equal(
          await prisma.transaction.count({ where: { userId: owner } }),
          1,
        );
      });
    } finally {
      await prisma.user.delete({ where: { id: owner } });
      await prisma.$disconnect();
    }
  },
);
