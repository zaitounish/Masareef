import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import context from "./support/backend-context.cjs";

const fixture = process.env.MASAREEF_BACKEND_TEST_URL;
test(
  "accounts, shared quotas, write-only keys and their maintenance use isolated PostgreSQL",
  { skip: !fixture },
  async () => {
    const url = new URL(fixture);
    assert.ok(
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
        /\/masareef_backend(?:_test)?$/.test(url.pathname),
      "Use a disposable local backend test database.",
    );
    process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
    process.env.NEXTAUTH_SECRET = randomBytes(32).toString("hex");
    process.env.MASAREEF_KEYS_SECRET = randomBytes(32).toString("hex");
    const shim = fileURLToPath(
      new URL("support/backend-context.cjs", import.meta.url),
    );
    const load = createJiti(import.meta.url, {
      alias: {
        "@/lib/session": shim,
        "next/headers": shim,
        "@": fileURLToPath(new URL("../src", import.meta.url)),
      },
    });
    const { prisma } = load("../src/lib/prisma.ts");
    const { getAuthOptions } = load("../src/lib/auth.ts");
    const { rateLimit } = load("../src/lib/rate-limit.ts");
    const accounts = load("../src/lib/account-actions.ts");
    const { resolveUserKeys } = load("../src/lib/api-keys.ts");
    const { POST: transcribe } = load("../src/app/api/transcribe/route.ts");
    const { POST: extract } = load("../src/app/api/extract/route.ts");
    const { GET: avatar } = load("../src/app/api/account/avatar/route.ts");
    const runId = randomUUID();
    const ids = [];
    const states = [];
    const child = (...args) =>
      spawnSync(
        process.execPath,
        ["scripts/encrypt-provider-keys.mjs", ...args],
        { encoding: "utf8", env: process.env },
      );
    const originalFetch = globalThis.fetch;
    try {
      assert.equal(
        await prisma.user.count(),
        0,
        "Use an empty backend test database so a maintenance rehearsal cannot alter unrelated rows.",
      );
      for (const n of [1, 2]) {
        const user = await context.run(null, () =>
          getAuthOptions().adapter.createUser({
            email: `${runId}.${n}@example.invalid`,
            emailVerified: null,
          }),
        );
        ids.push(user.id);
      }
      const [a, b] = ids;
      assert.equal(
        await prisma.category.count({ where: { userId: a, isDefault: true } }),
        6,
      );
      await context.run(a, async () => {
        const current = { ownerId: a, currency: "EGP" };
        for (const stale of [
          { ownerId: b, currency: "EGP" },
          { ownerId: a, currency: "USD" },
        ]) {
          await assert.rejects(
            accounts.saveAccountSettings({ name: "Unexpected" }, stale),
          );
          await assert.rejects(
            accounts.setIntegrationKey("groq", "synthetic-unexpected", stale),
          );
          await assert.rejects(accounts.confirmLedgerCurrency("EGP", stale));
        }
        await assert.rejects(accounts.getAccountSettings(b));
        await assert.rejects(accounts.saveAppearance({ language: "en" }, b));
        assert.equal((await accounts.getAccountSettings(a)).name, null);
        assert.equal(
          (await accounts.getAccountSettings(a)).integrations.groq,
          false,
        );
        assert.equal((await accounts.getAccountSettings()).theme, "light");
        assert.deepEqual(
          await accounts.setIntegrationKey("groq", "synthetic-groq-value"),
          { groq: true, gemini: false },
        );
        assert.deepEqual((await accounts.getAccountSettings()).integrations, {
          groq: true,
          gemini: false,
        });
        assert.equal(
          JSON.stringify(await accounts.getAccountSettings()).includes(
            "synthetic-groq-value",
          ),
          false,
        );
        assert.equal(
          (await resolveUserKeys(a)).groqKey,
          "synthetic-groq-value",
        );
        const quota = await Promise.all(
          Array.from({ length: 8 }, () => rateLimit("test-limit", a)),
        );
        assert.equal(quota.filter((entry) => entry.allowed).length, 5);
        assert.equal((await rateLimit("test-limit", b)).allowed, true);
        await accounts.saveAccountSettings({ name: "Test", language: "en" });
        assert.equal(
          (await accounts.saveAccountSettings({ name: null })).name,
          null,
        );
        await prisma.user.update({
          where: { id: a },
          data: { currencyConfirmedAt: null },
        });
        assert.equal(
          (await accounts.getAccountSettings()).currencyNeedsReview,
          true,
        );
        await assert.rejects(accounts.confirmLedgerCurrency("EUR"));
        assert.equal(
          (await accounts.confirmLedgerCurrency("EGP")).currencyNeedsReview,
          false,
        );
        const bytes = await (
          await import("sharp")
        )
          .default({
            create: {
              width: 24,
              height: 24,
              channels: 3,
              background: "#254B8D",
            },
          })
          .png()
          .toBuffer();
        const data = new FormData();
        data.set(
          "avatar",
          new Blob([bytes], { type: "image/png" }),
          "fixture.png",
        );
        await assert.rejects(
          accounts.setAccountAvatar(data, { ownerId: b, currency: "EGP" }),
        );
        assert.equal((await accounts.getAccountSettings(a)).image, null);
        const shortUrl = await accounts.setAccountAvatar(data, current);
        assert.match(shortUrl, /^\/api\/account\/avatar\?v=/);
        const response = await avatar();
        assert.equal(response.headers.get("content-type"), "image/webp");
        assert.ok((await response.arrayBuffer()).byteLength < 2000);
        assert.equal((await context.run(b, avatar)).status, 404);
        globalThis.fetch = async (input) => {
          const path = new URL(input);
          if (path.hostname !== "api.groq.com")
            throw new Error("Only provider fixtures are allowed");
          return path.pathname.endsWith("transcriptions")
            ? Response.json({ text: "Bus yesterday" })
            : Response.json({
                choices: [
                  {
                    message: {
                      content:
                        '{"Items":[{"Amount":3.49,"Description":"Bus","Category":"Transportation","Date":"2026-11-18"}]}',
                    },
                  },
                ],
              });
        };
        const body = new FormData();
        body.set(
          "file",
          new Blob(["fixture"], { type: "audio/webm;codecs=opus" }),
          "voice.webm",
        );
        const transcript = await transcribe(
          new Request("http://localhost/api/transcribe", {
            method: "POST",
            body,
          }),
        );
        assert.equal((await transcript.json()).text, "Bus yesterday");
        const result = await extract(
          new Request("http://localhost/api/extract", {
            method: "POST",
            body: JSON.stringify({
              text: "Bus yesterday",
              language: "en",
              date: "2026-11-19",
            }),
          }),
        );
        assert.deepEqual((await result.json()).Items[0], {
          Amount: 3.49,
          Description: "Bus",
          Category: "Transportation",
          Date: "2026-11-18",
        });
        await accounts.setIntegrationKey("gemini", "synthetic-gemini-value");
        globalThis.fetch = async (input, init) => {
          const endpoint = new URL(input);
          if (endpoint.hostname === "api.groq.com")
            throw new Error("Synthetic outage");
          assert.equal(endpoint.hostname, "generativelanguage.googleapis.com");
          const request = JSON.parse(init.body);
          const content = request.systemInstruction
            ? '{"Items":[{"Amount":null,"Description":"مواصلات","Date":null}]}'
            : "مواصلات";
          return Response.json({
            candidates: [{ content: { parts: [{ text: content }] } }],
          });
        };
        const backup = await transcribe(
          new Request("http://localhost/api/transcribe", {
            method: "POST",
            body,
          }),
        );
        assert.equal((await backup.json()).text, "مواصلات");
        const corrected = await extract(
          new Request("http://localhost/api/extract", {
            method: "POST",
            body: JSON.stringify({
              text: "مواصلات",
              language: "ar",
              date: "2026-11-19",
            }),
          }),
        );
        const [unclear] = (await corrected.json()).Items;
        assert.equal(unclear.DateNeedsReview, true);
        assert.equal(unclear.Amount, null);
        assert.equal(
          (
            await transcribe(
              new Request("http://localhost/api/transcribe", {
                method: "POST",
                headers: { "Content-Length": "5000000" },
              }),
            )
          ).status,
          413,
        );
        await accounts.setIntegrationKey("gemini", null);
        assert.deepEqual(await accounts.setIntegrationKey("groq", null), {
          groq: false,
          gemini: false,
        });
      });
      // An inactive synthetic account exercises the same command an operator runs.
      await prisma.user.update({
        where: { id: b },
        data: { groqKey: "synthetic-legacy", geminiKey: "synthetic-second" },
      });
      const preview = child();
      assert.equal(preview.status, 0);
      assert.equal(preview.stdout.includes("synthetic-"), false);
      const identity = JSON.parse(preview.stdout.trim()).target;
      assert.equal(
        (await prisma.user.findUnique({ where: { id: b } })).groqKey,
        "synthetic-legacy",
      );
      assert.notEqual(child("--apply", "--target", "wrong").status, 0);
      for (let n = 0; n < 2; n++) {
        const result = child("--apply", "--target", identity);
        assert.equal(result.status, 0);
        states.push(
          JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)).converted,
        );
      }
      assert.deepEqual(states, [2, 0]);
      assert.deepEqual(await resolveUserKeys(b), {
        groqKey: "synthetic-legacy",
        geminiKey: "synthetic-second",
        usingSharedFallback: false,
        currency: "EGP",
      });
    } finally {
      globalThis.fetch = originalFetch;
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await prisma.$disconnect();
    }
  },
);
