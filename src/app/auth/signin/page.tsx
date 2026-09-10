"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { getProviders } from "next-auth/react";

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_REQUESTS = 5;

function getRateLimitKey(): string {
  return "signin-ratelimit";
}

function checkRateLimit(): { allowed: boolean; remaining: number; resetAt: number } {
  try {
    const key = getRateLimitKey();
    const now = Date.now();
    const stored = localStorage.getItem(key);

    if (!stored) {
      const resetAt = now + RATE_LIMIT_WINDOW_MS;
      localStorage.setItem(key, JSON.stringify({ count: 1, resetAt }));
      return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - 1, resetAt };
    }

    const { count, resetAt } = JSON.parse(stored);
    if (now > resetAt) {
      localStorage.setItem(key, JSON.stringify({ count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS }));
      return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
    }

    if (count >= RATE_LIMIT_MAX_REQUESTS) {
      return { allowed: false, remaining: 0, resetAt };
    }

    localStorage.setItem(key, JSON.stringify({ count: count + 1, resetAt }));
    return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - count - 1, resetAt };
  } catch {
    return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS, resetAt: Date.now() + RATE_LIMIT_WINDOW_MS };
  }
}

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isDev, setIsDev] = useState(false);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    getProviders().then((providers) => {
      setIsDev(!!providers?.["dev-sign-in"]);
      setProvidersLoaded(true);
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const rateLimit = checkRateLimit();
    if (!rateLimit.allowed) {
      const waitMinutes = Math.ceil((rateLimit.resetAt - Date.now()) / 60000);
      setError(`Too many attempts. Please wait ${waitMinutes} minute(s) before trying again.`);
      return;
    }

    setLoading(true);
    setError("");

    const provider = isDev ? "dev-sign-in" : "email";

    try {
      const result = await signIn(provider, {
        email,
        redirect: false,
        callbackUrl: "/",
      });

      if (result?.error) {
        setError("Something went wrong. Please try again.");
      } else if (isDev) {
        window.location.href = "/";
      } else {
        // Magic link sent — show the confirmation screen
        setSuccess(true);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Don't flicker the wrong UI while providers are loading
  if (!providersLoaded) return null;

  if (!isDev) {
    // Production: magic link flow — show success screen if email was sent
    if (success) {
      return (
        <main className="flex-1 flex flex-col items-center justify-center p-container-padding relative z-10">
          <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col items-center gap-6 text-center">
            <span className="material-symbols-outlined text-[48px] text-secondary">
              mark_email_read
            </span>
            <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface">
              Check your email
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              We sent a magic link to <strong>{email}</strong>. Click the link to sign in.
            </p>
          </div>
        </main>
      );
    }

    return (
      <main className="flex-1 flex flex-col items-center justify-center p-container-padding relative z-10">
        <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col gap-6">
          <div className="text-center">
            <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface mb-2">
              Welcome to Masareef
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Sign in with your email to get started
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                EMAIL
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>

            {error && (
              <p className="font-body-sm text-body-sm text-error text-center">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps disabled:opacity-50 cursor-pointer"
            >
              {loading ? "Sending..." : "Send Magic Link"}
            </button>
          </form>
        </div>
      </main>
    );
  }

  // Dev mode: simple email sign-in
  return (
    <main className="flex-1 flex flex-col items-center justify-center p-container-padding relative z-10">
      <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col gap-6">
        <div className="text-center">
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface mb-2">
            Welcome to Masareef
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Dev mode: enter any email to sign in instantly
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
              EMAIL
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="dev@local"
              className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
          </div>

          {error && (
            <p className="font-body-sm text-body-sm text-error text-center">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    </main>
  );
}