import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import context from "./support/backend-context.cjs";

const fixture =
  process.env.MASAREEF_BANK_DEVICE_TEST_URL ||
  process.env.MASAREEF_TEST_DATABASE_URL;
const endpoint = "https://masareef.example.invalid/api/bank-alerts";
const body = {
  sender: "Example Bank",
  text: "Your card was debited EGP 84.75 at Cedar Market on 2026-11-19. Available balance EGP 6000.",
};
test(
  "bank device registration and HTTP intake use isolated PostgreSQL",
  { skip: !fixture },
  async (suite) => {
    const url = new URL(fixture);
    assert.ok(
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
        /^\/masareef_(bank_device|finance|test|qa)(_[a-z0-9]+)?$/.test(
          url.pathname,
        ),
      "Use a disposable local bank device database.",
    );
    process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
    process.env.NEXTAUTH_SECRET = randomBytes(32).toString("hex");
    const load = createJiti(import.meta.url, {
      alias: {
        "@/lib/session": fileURLToPath(
          new URL("support/backend-context.cjs", import.meta.url),
        ),
        "@": fileURLToPath(new URL("../src", import.meta.url)),
      },
    });
    const { prisma } = load("../src/lib/prisma.ts");
    const {
      createBankDevice,
      listBankDevices,
      revokeBankDevice,
      updateBankDeviceSenders,
    } = load("../src/lib/bank-devices.ts");
    const { POST } = load("../src/app/api/bank-alerts/route.ts");
    const { proxy } = load("../src/proxy.ts");
    const { NextRequest } = load("next/server");
    const users = [];
    async function account() {
      const { id } = await prisma.user.create({
        data: { email: randomUUID() + "@example.invalid" },
        select: { id: true },
      });
      users.push(id);
      return { ownerId: id, currency: "EGP" };
    }
    const register = (
      ledger,
      input = { name: "Family phone", allowedSenders: ["Example Bank"] },
    ) => context.run(ledger.ownerId, () => createBankDevice(input, ledger));
    function send(token, payload, options = {}) {
      const headers = new Headers({
        "Content-Type": "application/json",
        ...options.headers,
      });
      if (token) headers.set("Authorization", "Bearer " + token);
      return POST(
        new Request(options.url ?? endpoint, {
          method: "POST",
          headers,
          body: options.raw ?? JSON.stringify(payload),
        }),
      );
    }
    try {
      await suite.test(
        "only the signed-in account can pair a named device; secrets appear once and exact sender names are normalized",
        async () => {
          const ledger = await account(),
            other = await account();
          const input = {
            name: "Work phone",
            allowedSenders: [
              " Example Bank ",
              "example bank",
              "+٢٠ ١٠٠-١٢٣٤٥٦٧",
              "مصرف النيل",
            ],
          };
          await assert.rejects(
            context.run(null, () => createBankDevice(input, ledger)),
          );
          await assert.rejects(
            context.run(other.ownerId, () => createBankDevice(input, ledger)),
          );
          await assert.rejects(
            context.run(ledger.ownerId, () =>
              createBankDevice(input, { ...ledger, currency: "USD" }),
            ),
          );
          await assert.rejects(
            register(ledger, { name: "Work", allowedSenders: ["*"] }),
          );
          const { token, device } = await register(ledger, input);
          assert.match(token, /^mbd_[A-Za-z0-9_-]{43}$/);
          assert.deepEqual(device.allowedSenders, [
            "EXAMPLE BANK",
            "+201001234567",
            "مصرف النيل",
          ]);
          const stored = await prisma.bankDeviceToken.findUniqueOrThrow({
            where: { id: device.id },
          });
          assert.equal(
            stored.tokenHash,
            createHash("sha256").update(token).digest("hex"),
          );
          assert.equal(stored.tokenHint, token.slice(-6));
          assert.ok(!JSON.stringify(stored).includes(token));
          assert.deepEqual(
            await context.run(ledger.ownerId, () => listBankDevices(ledger)),
            [device],
          );
          assert.deepEqual(
            await context.run(other.ownerId, () => listBankDevices(other)),
            [],
          );
          await assert.rejects(
            context.run(other.ownerId, () => listBankDevices(ledger)),
          );
          await context.run(other.ownerId, () =>
            revokeBankDevice(device.id, other),
          );
          assert.equal(
            (
              await prisma.bankDeviceToken.findUnique({
                where: { id: device.id },
              })
            ).revokedAt,
            null,
          );
        },
      );
      await suite.test(
        "editing exact senders lets one device token forward new banks and stops removed senders",
        async () => {
          const ledger = await account(),
            other = await account();
          const { token, device } = await register(ledger);
          const update = {
            id: device.id,
            previousSenders: device.allowedSenders,
            allowedSenders: [
              " Example Bank ",
              "Delta Bank",
              "DELTA BANK",
              "+٢٠ ١٠٠-١٢٣٤٥٦٧",
            ],
          };
          const edit = (input, expected = ledger) =>
            context.run(ledger.ownerId, () =>
              updateBankDeviceSenders(input, expected),
            );
          await assert.rejects(
            context.run(null, () => updateBankDeviceSenders(update, ledger)),
          );
          await assert.rejects(
            context.run(other.ownerId, () =>
              updateBankDeviceSenders(update, ledger),
            ),
          );
          assert.deepEqual(
            await context.run(other.ownerId, () =>
              updateBankDeviceSenders(update, other),
            ),
            { status: "unavailable" },
          );
          await assert.rejects(edit(update, { ...ledger, currency: "USD" }));
          for (const invalid of [
            [],
            ["*"],
            ["Delta?"],
            [""],
            ["X".repeat(65)],
            Array.from(
              { length: 260 },
              (_, n) => "B".repeat(61) + String(n).padStart(3, "0"),
            ),
            Array.from(
              { length: 265 },
              (_, n) => "ß".repeat(30) + String(n).padStart(3, "0"),
            ),
          ]) {
            await assert.rejects(edit({ ...update, allowedSenders: invalid }));
          }
          assert.equal(
            (await send(token, { ...body, sender: "Delta Bank" })).status,
            403,
          );

          const saved = await edit(update);
          assert.equal(saved.status, "updated");
          assert.equal(saved.device.id, device.id);
          assert.deepEqual(saved.device.allowedSenders, [
            "EXAMPLE BANK",
            "DELTA BANK",
            "+201001234567",
          ]);
          assert.equal(saved.device.tokenHint, device.tokenHint);
          assert.equal(saved.device.tokenHash, undefined);
          assert.ok(!JSON.stringify(saved).includes(token));
          assert.deepEqual(await edit(update), saved);
          const both = await Promise.all([
            send(token, body),
            send(token, { ...body, sender: "delta bank" }),
          ]);
          assert.ok(both.every((response) => response.status === 202));

          const removed = await edit({
            ...update,
            previousSenders: saved.device.allowedSenders,
            allowedSenders: ["Delta Bank"],
          });
          assert.equal(removed.status, "updated");
          assert.equal((await send(token, body)).status, 403);
          assert.equal(
            (await send(token, { ...body, sender: "Delta Bank Sales" })).status,
            403,
          );
          assert.equal(
            (await send(token, { ...body, sender: " DELTA BANK " })).status,
            202,
          );
          const alerts = await prisma.bankAlert.findMany({
            where: { userId: ledger.ownerId },
            select: { status: true, transactionId: true },
          });
          assert.equal(alerts.length, 3);
          assert.ok(
            alerts.every(
              (alert) =>
                alert.status === "pending" && alert.transactionId === null,
            ),
          );
        },
      );
      await suite.test(
        "a phone can pair with sixteen different bank senders and add more using its existing key",
        async () => {
          const ledger = await account();
          const banks = Array.from({ length: 16 }, (_, n) => "Bank " + (n + 1));
          const { token, device } = await register(ledger, {
            name: "Household phone",
            allowedSenders: banks,
          });
          assert.equal(device.allowedSenders.length, 16);
          assert.equal(
            (await send(token, { ...body, sender: "bank 16" })).status,
            202,
          );
          assert.equal(
            (await send(token, { ...body, sender: "Bank 17" })).status,
            403,
          );
          const updated = await context.run(ledger.ownerId, () =>
            updateBankDeviceSenders(
              {
                id: device.id,
                previousSenders: device.allowedSenders,
                allowedSenders: [...banks, "Bank 17", "Bank 18"],
              },
              ledger,
            ),
          );
          assert.equal(updated.status, "updated");
          assert.equal(updated.device.allowedSenders.length, 18);
          assert.equal(
            (await send(token, { ...body, sender: "bank 17" })).status,
            202,
          );
          assert.equal(
            (await send(token, { ...body, sender: "Bank 18 Rewards" })).status,
            403,
          );
        },
      );
      await suite.test(
        "concurrent phone edits keep the first saved list and return its senders for review",
        async () => {
          const ledger = await account();
          const { device } = await register(ledger);
          const edit = (bank) =>
            context.run(ledger.ownerId, () =>
              updateBankDeviceSenders(
                {
                  id: device.id,
                  previousSenders: device.allowedSenders,
                  allowedSenders: [...device.allowedSenders, bank],
                },
                ledger,
              ),
            );
          const results = await Promise.all([
            edit("North Bank"),
            edit("South Bank"),
          ]);
          assert.deepEqual(results.map((r) => r.status).sort(), [
            "conflict",
            "updated",
          ]);
          const [saved] = await context.run(ledger.ownerId, () =>
            listBankDevices(ledger),
          );
          assert.ok(
            results.every(
              (r) =>
                r.device.allowedSenders.join() === saved.allowedSenders.join(),
            ),
          );
          assert.equal(saved.allowedSenders.length, 2);
        },
      );
      await suite.test(
        "HTTPS, bearer, sender and bounded JSON are required before processing synthetic SMS",
        async () => {
          const ledger = await account(),
            { token } = await register(ledger);
          const passthrough = await proxy(
            new NextRequest(endpoint, { method: "POST" }),
          );
          assert.equal(passthrough.headers.get("x-middleware-next"), "1");
          assert.equal((await proxy(new NextRequest(endpoint))).status, 401);
          assert.equal(
            (
              await proxy(
                new NextRequest(endpoint + "/records", { method: "POST" }),
              )
            ).status,
            401,
          );
          assert.equal((await send(undefined, body)).status, 401);
          assert.equal((await send("mbd_" + "A".repeat(43), body)).status, 401);
          assert.equal(
            (
              await send(token, body, {
                url: "http://masareef.example.invalid/api/bank-alerts",
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await send(token, body, {
                url: "http://127.0.0.1/api/bank-alerts",
                headers: { Host: "api.example.invalid" },
              })
            ).status,
            400,
          );
          assert.equal(
            (await send(undefined, body, { url: endpoint + "?token=fixture" }))
              .status,
            400,
          );
          assert.equal(
            (await send(token, { ...body, sender: "Example Bank Sales" }))
              .status,
            403,
          );
          assert.equal(
            (
              await send(token, body, {
                headers: { "Content-Type": "text/plain" },
              })
            ).status,
            415,
          );
          assert.equal(
            (
              await send(token, body, {
                headers: { "Content-Encoding": "gzip" },
              })
            ).status,
            415,
          );
          assert.equal(
            (
              await send(token, body, {
                headers: { "Content-Length": "10000" },
              })
            ).status,
            413,
          );
          assert.equal(
            (await send(token, body, { raw: " ".repeat(8200) })).status,
            413,
          );
          assert.equal((await send(token, body, { raw: "{" })).status, 400);
          assert.equal(
            (await send(token, { ...body, userId: "another-account" })).status,
            400,
          );
          assert.equal(
            (
              await send(
                token,
                { ...body, eventId: "one" },
                { headers: { "Idempotency-Key": "two" } },
              )
            ).status,
            400,
          );
          const verification = await send(token, {
            ...body,
            text: "OTP 998877 to approve purchase of EGP 120 at Cedar Market.",
          });
          assert.equal(verification.status, 422);
          assert.ok(!(await verification.text()).includes("998877"));
          assert.equal(
            (
              await send(token, {
                ...body,
                text: "Your available balance is EGP 600.",
              })
            ).status,
            422,
          );
          assert.equal(
            await prisma.bankAlert.count({ where: { userId: ledger.ownerId } }),
            0,
          );
        },
      );
      await suite.test(
        "a stable delivery ID replays across simultaneous requests and cannot be reused with different details",
        async () => {
          const ledger = await account(),
            { token, device } = await register(ledger);
          const sms = { ...body, eventId: 42 };
          const answers = await Promise.all([
            send(token, sms),
            send(token, sms),
            send(token, body, { headers: { "idempotency-key": "42" } }),
          ]);
          for (const response of answers) {
            assert.equal(response.status, 202);
            assert.deepEqual(await response.json(), {
              accepted: true,
              code: "received",
            });
            assert.ok(
              response.headers.get("Cache-Control").includes("no-store"),
            );
          }
          assert.equal(
            (
              await send(token, {
                ...sms,
                text: body.text.replace("84.75", "19.99"),
              })
            ).status,
            409,
          );
          const [saved] = await prisma.bankAlert.findMany({
            where: { userId: ledger.ownerId },
          });
          assert.equal(saved.status, "pending");
          assert.equal(saved.transactionId, null);
          assert.equal(saved.description, "Cedar Market");
          assert.equal(Number(saved.amount), 84.75);
          assert.ok(!JSON.stringify(saved).includes("Available balance"));
          assert.ok(!JSON.stringify(saved).includes("EGP 6000"));
          assert.ok(!JSON.stringify(saved).includes(token));
          assert.equal(
            await prisma.bankAlert.count({ where: { userId: ledger.ownerId } }),
            1,
          );
          assert.equal(
            await prisma.transaction.count({
              where: { userId: ledger.ownerId },
            }),
            0,
          );
          assert.ok(
            (
              await prisma.bankDeviceToken.findUnique({
                where: { id: device.id },
              })
            ).lastUsedAt,
          );
          const other = await account(),
            paired = await register(other);
          assert.equal((await send(paired.token, sms)).status, 202);
          assert.equal(
            await prisma.bankAlert.count({ where: { userId: other.ownerId } }),
            1,
          );
        },
      );
      await suite.test(
        "an original receipt with a bank reference is repeatable; equal unreferenced purchases stay distinct",
        async () => {
          const ledger = await account(),
            { token } = await register(ledger);
          const receivedAt = "2026-11-19T12:00:00Z";
          const referenced = {
            ...body,
            text: body.text + " Ref: T290723.",
            receivedAt,
          };
          assert.equal((await send(token, referenced)).status, 202);
          assert.equal(
            (
              await send(token, {
                ...referenced,
                receivedAt: Date.parse(receivedAt) / 1000,
              })
            ).status,
            202,
          );
          assert.equal(
            await prisma.bankAlert.count({ where: { userId: ledger.ownerId } }),
            1,
          );
          const anonymous = { ...body, receivedAt };
          const repeated = await Promise.all([
            send(token, anonymous),
            send(token, anonymous),
          ]);
          assert.ok(repeated.every((r) => r.status === 202));
          const pending = await prisma.bankAlert.findMany({
            where: { userId: ledger.ownerId, reference: null },
          });
          assert.equal(pending.length, 2);
          assert.ok(pending.every((row) => row.possibleDuplicate));
          assert.equal(
            await prisma.transaction.count({
              where: { userId: ledger.ownerId },
            }),
            0,
          );
        },
      );
      for (const revoke of [true, false]) {
        await suite.test(
          revoke
            ? "a concurrent revocation stops a pending intake and sender edit"
            : "removing an allowed sender stops a concurrent intake and detects a stale sender edit",
          async () => {
            const ledger = await account(),
              { token, device } = await register(ledger);
            let announceLock, allowChange;
            const locked = new Promise((resolve) => {
              announceLock = resolve;
            });
            const canChange = new Promise((resolve) => {
              allowChange = resolve;
            });
            const change = prisma.$transaction(
              async (tx) => {
                await tx.user.update({
                  where: { id: ledger.ownerId },
                  data: { name: "Device race fixture" },
                });
                announceLock();
                await canChange;
                await tx.bankDeviceToken.update({
                  where: { id: device.id },
                  data: revoke
                    ? { revokedAt: new Date() }
                    : { allowedSenders: ["DELTA BANK"] },
                });
              },
              { timeout: 10000 },
            );
            await Promise.race([locked, change]);
            const sending = send(token, { ...body, eventId: "race" });
            let editing;
            const bucket = createHmac("sha256", process.env.NEXTAUTH_SECRET)
              .update("bank-intake-account")
              .update("\0")
              .update(ledger.ownerId)
              .digest("hex");
            try {
              let authenticated = false;
              for (let n = 0; n < 100 && !authenticated; n++) {
                authenticated = Boolean(
                  await prisma.rateLimitBucket.findUnique({
                    where: { id: bucket },
                  }),
                );
                if (!authenticated)
                  await new Promise((resolve) => setTimeout(resolve, 20));
              }
              assert.equal(authenticated, true);
              editing = context.run(ledger.ownerId, () =>
                updateBankDeviceSenders(
                  {
                    id: device.id,
                    previousSenders: device.allowedSenders,
                    allowedSenders: ["North Bank"],
                  },
                  ledger,
                ),
              );
            } finally {
              allowChange();
              await change;
            }
            assert.equal((await sending).status, revoke ? 401 : 403);
            const editResult = await editing;
            if (revoke) assert.deepEqual(editResult, { status: "unavailable" });
            else {
              assert.equal(editResult.status, "conflict");
              assert.deepEqual(editResult.device.allowedSenders, [
                "DELTA BANK",
              ]);
            }
            assert.equal(
              await prisma.bankAlert.count({
                where: { userId: ledger.ownerId },
              }),
              0,
            );
            assert.equal(
              (
                await prisma.bankDeviceToken.findUnique({
                  where: { id: device.id },
                })
              ).lastUsedAt,
              null,
            );
          },
        );
      }
      await suite.test(
        "revocation, currency changes and limits close intake, with no ledger entries or text retained",
        async () => {
          const ledger = await account(),
            { token, device } = await register(ledger);
          await prisma.user.update({
            where: { id: ledger.ownerId },
            data: { currency: "USD" },
          });
          assert.equal((await send(token, body)).status, 409);
          await prisma.user.update({
            where: { id: ledger.ownerId },
            data: { currency: "EGP" },
          });
          const bucket = createHmac("sha256", process.env.NEXTAUTH_SECRET)
            .update("bank-intake-device")
            .update("\0")
            .update(device.id)
            .digest("hex");
          await prisma.rateLimitBucket.upsert({
            where: { id: bucket },
            create: {
              id: bucket,
              count: 120,
              expiresAt: new Date(Date.now() + 3600000),
            },
            update: { count: 120, expiresAt: new Date(Date.now() + 3600000) },
          });
          const limited = await send(token, body);
          assert.equal(limited.status, 429);
          assert.ok(Number(limited.headers.get("retry-after")) > 0);
          await context.run(ledger.ownerId, () =>
            revokeBankDevice(device.id, ledger),
          );
          await context.run(ledger.ownerId, () =>
            revokeBankDevice(device.id, ledger),
          );
          assert.equal((await send(token, body)).status, 401);
          assert.equal(
            await prisma.bankAlert.count({ where: { userId: ledger.ownerId } }),
            0,
          );
          assert.equal(
            await prisma.transaction.count({
              where: { userId: ledger.ownerId },
            }),
            0,
          );
        },
      );
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await prisma.$disconnect();
    }
  },
);
