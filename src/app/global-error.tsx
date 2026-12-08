"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getArabicSnapshot = () =>
  !document.cookie.split("; ").includes("masareef-language=en");
const getServerArabicSnapshot = () => true;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const ar = useSyncExternalStore(
    subscribe,
    getArabicSnapshot,
    getServerArabicSnapshot,
  );

  useEffect(() => {
    console.error("[global-error]", error.digest || error.name);
  }, [error]);

  return (
    <html lang={ar ? "ar-EG" : "en"} dir={ar ? "rtl" : "ltr"}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          background: "#f7f4eb",
          color: "#202b36",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <main
          style={{
            maxWidth: "460px",
            width: "100%",
            background: "#fffcf4",
            border: "1px solid #dbd3bf",
            borderRadius: "14px",
            padding: "24px",
            boxShadow: "0 4px 18px rgba(32, 43, 54, 0.08)",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: "1.35rem" }}>
            {ar ? "تعذّر فتح مصاريف" : "Masareef could not open"}
          </h1>
          <p style={{ margin: "0 0 18px", color: "#58616a", lineHeight: 1.55 }}>
            {ar
              ? "حصل خطأ غير متوقع. حمّل الصفحة تاني أو ارجع لصفحة النهارده."
              : "Something unexpected happened. Reload the page or return to Today."}
          </p>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: "10px 16px",
                borderRadius: "8px",
                border: "none",
                background: "#254b8d",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {ar ? "جرّب تاني" : "Try again"}
            </button>
            <Link
              href="/"
              style={{
                padding: "10px 16px",
                borderRadius: "8px",
                border: "1px solid #d0c8b4",
                background: "transparent",
                color: "#202b36",
                textDecoration: "none",
                fontWeight: 600,
              }}
            >
              {ar ? "ارجع لليوم" : "Back to Today"}
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
