"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";
import { getFinanceOverview } from "./actions";
import { saveAccountSettings } from "./account-actions";
import { cairoDate } from "./finance";
import {
  listOfflineQueue,
  loadOverviewSnapshot,
  saveOverviewSnapshot,
  syncOfflineQueue,
} from "./offline-cache";
import type { LedgerContext } from "./types";
import { InstallObserver } from "@/components/InstallPrompt";

export type FinanceOverview = Awaited<ReturnType<typeof getFinanceOverview>>;

interface Store {
  overview: FinanceOverview | null;
  loading: boolean;
  error: string | null;
  userId: string | null;
  revision: number;
  isOfflineSnapshot: boolean;
  queuedCount: number;
  syncingQueue: boolean;
  syncNow: () => Promise<void>;
  discreetMode: boolean;
  discreetVersion: number;
  setDiscreetMode: (next: boolean) => Promise<void>;
  refresh: () => Promise<void>;
  mutate: <T>(operation: (ledger: LedgerContext) => Promise<T>) => Promise<T>;
}

const StoreContext = createContext<Store | null>(null);
const tabOwnerKey = "masareef:tab-owner";
const lastOwnerKey = "masareef:last-owner";
const QUEUE_UPDATED_EVENT = "masareef:queue-updated";

async function purgePageCache() {
  if (typeof window !== "undefined" && "caches" in window) {
    await caches.delete("masareef-pages-v1").catch(() => {});
  }
}

function AccountStore({
  children,
  userId,
  pending,
}: {
  children: ReactNode;
  userId: string | null;
  pending: boolean;
}) {
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [discreetOverride, setDiscreetOverride] = useState<boolean | null>(
    null,
  );
  const [discreetVersion, setDiscreetVersion] = useState(0);
  const generation = useRef(0);
  const active = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const overviewRef = useRef<FinanceOverview | null>(null);
  const discreetMode = discreetOverride ?? overview?.discreetMode ?? false;

  const refreshQueueCount = useCallback(async () => {
    if (!userId) {
      setQueuedCount(0);
      return;
    }
    try {
      const items = await listOfflineQueue(userId);
      if (active.current) setQueuedCount(items.length);
    } catch {
      /* Ignore IndexedDB errors in restricted contexts. */
    }
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!userId || !active.current) return;
    const request = ++generation.current;
    setLoading(true);
    try {
      const confirmed = await getFinanceOverview();
      if (!active.current || request !== generation.current) return;
      if (confirmed.ownerId !== userId) {
        void purgePageCache();
        throw new Error("Account changed");
      }
      overviewRef.current = confirmed;
      setOverview(confirmed);
      setIsOfflineSnapshot(false);
      setDiscreetOverride(null);
      setRevision((version) => version + 1);
      setError(null);
      void saveOverviewSnapshot(userId, confirmed).catch(() => {});
    } catch {
      if (!active.current || request !== generation.current) return;
      if (!overviewRef.current) {
        try {
          const snapshot = await loadOverviewSnapshot(userId);
          if (
            active.current &&
            request === generation.current &&
            snapshot &&
            snapshot.ownerId === userId
          ) {
            overviewRef.current = snapshot;
            setOverview(snapshot);
            setIsOfflineSnapshot(true);
            setError(null);
            return;
          }
        } catch {
          /* Ignore IndexedDB read failures. */
        }
      }
      setError("sync");
    } finally {
      if (active.current && request === generation.current) setLoading(false);
    }
  }, [userId]);

  const syncNow = useCallback(async () => {
    if (!userId || !active.current) return;
    const currency = overviewRef.current?.currency;
    await refreshQueueCount();
    if (
      !currency ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      return;
    }
    setSyncingQueue(true);
    try {
      const result = await syncOfflineQueue(userId, currency);
      if (!active.current) return;
      setQueuedCount(result.remainingCount);
      if (result.syncedCount > 0) {
        channel.current?.postMessage("changed");
        await refresh();
      }
    } catch {
      await refreshQueueCount();
    } finally {
      if (active.current) setSyncingQueue(false);
    }
  }, [userId, refresh, refreshQueueCount]);

  useEffect(() => {
    active.current = true;
    if (!pending) {
      try {
        if (userId) sessionStorage.setItem(tabOwnerKey, userId);
        else sessionStorage.removeItem(tabOwnerKey);
      } catch {
        /* Private browsing may disable session storage. */
      }
      try {
        if (userId) localStorage.setItem(lastOwnerKey, userId);
        else if (typeof navigator !== "undefined" && navigator.onLine)
          localStorage.removeItem(lastOwnerKey);
      } catch {
        /* Private browsing may disable local storage. */
      }
      if (!userId) {
        void purgePageCache();
      }
    }
    void Promise.resolve().then(async () => {
      await refreshQueueCount();
      await refresh();
      await syncNow();
    });
    const handleOnline = () => {
      void refresh().then(() => syncNow());
    };
    const handleQueueUpdated = () => {
      void refreshQueueCount();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener(QUEUE_UPDATED_EVENT, handleQueueUpdated);
    if (userId && typeof BroadcastChannel !== "undefined") {
      try {
        channel.current = new BroadcastChannel("masareef:sync:" + userId);
        channel.current.onmessage = () => {
          void refresh();
        };
      } catch {
        /* Some browsers restrict cross-tab storage. */
      }
    }
    let lastDay = cairoDate();
    function checkDate() {
      const day = cairoDate();
      if (userId && day !== lastDay && document.visibilityState === "visible") {
        lastDay = day;
        void refresh();
      }
    }
    const timer = userId ? window.setInterval(checkDate, 30_000) : undefined;
    document.addEventListener("visibilitychange", checkDate);
    return () => {
      active.current = false;
      channel.current?.close();
      channel.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkDate);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(QUEUE_UPDATED_EVENT, handleQueueUpdated);
    };
  }, [userId, pending, refresh, refreshQueueCount, syncNow]);

  const mutate = useCallback(
    async <T,>(
      operation: (ledger: LedgerContext) => Promise<T>,
    ): Promise<T> => {
      if (
        !active.current ||
        !userId ||
        !overview ||
        overview.ownerId !== userId
      )
        throw new Error("Load the signed-in ledger before saving");
      const result = await operation({
        ownerId: userId,
        currency: overview.currency,
      });
      channel.current?.postMessage("changed");
      await refresh();
      return result;
    },
    [refresh, userId, overview],
  );

  const setDiscreetMode = useCallback(
    async (next: boolean) => {
      setDiscreetOverride(next);
      setDiscreetVersion((v) => v + 1);
      if (!userId) return;
      try {
        await saveAccountSettings(
          { discreetMode: next },
          overview ? { ownerId: userId, currency: overview.currency } : undefined,
        );
        setOverview((prev) => {
          const updated = prev ? { ...prev, discreetMode: next } : prev;
          overviewRef.current = updated;
          return updated;
        });
        channel.current?.postMessage("changed");
      } catch (err) {
        setDiscreetOverride(null);
        throw err;
      }
    },
    [userId, overview],
  );

  const store = useMemo(
    () => ({
      overview,
      loading: pending || loading,
      error,
      userId,
      revision,
      isOfflineSnapshot,
      queuedCount,
      syncingQueue,
      syncNow,
      discreetMode,
      discreetVersion,
      setDiscreetMode,
      refresh,
      mutate,
    }),
    [
      overview,
      pending,
      loading,
      error,
      userId,
      revision,
      isOfflineSnapshot,
      queuedCount,
      syncingQueue,
      syncNow,
      discreetMode,
      discreetVersion,
      setDiscreetMode,
      refresh,
      mutate,
    ],
  );

  return (
    <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
  );
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const { data, status } = useSession();
  const owner = status === "authenticated" ? (data?.user?.id ?? null) : null;
  return (
    <AccountStore
      key={owner ?? status}
      userId={owner}
      pending={status === "loading"}
    >
      <InstallObserver />
      {children}
    </AccountStore>
  );
}

export function useStore() {
  const store = useContext(StoreContext);
  if (!store) throw new Error("StoreProvider is required");
  return store;
}

export function useOptionalStore() {
  return useContext(StoreContext);
}
