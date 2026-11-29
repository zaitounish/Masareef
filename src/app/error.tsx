"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useTranslation } from "@/lib/i18n/context";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { isRTL } = useTranslation();

  useEffect(() => {
    console.error("[app-error]", error.digest || error.name);
  }, [error]);

  return (
    <main className="page page-narrow">
      <div className="ledger-sheet stack">
        <h1>{isRTL ? "حصلت مشكلة غير متوقعة" : "Something went wrong"}</h1>
        <p className="quiet">
          {isRTL
            ? "مقدرناش نفتح الصفحة دي دلوقتي. جرّب تاني أو ارجع لليوم."
            : "This page could not be loaded right now. Try again or go back to Today."}
        </p>
        <div className="row-actions">
          <button className="btn btn-primary" type="button" onClick={reset}>
            {isRTL ? "جرّب تاني" : "Try again"}
          </button>
          <Link className="btn" href="/">
            {isRTL ? "ارجع لليوم" : "Back to Today"}
          </Link>
        </div>
      </div>
    </main>
  );
}
