import { parseArgs } from "node:util";
import pg from "pg";
import { postgresConnection } from "../src/lib/postgres-connection.mjs";
import {
  encryptProviderKey,
  providerCipherKey,
} from "../src/lib/provider-cipher.mjs";

// The default query returns counts only. Supply DIRECT_URL through the process environment.
const {
  values: { apply, target },
} = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    target: { type: "string" },
  },
});
let url;
try {
  url = new URL(process.env.DIRECT_URL || "file:///missing");
} catch {
  throw new Error("DIRECT_URL is invalid.");
}
if (!["postgres:", "postgresql:"].includes(url.protocol))
  throw new Error("Supply DIRECT_URL for the intended database.");
const identity = `${url.username}@${url.host}${url.pathname}`;
if (apply && target !== identity)
  throw new Error(
    "Run the preview first, then supply its exact database identity using --target.",
  );
if (apply) providerCipherKey();

const db = new pg.Client(postgresConnection(url.href));
const legacyGroq = `"groqKey" <> '' AND LEFT("groqKey",4) <> 'enc:'`;
const legacyGemini = `"geminiKey" <> '' AND LEFT("geminiKey",4) <> 'enc:'`;
let converted = 0;
let changedDuringRun = 0;
try {
  await db.connect();
  const count =
    await db.query(`SELECT count(*) FILTER (WHERE ${legacyGroq})::int AS groq,
    count(*) FILTER (WHERE ${legacyGemini})::int AS gemini FROM "User"`);
  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "preview",
      target: identity,
      legacyKeys: count.rows[0],
    }),
  );
  if (apply) {
    let cursor = "";
    for (;;) {
      const page = await db.query(
        `SELECT id,"groqKey","geminiKey" FROM "User"
        WHERE id > $1 AND ((${legacyGroq}) OR (${legacyGemini})) ORDER BY id LIMIT 100`,
        [cursor],
      );
      if (!page.rowCount) break;
      await db.query("BEGIN");
      for (const row of page.rows) {
        for (const [provider, column] of [
          ["groq", "groqKey"],
          ["gemini", "geminiKey"],
        ]) {
          const original = row[column];
          if (!original || original.startsWith("enc:")) continue;
          const encrypted = encryptProviderKey(row.id, provider, original);
          const update = await db.query(
            `UPDATE "User" SET "${column}"=$1 WHERE id=$2 AND "${column}"=$3`,
            [encrypted, row.id, original],
          );
          converted += update.rowCount;
          changedDuringRun += 1 - update.rowCount;
        }
        cursor = row.id;
      }
      await db.query("COMMIT");
    }
    console.log(JSON.stringify({ converted, changedDuringRun }));
  }
} catch {
  if (apply) await db.query("ROLLBACK").catch(() => {});
  console.error(
    "Provider key maintenance could not finish. Check the selected connection and encryption settings, then rerun.",
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
