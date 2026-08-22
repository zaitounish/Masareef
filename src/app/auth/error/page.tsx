"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

const ERROR_MESSAGES: Record<string, string> = {
  Configuration: "There is a server configuration error. Please try again later.",
  AccessDenied: "Access denied. You may not have permission to access this resource.",
  Verification: "The verification link has expired or has already been used.",
  Default: "An error occurred during authentication. Please try again.",
};

function ErrorContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  const message = error ? ERROR_MESSAGES[error] || ERROR_MESSAGES.Default : ERROR_MESSAGES.Default;

  return (
    <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col items-center gap-6 text-center">
      <span className="material-symbols-outlined text-[48px] text-error">
        error
      </span>
      <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface">
        Authentication Error
      </h1>
      <p className="font-body-sm text-body-sm text-on-surface-variant">
        {message}
      </p>
      {error && error !== "Default" && (
        <p className="font-mono-data text-mono-data text-on-surface-variant/60 bg-surface-container rounded-lg px-3 py-2">
          Error: {error}
        </p>
      )}
      <div className="flex flex-col items-center gap-3 mt-2">
        <Link
          href="/auth/signin"
          className="px-6 py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps"
        >
          Back to Sign In
        </Link>
        <Link
          href="/"
          className="font-label-caps text-label-caps text-on-surface-variant hover:text-on-surface transition-colors"
        >
          Go to Dashboard
        </Link>
      </div>
    </div>
  );
}

export default function ErrorPage() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center p-container-padding relative z-10">
      <Suspense
        fallback={
          <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col items-center gap-6 text-center">
            <span className="material-symbols-outlined text-[48px] text-error animate-pulse">
              error
            </span>
            <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface">
              Loading...
            </h1>
          </div>
        }
      >
        <ErrorContent />
      </Suspense>
    </main>
  );
}
