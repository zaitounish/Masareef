import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../public/offline-draft.js", import.meta.url), "utf8");
const owner = "test-owner";
const primary = "masareef:draft:" + owner;
const manual = { mode: "manual", date: "2026-11-19", amount: "10.50", description: "Travel", category: "Transportation" };

function openDraft(records, pointer) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: id === "draft", value: "", textContent: "",
      addEventListener(name, fn) { this[name] = fn; },
    });
    return elements.get(id);
  }
  const session = new Map([["masareef:tab-owner", owner], ["masareef:tab-draft:" + owner, pointer]]);
  runInNewContext(script, {
    document: { documentElement: {}, cookie: "masareef-language=en", getElementById: element },
    sessionStorage: { getItem: key => session.get(key) ?? null },
    localStorage: { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) },
    crypto: { randomUUID },
  });
  return { element, submit: () => element("draft").submit({ preventDefault() {} }) };
}

test("offline protects an uncertain manual save at startup and after a second tab submits it", () => {
  const initial = JSON.stringify(manual);
  const uncertain = JSON.stringify({ ...manual, attempted: true, operationKey: randomUUID() });
  const records = new Map([[primary, uncertain]]);
  const locked = openDraft(records);
  assert.equal(locked.element("draft").hidden, true);
  assert.match(locked.element("status").textContent, /original entry/);
  locked.element("amount").value = "100";
  locked.submit();
  assert.equal(records.get(primary), uncertain);

  records.set(primary, initial);
  const started = openDraft(records);
  assert.equal(started.element("draft").hidden, false);
  started.element("amount").value = "100";
  records.set(primary, uncertain);
  started.submit();
  assert.equal(records.get(primary), uncertain);
  assert.equal(started.element("draft").hidden, true);
});

test("offline preserves other edits and writes only to the signed-in tab's selected draft", () => {
  const alternate = primary + ":" + randomUUID();
  const voice = JSON.stringify({ mode: "voice", items: [{ amount: "20" }] });
  const records = new Map([[primary, voice], [alternate, JSON.stringify(manual)]]);
  const editor = openDraft(records, alternate);
  assert.equal(editor.element("amount").value, "10.50");
  editor.element("amount").value = "12.75";
  editor.submit();
  assert.equal(JSON.parse(records.get(alternate)).amount, "12.75");
  assert.equal(records.get(primary), voice);
  const concurrent = JSON.stringify({ ...manual, amount: "15" });
  records.set(alternate, concurrent);
  editor.element("amount").value = "13";
  editor.submit();
  assert.equal(records.get(alternate), concurrent);
  assert.match(editor.element("status").textContent, /another tab/);

  const unrelated = "masareef:draft:another-owner:" + randomUUID();
  records.set(unrelated, JSON.stringify(manual));
  const outsider = openDraft(records, unrelated);
  assert.equal(outsider.element("draft").hidden, true);
  assert.match(outsider.element("status").textContent, /voice draft/);
});
