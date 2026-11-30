import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createJiti } from "jiti";
import {
  encryptProviderKey,
  decryptProviderKey,
} from "../src/lib/provider-cipher.mjs";
import { postgresConnection } from "../src/lib/postgres-connection.mjs";

const load = createJiti(import.meta.url);
const {
  normalizeVoiceDraft,
  geminiEndpoint,
  selectProviderKeys,
  extractGeminiText,
} = load("../src/lib/voice.ts");
const { avatarUrl } = load("../src/lib/account-profile.ts");
const { normalizeEmailCode, hashEmailCode } = load(
  "../src/lib/email-code-core.ts",
);

test("voice drafts preserve uncertain amounts, per-item dates and cent precision", () => {
  const draft = normalizeVoiceDraft(
    JSON.stringify({
      Amount: 99,
      Items: [
        {
          Amount: "0.49",
          Description: "مواصلات امبارح",
          Category: "Transportation",
          Date: "2026-11-18",
        },
        {
          Amount: 2.25,
          Description: "Tea",
          Category: "Unknown",
          Date: "2026-02-30",
        },
      ],
    }),
    "note",
    ["Transportation", "Not Settled"],
    "2026-11-19",
  );
  assert.equal(draft.Amount, 2.74);
  assert.equal(draft.Items[0].Date, "2026-11-18");
  assert.equal(draft.Items[1].Date, "2026-11-19");
  assert.equal(draft.Items[1].DateNeedsReview, true);
  assert.equal(draft.Items[1].Category, "Not Settled");
  const unclear = normalizeVoiceDraft(
    '{"Items":[{"Description":"bus fare"}]}',
    "bus fare",
    [],
    "2026-11-19",
  );
  assert.equal(unclear.Items[0].Amount, null);
  assert.equal(unclear.Amount, null);

  const empty = normalizeVoiceDraft(
    '{"Items":[]}',
    "hello there",
    ["Food", "Not Settled"],
    "2026-11-19",
  );
  assert.deepEqual(empty.Items, []);

  const resilient = normalizeVoiceDraft(
    JSON.stringify({
      Items: [
        {
          Amount: "١٬٢٠٠٫٥",
          Description: "غدا",
          Category: "أكل وشرب",
          Date: "2026-11-19",
        },
        { Amount: null, Description: "" },
      ],
    }),
    "note",
    ["Food", "Not Settled"],
    "2026-11-19",
  );
  assert.equal(resilient.Items.length, 1);
  assert.equal(resilient.Items[0].Amount, 1200.5);
  assert.equal(resilient.Items[0].Category, "Food");

  const withoutUnsettled = normalizeVoiceDraft(
    JSON.stringify({
      Items: [{ Amount: 50, Description: "Snack", Category: "Unknown" }],
    }),
    "snack",
    ["Food", "Pharmacy"],
    "2026-11-19",
  );
  assert.equal(withoutUnsettled.Items[0].Category, "Food");
});

test("provider encryption binds ciphertext to its owner and provider", () => {
  const previous = process.env.MASAREEF_KEYS_SECRET;
  process.env.MASAREEF_KEYS_SECRET = randomBytes(32).toString("hex");
  try {
    const token = encryptProviderKey("owner-1", "groq", "synthetic-fixture");
    assert.ok(!token.includes("synthetic-fixture"));
    assert.equal(
      decryptProviderKey("owner-1", "groq", token),
      "synthetic-fixture",
    );
    assert.throws(() => decryptProviderKey("owner-2", "groq", token));
    assert.throws(() => decryptProviderKey("owner-1", "gemini", token));
  } finally {
    if (previous === undefined) delete process.env.MASAREEF_KEYS_SECRET;
    else process.env.MASAREEF_KEYS_SECRET = previous;
  }
});

test("remote database TLS and legacy avatar URLs retain safe defaults", () => {
  const remote = postgresConnection(
    "postgresql://example.invalid/db?sslmode=disable",
  );
  assert.equal(remote.ssl.rejectUnauthorized, true);
  assert.equal(
    new URL(remote.connectionString).searchParams.has("sslmode"),
    false,
  );
  assert.equal(postgresConnection("postgresql://127.0.0.1/db").ssl, false);
  assert.match(
    avatarUrl("data:image/png;base64,AA=="),
    /^\/api\/account\/avatar\?v=/,
  );
  assert.equal(avatarUrl("https://example.invalid/remote"), null);
});

test("email sign-in codes normalize Arabic-Indic digits and bind HMAC hashes to recipient and code", () => {
  assert.equal(normalizeEmailCode("482 917"), "482917");
  assert.equal(normalizeEmailCode("482-917"), "482917");
  assert.equal(normalizeEmailCode("٤٨٢٩١٧"), "482917");
  assert.equal(normalizeEmailCode("12345"), "");
  assert.equal(normalizeEmailCode("1234567"), "");
  assert.equal(normalizeEmailCode("abcdef"), "");

  const previous = process.env.NEXTAUTH_SECRET;
  process.env.NEXTAUTH_SECRET = randomBytes(32).toString("hex");
  try {
    const first = hashEmailCode("User@Example.COM ", "482917");
    const same = hashEmailCode("user@example.com", "482917");
    const otherEmail = hashEmailCode("other@example.com", "482917");
    const otherCode = hashEmailCode("user@example.com", "482918");
    assert.equal(first, same);
    assert.notEqual(first, otherEmail);
    assert.notEqual(first, otherCode);
  } finally {
    if (previous === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = previous;
  }
});

test("shared Gemini fallback activates only when personal keys are absent and Gemini text skips thoughts", () => {
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  try {
    assert.match(geminiEndpoint(), /models\/gemini-3\.5-flash-lite:generateContent$/);
    process.env.GEMINI_MODEL = "gemini-custom";
    assert.match(geminiEndpoint(), /models\/gemini-custom:generateContent$/);
  } finally {
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }

  assert.deepEqual(
    selectProviderKeys({ groqKey: "", geminiKey: "" }, " server-fallback "),
    { groqKey: "", geminiKey: "server-fallback", usingSharedFallback: true },
  );
  assert.deepEqual(
    selectProviderKeys({ groqKey: "", geminiKey: "user-gemini" }, "server-fallback"),
    { groqKey: "", geminiKey: "user-gemini", usingSharedFallback: false },
  );
  assert.deepEqual(
    selectProviderKeys({ groqKey: "user-groq", geminiKey: "" }, "server-fallback"),
    { groqKey: "user-groq", geminiKey: "server-fallback", usingSharedFallback: false },
  );
  assert.deepEqual(
    selectProviderKeys({ groqKey: "", geminiKey: "" }, ""),
    { groqKey: "", geminiKey: "", usingSharedFallback: false },
  );

  const text = extractGeminiText({
    candidates: [
      {
        content: {
          parts: [
            { thought: true, text: "thinking..." },
            { text: '{"Items":[{"Amount":25,"Description":"Tea"}]}' },
          ],
        },
      },
    ],
  });
  assert.equal(text, '{"Items":[{"Amount":25,"Description":"Tea"}]}');
});
