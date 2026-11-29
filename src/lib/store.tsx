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
import { cairoDate } from "./finance";
import type { LedgerContext } from "./types";
import { InstallObserver } from "@/components/InstallPrompt";

export type FinanceOverview = Awaited<ReturnType<typeof getFinanceOverview>>;

interface Store {
  overview: FinanceOverview | null;
  loading: boolean;
  error: string | null;
  userId: string | null;
  revision: number;
  refresh: () => Promise<void>;
  mutate: <T>(operation: (ledger: LedgerContext) => Promise<T>) => Promise<T>;
}

const StoreContext = createContext<Store | null>(null);
const tabOwnerKey = "masareef:tab-owner";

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
  const generation = useRef(0);
  const active = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const refresh = useCallback(async () => {
    if (!userId || !active.current) return;
    const request = ++generation.current;
    setLoading(true);
    try {
      const confirmed = await getFinanceOverview();
      if (!active.current || request !== generation.current) return;
      if (confirmed.ownerId !== userId) throw new Error("Account changed");
      setOverview(confirmed);
      setRevision((version) => version + 1);
      setError(null);
    } catch {
      if (active.current && request === generation.current) setError("sync");
    } finally {
      if (active.current && request === generation.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    active.current = true;
    if (!pending) {
      try {
        if (userId) sessionStorage.setItem(tabOwnerKey, userId);
        else sessionStorage.removeItem(tabOwnerKey);
      } catch {
        /* Private browsing may disable session storage. */
      }
    }
    void Promise.resolve().then(refresh);
    window.addEventListener("online", refresh);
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
      window.removeEventListener("online", refresh);
    };
  }, [userId, pending, refresh]);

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

  const store = useMemo(
    () => ({
      overview,
      loading: pending || loading,
      error,
      userId,
      revision,
      refresh,
      mutate,
    }),
    [overview, pending, loading, error, userId, revision, refresh, mutate],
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
