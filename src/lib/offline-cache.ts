import type { ExpenseDraft, FinanceOverview, LedgerContext } from "./types";

const DB_NAME = "masareef-offline-v1";
const DB_VERSION = 1;
const SNAPSHOTS_STORE = "snapshots";
const QUEUE_STORE = "queue";

export interface OfflineSnapshotRecord {
  ownerId: string;
  overview: FinanceOverview;
  savedAt: string;
}

export type OfflineQueueStatus = "pending" | "syncing" | "failed";

export interface OfflineQueueItem {
  id: string;
  ownerId: string;
  currency: string;
  operationKey: string;
  items: ExpenseDraft[];
  status: OfflineQueueStatus;
  attempts: number;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncOfflineResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  syncedIds: string[];
}

export type OfflineSubmitFn = (
  items: ExpenseDraft[],
  operationKey: string,
  expected: LedgerContext,
) => Promise<unknown>;

const inFlightSync = new Map<string, Promise<SyncOfflineResult>>();

function getIDB(factory?: IDBFactory): IDBFactory | null {
  if (factory) return factory;
  if (typeof indexedDB !== "undefined") return indexedDB;
  return null;
}

function requestPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB error"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function openOfflineDb(factory?: IDBFactory): Promise<IDBDatabase | null> {
  const idb = getIDB(factory);
  if (!idb) return null;
  return new Promise((resolve, reject) => {
    try {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
          db.createObjectStore(SNAPSHOTS_STORE, { keyPath: "ownerId" });
        }
        if (!db.objectStoreNames.contains(QUEUE_STORE)) {
          const queue = db.createObjectStore(QUEUE_STORE, { keyPath: "id" });
          queue.createIndex("ownerId", "ownerId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
    } catch {
      resolve(null);
    }
  });
}

export async function saveOverviewSnapshot(
  ownerId: string,
  overview: FinanceOverview,
  factory?: IDBFactory,
): Promise<void> {
  if (!ownerId || overview.ownerId !== ownerId) return;
  const db = await openOfflineDb(factory);
  if (!db) return;
  try {
    const tx = db.transaction(SNAPSHOTS_STORE, "readwrite");
    const store = tx.objectStore(SNAPSHOTS_STORE);
    const record: OfflineSnapshotRecord = {
      ownerId,
      overview,
      savedAt: new Date().toISOString(),
    };
    store.put(record);
    await txDone(tx);
  } finally {
    db.close();
  }
}

export async function loadOverviewSnapshot(
  ownerId: string,
  factory?: IDBFactory,
): Promise<FinanceOverview | null> {
  if (!ownerId) return null;
  const db = await openOfflineDb(factory);
  if (!db) return null;
  try {
    const tx = db.transaction(SNAPSHOTS_STORE, "readonly");
    const store = tx.objectStore(SNAPSHOTS_STORE);
    const record = await requestPromise<OfflineSnapshotRecord | undefined>(
      store.get(ownerId),
    );
    await txDone(tx);
    if (!record || record.overview?.ownerId !== ownerId) return null;
    return record.overview;
  } finally {
    db.close();
  }
}

export async function enqueueOfflineEntries(
  ownerId: string,
  currency: string,
  items: ExpenseDraft[],
  operationKey?: string,
  factory?: IDBFactory,
): Promise<OfflineQueueItem> {
  if (!ownerId || !currency || !items.length) {
    throw new Error("Invalid offline queue entry");
  }
  const now = new Date().toISOString();
  const entry: OfflineQueueItem = {
    id: crypto.randomUUID(),
    ownerId,
    currency,
    operationKey: operationKey || crypto.randomUUID(),
    items,
    status: "pending",
    attempts: 0,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  const db = await openOfflineDb(factory);
  if (!db) return entry;
  try {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    store.put(entry);
    await txDone(tx);
    return entry;
  } finally {
    db.close();
  }
}

export async function listOfflineQueue(
  ownerId: string,
  factory?: IDBFactory,
): Promise<OfflineQueueItem[]> {
  if (!ownerId) return [];
  const db = await openOfflineDb(factory);
  if (!db) return [];
  try {
    const tx = db.transaction(QUEUE_STORE, "readonly");
    const store = tx.objectStore(QUEUE_STORE);
    const index = store.index("ownerId");
    const rows = await requestPromise<OfflineQueueItem[]>(index.getAll(ownerId));
    await txDone(tx);
    return rows
      .filter((row) => row.ownerId === ownerId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } finally {
    db.close();
  }
}

export async function removeOfflineQueueItem(
  id: string,
  ownerId?: string,
  factory?: IDBFactory,
): Promise<void> {
  if (!id) return;
  const db = await openOfflineDb(factory);
  if (!db) return;
  try {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    if (ownerId) {
      const existing = await requestPromise<OfflineQueueItem | undefined>(
        store.get(id),
      );
      if (!existing || existing.ownerId !== ownerId) {
        await txDone(tx);
        return;
      }
    }
    store.delete(id);
    await txDone(tx);
  } finally {
    db.close();
  }
}

export async function updateOfflineQueueItem(
  id: string,
  patch: Partial<
    Pick<OfflineQueueItem, "status" | "attempts" | "lastError" | "items">
  >,
  ownerId?: string,
  factory?: IDBFactory,
): Promise<OfflineQueueItem | null> {
  if (!id) return null;
  const db = await openOfflineDb(factory);
  if (!db) return null;
  try {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    const existing = await requestPromise<OfflineQueueItem | undefined>(
      store.get(id),
    );
    if (!existing || (ownerId && existing.ownerId !== ownerId)) {
      await txDone(tx);
      return null;
    }
    const updated: OfflineQueueItem = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  } finally {
    db.close();
  }
}

export async function clearUserOfflineCache(
  ownerId: string,
  factory?: IDBFactory,
): Promise<void> {
  if (!ownerId) return;
  const db = await openOfflineDb(factory);
  if (!db) return;
  try {
    const tx = db.transaction([SNAPSHOTS_STORE, QUEUE_STORE], "readwrite");
    tx.objectStore(SNAPSHOTS_STORE).delete(ownerId);
    const queue = tx.objectStore(QUEUE_STORE);
    const index = queue.index("ownerId");
    const rows = await requestPromise<OfflineQueueItem[]>(index.getAll(ownerId));
    for (const row of rows) {
      if (row.ownerId === ownerId) {
        queue.delete(row.id);
      }
    }
    await txDone(tx);
  } finally {
    db.close();
  }
}

export async function syncOfflineQueue(
  ownerId: string,
  currency: string,
  submit?: OfflineSubmitFn,
  factory?: IDBFactory,
): Promise<SyncOfflineResult> {
  if (!ownerId || !currency) {
    return { syncedCount: 0, failedCount: 0, remainingCount: 0, syncedIds: [] };
  }
  const active = inFlightSync.get(ownerId);
  if (active) {
    if (!submit && !factory) return active;
    await active.catch(() => undefined);
    return syncOfflineQueue(ownerId, currency, submit, factory);
  }

  const work = (async (): Promise<SyncOfflineResult> => {
    const runSubmit: OfflineSubmitFn =
      submit ??
      (async (items, operationKey, expected) => {
        const { bulkCreateTransactions } = await import("./actions");
        return bulkCreateTransactions(items, operationKey, expected);
      });

    let syncedCount = 0;
    let failedCount = 0;
    const syncedIds: string[] = [];
    const attemptedIds = new Set<string>();
    let firstPass = true;

    while (true) {
      const queue = await listOfflineQueue(ownerId, factory);
      const batch = queue.filter(
        (item) =>
          !attemptedIds.has(item.id) &&
          (firstPass || item.status === "pending"),
      );
      if (!batch.length) {
        if (firstPass) {
          return {
            syncedCount: 0,
            failedCount: 0,
            remainingCount: 0,
            syncedIds: [],
          };
        }
        break;
      }
      firstPass = false;

      for (const item of batch) {
        attemptedIds.add(item.id);
        if (item.currency !== currency) {
          failedCount += 1;
          await updateOfflineQueueItem(
            item.id,
            {
              status: "failed",
              lastError: "Ledger currency changed",
            },
            ownerId,
            factory,
          );
          continue;
        }

        await updateOfflineQueueItem(
          item.id,
          {
            status: "syncing",
            attempts: item.attempts + 1,
            lastError: null,
          },
          ownerId,
          factory,
        );

        try {
          await runSubmit(item.items, item.operationKey, {
            ownerId,
            currency,
          });
          await removeOfflineQueueItem(item.id, ownerId, factory);
          syncedCount += 1;
          syncedIds.push(item.id);
        } catch (err) {
          failedCount += 1;
          await updateOfflineQueueItem(
            item.id,
            {
              status: "failed",
              lastError: err instanceof Error ? err.message : "Sync failed",
            },
            ownerId,
            factory,
          );
        }
      }
    }

    const remaining = await listOfflineQueue(ownerId, factory);
    return {
      syncedCount,
      failedCount,
      remainingCount: remaining.length,
      syncedIds,
    };
  })();

  inFlightSync.set(ownerId, work);
  try {
    return await work;
  } finally {
    inFlightSync.delete(ownerId);
  }
}
