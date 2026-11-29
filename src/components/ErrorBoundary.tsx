"use client";

import Link from "next/link";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/context";

function RecoveryMessage() {
  const { isRTL } = useTranslation();
  return (
    <main className="page page-narrow">
      <div className="ledger-sheet stack">
        <h1>{isRTL ? "مقدرناش نفتح الصفحة" : "This page could not open"}</h1>
        <p className="quiet">
          {isRTL
            ? "حصل خطأ غير متوقع. حمّل الصفحة تاني أو ارجع للرئيسية."
            : "Something went wrong while loading this view. Reload or return to Today."}
        </p>
        <div className="row-actions">
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => window.location.reload()}
          >
            {isRTL ? "حمّل الصفحة تاني" : "Reload page"}
          </button>
          <Link className="btn" href="/">
            {isRTL ? "ارجع لليوم" : "Back to Today"}
          </Link>
        </div>
      </div>
    </main>
  );
}

export class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page rendering failed", error.name, info.componentStack);
  }
  render() {
    return this.state.failed
      ? (this.props.fallback ?? <RecoveryMessage />)
      : this.props.children;
  }
}
