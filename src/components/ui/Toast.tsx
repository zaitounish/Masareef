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
import { useTranslation } from "@/lib/i18n/context";

export interface ToastOptions {
  message: string;
  actionLabel?: string;
  onUndo?: () => Promise<void> | void;
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
  durationMs: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastCard({
  toast,
  onDismiss,
  ar,
}: {
  toast: ToastItem;
  onDismiss: (id: string) => void;
  ar: boolean;
}) {
  const [undoBusy, setUndoBusy] = useState(false);
  const remainingRef = useRef(toast.durationMs);
  const startedAtRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const pausedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    clearTimer();
    if (pausedRef.current || remainingRef.current <= 0) return;
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(toast.id);
    }, remainingRef.current);
  }, [clearTimer, onDismiss, toast.id]);

  useEffect(() => {
    startTimer();
    return clearTimer;
  }, [startTimer, clearTimer]);

  const pause = () => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    if (startedAtRef.current !== null) {
      remainingRef.current = Math.max(
        0,
        remainingRef.current - (Date.now() - startedAtRef.current),
      );
      startedAtRef.current = null;
    }
    clearTimer();
  };

  const resume = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    startTimer();
  };

  const handleUndo = async () => {
    if (!toast.onUndo || undoBusy) return;
    pause();
    setUndoBusy(true);
    try {
      await toast.onUndo();
      onDismiss(toast.id);
    } catch {
      setUndoBusy(false);
      resume();
    }
  };

  return (
    <div
      className="toast"
      role="status"
      aria-live="polite"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
    >
      <span className="toast-message">{toast.message}</span>
      <div className="toast-actions">
        {toast.onUndo && (
          <button
            type="button"
            className="btn btn-subtle toast-undo"
            disabled={undoBusy}
            onClick={() => void handleUndo()}
          >
            {undoBusy
              ? ar
                ? "جارٍ…"
                : "Undoing…"
              : (toast.actionLabel ?? (ar ? "تراجع" : "Undo"))}
          </button>
        )}
        <button
          type="button"
          className="icon-btn toast-close"
          aria-label={ar ? "إغلاق" : "Dismiss"}
          onClick={() => onDismiss(toast.id)}
        >
          ×
        </button>
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { isRTL: ar } = useTranslation();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback((options: ToastOptions) => {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : String(Date.now() + Math.random());
    const durationMs =
      typeof options.durationMs === "number" && options.durationMs > 0
        ? options.durationMs
        : 5000;
    setToasts((prev) => [...prev.slice(-2), { ...options, id, durationMs }]);
  }, []);

  const value = useMemo(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div className="toast-stack">
          {toasts.map((toast) => (
            <ToastCard
              key={toast.id}
              toast={toast}
              onDismiss={dismissToast}
              ar={ar}
            />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

const noopToast: ToastContextValue = {
  showToast: () => {},
  dismissToast: () => {},
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? noopToast;
}
