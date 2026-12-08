import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const jiti = require("jiti")(import.meta.url, {
  interopDefault: true,
  alias: {
    "@/": `${resolve(dirname(fileURLToPath(import.meta.url)), "..", "src")}/`,
  },
});

const {
  saveOverviewSnapshot,
  loadOverviewSnapshot,
  enqueueOfflineEntries,
  listOfflineQueue,
  removeOfflineQueueItem,
  updateOfflineQueueItem,
  clearUserOfflineCache,
  syncOfflineQueue,
} = jiti("../src/lib/offline-cache.ts");

function createMemoryIdbFactory() {
  const databases = new Map();

  function clone(value) {
    return value === undefined ? undefined : structuredClone(value);
  }

  function makeNamesList(map) {
    return {
      contains(name) {
        return map.has(name);
      },
    };
  }

  function makeRequest(exec, tx) {
    const req = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    if (tx) tx.pending += 1;
    queueMicrotask(() => {
      try {
        req.result = exec();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
        if (tx) {
          tx.error = err;
          tx.onerror?.({ target: tx });
        }
      } finally {
        if (tx) tx.doneOne();
      }
    });
    return req;
  }

  function wrapCursor(dbMeta, storeName, entries, tx) {
    let idx = 0;
    const req = {
      result: null,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    const meta = getStoreData(dbMeta, storeName);
    function step() {
      tx.pending += 1;
      queueMicrotask(() => {
        if (idx >= entries.length) {
          req.result = null;
          req.onsuccess?.({ target: req });
          tx.doneOne();
          return;
        }
        const [key, value] = entries[idx];
        req.result = {
          key,
          primaryKey: key,
          value: clone(value),
          delete() {
            meta.records.delete(key);
            return makeRequest(() => undefined, tx);
          },
          update(nextVal) {
            const copy = clone(nextVal);
            meta.records.set(key, copy);
            return makeRequest(() => key, tx);
          },
          continue() {
            idx += 1;
            step();
          },
        };
        req.onsuccess?.({ target: req });
        tx.doneOne();
      });
    }
    step();
    return req;
  }

  function matchesQuery(val, query) {
    if (query === undefined || query === null) return true;
    if (typeof query === "object" && ("lower" in query || "upper" in query)) {
      const loOk = !("lower" in query) || query.lower === undefined || (query.lowerOpen ? val > query.lower : val >= query.lower);
      const hiOk = !("upper" in query) || query.upper === undefined || (query.upperOpen ? val < query.upper : val <= query.upper);
      return loOk && hiOk;
    }
    return val === query;
  }

  function getStoreData(dbMeta, storeName) {
    const store = dbMeta.stores.get(storeName);
    if (!store) throw new Error(`Missing store ${storeName}`);
    return store;
  }

  function makeObjectStore(dbMeta, storeName, tx) {
    const meta = getStoreData(dbMeta, storeName);
    const resolveKey = (record, explicitKey) =>
      explicitKey !== undefined ? explicitKey : meta.keyPath ? record?.[meta.keyPath] : undefined;
    return {
      createIndex(indexName, keyPath) {
        meta.indexes.set(indexName, { keyPath });
        return { name: indexName, keyPath };
      },
      get(key) {
        return makeRequest(() => clone(meta.records.get(key)), tx);
      },
      put(value, explicitKey) {
        return makeRequest(() => {
          const copy = clone(value);
          const key = resolveKey(copy, explicitKey);
          meta.records.set(key, copy);
          return key;
        }, tx);
      },
      add(value, explicitKey) {
        return makeRequest(() => {
          const copy = clone(value);
          const key = resolveKey(copy, explicitKey);
          if (meta.records.has(key)) throw new Error(`Duplicate key ${key}`);
          meta.records.set(key, copy);
          return key;
        }, tx);
      },
      delete(key) {
        return makeRequest(() => {
          meta.records.delete(key);
          return undefined;
        }, tx);
      },
      clear() {
        return makeRequest(() => {
          meta.records.clear();
          return undefined;
        }, tx);
      },
      getAll(query) {
        return makeRequest(() => {
          const all = Array.from(meta.records.entries())
            .filter(([k]) => matchesQuery(k, query))
            .map(([, v]) => clone(v));
          return all;
        }, tx);
      },
      openCursor(query) {
        const entries = Array.from(meta.records.entries()).filter(([k]) =>
          matchesQuery(k, query)
        );
        return wrapCursor(dbMeta, storeName, entries, tx);
      },
      index(indexName) {
        const idx = meta.indexes.get(indexName);
        if (!idx) throw new Error(`Missing index ${indexName}`);
        return {
          getAll(query) {
            return makeRequest(() => {
              const all = Array.from(meta.records.values());
              return all
                .filter((r) => matchesQuery(r?.[idx.keyPath], query))
                .map(clone);
            }, tx);
          },
          getAllKeys(query) {
            return makeRequest(() => {
              return Array.from(meta.records.entries())
                .filter(([, r]) => matchesQuery(r?.[idx.keyPath], query))
                .map(([k]) => k);
            }, tx);
          },
          openCursor(query) {
            const entries = Array.from(meta.records.entries()).filter(([, r]) =>
              matchesQuery(r?.[idx.keyPath], query)
            );
            return wrapCursor(dbMeta, storeName, entries, tx);
          },
        };
      },
    };
  }

  return {
    open(name, version = 1) {
      const req = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        let dbMeta = databases.get(name);
        const isUpgrade = !dbMeta || dbMeta.version < version;
        if (!dbMeta) {
          dbMeta = { version, stores: new Map() };
          databases.set(name, dbMeta);
        } else {
          dbMeta.version = Math.max(dbMeta.version, version);
        }
        const db = {
          name,
          version: dbMeta.version,
          objectStoreNames: makeNamesList(dbMeta.stores),
          createObjectStore(storeName, opts = {}) {
            if (!dbMeta.stores.has(storeName)) {
              dbMeta.stores.set(storeName, {
                keyPath: opts.keyPath ?? null,
                records: new Map(),
                indexes: new Map(),
              });
            }
            const txDummy = { pending: 0, doneOne() {}, oncomplete: null, onerror: null };
            return makeObjectStore(dbMeta, storeName, txDummy);
          },
          transaction(storeNames) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              pending: 0,
              doneOne() {
                this.pending -= 1;
                if (this.pending <= 0) {
                  queueMicrotask(() => this.oncomplete?.({ target: this }));
                }
              },
              objectStore(storeName) {
                if (!names.includes(storeName)) {
                  throw new Error(`Store ${storeName} not in transaction`);
                }
                return makeObjectStore(dbMeta, storeName, tx);
              },
            };
            queueMicrotask(() => {
              if (tx.pending === 0) tx.oncomplete?.({ target: tx });
            });
            return tx;
          },
          close() {},
        };
        req.result = db;
        try {
          if (isUpgrade) {
            req.transaction = {
              objectStore(storeName) {
                return makeObjectStore(dbMeta, storeName, { pending: 0, doneOne() {}, oncomplete: null, onerror: null });
              },
            };
            req.onupgradeneeded?.({ target: req, oldVersion: 0, newVersion: version });
          }
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          req.onerror?.({ target: req });
        }
      });
      return req;
    },
  };
}

function sampleOverview(ownerId = "u1", label = "snapshot") {
  return {
    ownerId,
    currency: "EGP",
    balance: 1200,
    spent: 300,
    available: 900,
    todayLabel: label,
  };
}

test("offline-cache handles undefined indexedDB gracefully", async () => {
  const originalIdb = globalThis.indexedDB;
  try {
    Object.defineProperty(globalThis, "indexedDB", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await saveOverviewSnapshot("u1", sampleOverview());
    const loaded = await loadOverviewSnapshot("u1");
    assert.equal(loaded, null);

    const queued = await listOfflineQueue("u1");
    assert.deepEqual(queued, []);

    const syncRes = await syncOfflineQueue("u1", "EGP", async () => {
      throw new Error("should not be called");
    });
    assert.deepEqual(syncRes, {
      syncedCount: 0,
      failedCount: 0,
      remainingCount: 0,
      syncedIds: [],
    });

    await clearUserOfflineCache("u1");
  } finally {
    Object.defineProperty(globalThis, "indexedDB", {
      value: originalIdb,
      configurable: true,
      writable: true,
    });
  }
});

test("offline-cache saves/loads overview snapshots with owner isolation", async () => {
  const idb = createMemoryIdbFactory();
  await saveOverviewSnapshot("owner-a", sampleOverview("owner-a", "owner-a-day"), idb);
  await saveOverviewSnapshot("owner-b", sampleOverview("owner-b", "owner-b-day"), idb);

  const snapA = await loadOverviewSnapshot("owner-a", idb);
  const snapB = await loadOverviewSnapshot("owner-b", idb);
  const snapC = await loadOverviewSnapshot("owner-c", idb);

  assert.equal(snapA?.todayLabel, "owner-a-day");
  assert.equal(snapB?.todayLabel, "owner-b-day");
  assert.equal(snapC, null);
});

test("offline-cache enqueues, updates, removes, and syncs idempotently", async () => {
  const idb = createMemoryIdbFactory();
  await assert.rejects(
    () => enqueueOfflineEntries("", "EGP", [{ amount: 50 }], undefined, idb),
    /Invalid offline queue entry/
  );

  const item1 = await enqueueOfflineEntries(
    "owner-1",
    "EGP",
    [{ kind: "expense", amount: 120, category: "Food", description: "Lunch", date: "2026-12-08" }],
    "op-key-1",
    idb
  );
  const item2 = await enqueueOfflineEntries(
    "owner-1",
    "EGP",
    [{ kind: "expense", amount: 80, category: "Transport", description: "Metro", date: "2026-12-08" }],
    "op-key-2",
    idb
  );
  await enqueueOfflineEntries(
    "owner-other",
    "EGP",
    [{ kind: "expense", amount: 500, category: "Bills", description: "Other", date: "2026-12-08" }],
    "op-key-other",
    idb
  );

  const list1 = await listOfflineQueue("owner-1", idb);
  assert.equal(list1.length, 2);
  assert.equal(list1[0].operationKey, "op-key-1");

  const updated = await updateOfflineQueueItem(item2.id, { status: "pending", attempts: 1 }, "owner-1", idb);
  assert.equal(updated?.attempts, 1);

  const seenKeys = [];
  let failSecond = true;
  const firstSync = await syncOfflineQueue(
    "owner-1",
    "EGP",
    async (items, operationKey, expected) => {
      assert.equal(expected.currency, "EGP");
      assert.equal(expected.ownerId, "owner-1");
      seenKeys.push({ operationKey, count: items.length });
      if (operationKey === "op-key-2" && failSecond) {
        failSecond = false;
        throw new Error("Simulated offline failure");
      }
    },
    idb
  );
  assert.equal(firstSync.syncedCount, 1);
  assert.equal(firstSync.failedCount, 1);
  assert.equal(firstSync.remainingCount, 1);
  assert.deepEqual(firstSync.syncedIds, [item1.id]);

  // Second sync succeeds on remaining item using the exact same idempotent operationKey
  const secondSync = await syncOfflineQueue(
    "owner-1",
    "EGP",
    async (items, operationKey) => {
      seenKeys.push({ operationKey, count: items.length });
    },
    idb
  );
  assert.equal(secondSync.syncedCount, 1);
  assert.equal(secondSync.failedCount, 0);
  assert.equal(secondSync.remainingCount, 0);
  assert.deepEqual(secondSync.syncedIds, [item2.id]);
  assert.deepEqual(
    seenKeys.map((k) => k.operationKey),
    ["op-key-1", "op-key-2", "op-key-2"]
  );

  // Other owner's queue item was untouched
  const otherList = await listOfflineQueue("owner-other", idb);
  assert.equal(otherList.length, 1);
});

test("offline-cache flags currency mismatch and purges only target owner on logout", async () => {
  const idb = createMemoryIdbFactory();
  await saveOverviewSnapshot("owner-x", sampleOverview("owner-x", "x"), idb);
  await saveOverviewSnapshot("owner-y", sampleOverview("owner-y", "y"), idb);

  const queuedX = await enqueueOfflineEntries(
    "owner-x",
    "USD",
    [{ kind: "expense", amount: 15, category: "Food", description: "Coffee", date: "2026-12-08" }],
    "op-usd",
    idb
  );
  const queuedY = await enqueueOfflineEntries(
    "owner-y",
    "EGP",
    [{ kind: "expense", amount: 30, category: "Food", description: "Tea", date: "2026-12-08" }],
    "op-egp",
    idb
  );

  const syncMismatch = await syncOfflineQueue(
    "owner-x",
    "EGP",
    async () => {
      throw new Error("Should not submit mismatched currency");
    },
    idb
  );
  assert.equal(syncMismatch.syncedCount, 0);
  assert.equal(syncMismatch.failedCount, 1);
  assert.equal(syncMismatch.remainingCount, 1);

  const listAfterMismatch = await listOfflineQueue("owner-x", idb);
  assert.equal(listAfterMismatch[0].id, queuedX.id);
  assert.equal(listAfterMismatch[0].status, "failed");
  assert.match(listAfterMismatch[0].lastError ?? "", /Ledger currency changed/i);

  await clearUserOfflineCache("owner-x", idb);
  assert.equal(await loadOverviewSnapshot("owner-x", idb), null);
  assert.deepEqual(await listOfflineQueue("owner-x", idb), []);

  // owner-y remains intact
  assert.equal((await loadOverviewSnapshot("owner-y", idb))?.todayLabel, "y");
  const listY = await listOfflineQueue("owner-y", idb);
  assert.equal(listY.length, 1);
  assert.equal(listY[0].id, queuedY.id);

  await removeOfflineQueueItem(queuedY.id, "owner-y", idb);
  assert.deepEqual(await listOfflineQueue("owner-y", idb), []);
});

test("offline-cache syncOfflineQueue picks up an entry enqueued mid-flight", async () => {
  const idb = createMemoryIdbFactory();
  await enqueueOfflineEntries(
    "owner-mid",
    "EGP",
    [{ kind: "expense", amount: 60, category: "Food", description: "First", date: "2026-12-08" }],
    "op-mid-1",
    idb
  );

  let releaseFirst;
  let firstStartedResolve;
  const firstStarted = new Promise((resolve) => {
    firstStartedResolve = resolve;
  });
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });

  const seen = [];
  const syncPromise = syncOfflineQueue(
    "owner-mid",
    "EGP",
    async (_items, operationKey) => {
      seen.push(operationKey);
      if (operationKey === "op-mid-1") {
        firstStartedResolve();
        await firstGate;
      }
    },
    idb
  );

  await firstStarted;
  await enqueueOfflineEntries(
    "owner-mid",
    "EGP",
    [{ kind: "expense", amount: 40, category: "Food", description: "Mid-flight", date: "2026-12-08" }],
    "op-mid-2",
    idb
  );
  releaseFirst();

  const res = await syncPromise;
  assert.equal(res.syncedCount, 2);
  assert.equal(res.failedCount, 0);
  assert.equal(res.remainingCount, 0);
  assert.equal(res.syncedIds.length, 2);
  assert.deepEqual(seen, ["op-mid-1", "op-mid-2"]);
  assert.deepEqual(await listOfflineQueue("owner-mid", idb), []);
});

test("offline-cache falls back gracefully when indexedDB.open throws synchronously (SecurityError)", async () => {
  const throwingFactory = {
    open() {
      const err = new Error("Access to IndexedDB is denied");
      err.name = "SecurityError";
      throw err;
    },
  };

  await saveOverviewSnapshot("u-sec", sampleOverview("u-sec"), throwingFactory);
  assert.equal(await loadOverviewSnapshot("u-sec", throwingFactory), null);
  assert.deepEqual(await listOfflineQueue("u-sec", throwingFactory), []);

  const queued = await enqueueOfflineEntries(
    "u-sec",
    "EGP",
    [{ kind: "expense", amount: 25, category: "Food", description: "SecurityError fallback", date: "2026-12-08" }],
    "op-sec-1",
    throwingFactory
  );
  assert.equal(queued.ownerId, "u-sec");
  assert.equal(queued.operationKey, "op-sec-1");

  const syncRes = await syncOfflineQueue(
    "u-sec",
    "EGP",
    async () => {
      throw new Error("should not be called when openOfflineDb falls back to null");
    },
    throwingFactory
  );
  assert.deepEqual(syncRes, {
    syncedCount: 0,
    failedCount: 0,
    remainingCount: 0,
    syncedIds: [],
  });
});
