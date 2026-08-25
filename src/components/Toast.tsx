"use client";

import React, { useEffect, useState } from "react";

export type ToastType = "success" | "error" | "info";

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastProps {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}

function Toast({ toast, onDismiss }: ToastProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setExiting(true), 2800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (exiting) {
      const t = setTimeout(() => onDismiss(toast.id), 200);
      return () => clearTimeout(t);
    }
  }, [exiting, toast.id, onDismiss]);

  const icons: Record<ToastType, string> = {
    success: "check_circle",
    error: "cancel",
    info: "info",
  };

  return (
    <div
      className={`toast toast-${toast.type} ${exiting ? "toast-exit" : ""}`}
      role="alert"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="material-symbols-outlined text-[16px]">{icons[toast.type]}</span>
      <span>{toast.message}</span>
    </div>
  );
}

export function ToastContainer({ toasts, onDismiss }: { toasts: ToastMessage[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

// ── Toast hook ────────────────────────────────────────────────────────────────
export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = (message: string, type: ToastType = "info") => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return { toasts, addToast, removeToast };
}

// ── ToastProvider ──────────────────────────────────────────────────────────────
// Listens for "toast" CustomEvents dispatched from outside the React tree
// (e.g., store error handlers) and renders them via ToastContainer.
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { toasts, addToast, removeToast } = useToast();

  useEffect(() => {
    const handler = (e: Event) => {
      const { message, type } = (e as CustomEvent<{ message: string; type: ToastType }>).detail;
      addToast(message, type ?? "error");
    };
    document.addEventListener("toast", handler);
    return () => document.removeEventListener("toast", handler);
  }, [addToast]);

  return (
    <>
      {children}
      <ToastContainer toasts={toasts} onDismiss={removeToast} />
    </>
  );
}