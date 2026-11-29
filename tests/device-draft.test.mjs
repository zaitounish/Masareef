import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { openDeviceDraft, writeDeviceDraft, listDeviceDrafts } = createJiti(
  import.meta.url,
)("../src/lib/device-draft.ts");

function storage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (i) => Array.from(values.keys())[i] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("concurrent windows retain their own draft and clearing a stale draft preserves newer edits", () => {
  const disk = storage();
  const firstTab = storage();
  const secondTab = storage();
  const owner = "sample-user";
  const primary = "masareef:draft:" + owner;
  const openTab = (session) =>
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: session,
    });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: disk,
  });
  openTab(firstTab);
  const a = openDeviceDraft(owner);
  openTab(secondTab);
  const b = openDeviceDraft(owner);
  const market = JSON.stringify({ mode: "manual", description: "Market" });
  const metro = JSON.stringify({ mode: "manual", description: "Metro" });
  openTab(firstTab);
  const savedA = writeDeviceDraft(owner, a, market);
  openTab(secondTab);
  const savedB = writeDeviceDraft(owner, b, metro);
  assert.equal(savedA.key, primary);
  assert.notEqual(savedB.key, primary);
  assert.equal(openDeviceDraft(owner).raw, metro);
  openTab(firstTab);
  assert.equal(openDeviceDraft(owner).raw, market);
  assert.deepEqual(
    listDeviceDrafts(owner, savedA.key).map((draft) => draft.description),
    ["Metro"],
  );
  writeDeviceDraft(owner, savedA, null);
  assert.equal(disk.getItem(savedB.key), metro);
  assert.equal(openDeviceDraft(owner).raw, metro);
  const newText = JSON.stringify({
    mode: "manual",
    description: "Updated Metro",
  });
  disk.setItem(savedB.key, newText);
  openTab(secondTab);
  writeDeviceDraft(owner, savedB, null);
  assert.equal(disk.getItem(savedB.key), newText);
  assert.equal(openDeviceDraft("another-user").raw, null);
});
