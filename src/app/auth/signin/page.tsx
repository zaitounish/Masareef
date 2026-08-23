"use client";

import { useState, useEffect, useRef } from "react";
import { signIn } from "next-auth/react";
import { getProviders } from "next-auth/react";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isDev, setIsDev] = useState(false);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  // Hoisted to component scope so handleSubmit can call setSuccess
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    getProviders().then((providers) => {
      setIsDev(!!providers?.["dev-sign-in"]);
      setProvidersLoaded(true);
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    const link = "https://yourdomain.com/auth/signin";
    try {
      await navigator.clipboard.writeText(link);
      // Could show a transient success state here
    } catch {
      // Fallback for older iOS
      const textArea = document.createElement("textarea");
      textArea.value = link;
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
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

            {/* Fallback link for iOS users who can't tap the button */}
            <div className="mt-4 text-center text-body-sm text-on-surface-variant">
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                <span className="material-symbols-outlined text-[20px] text-secondary mr-2">
                  link
                </span>
                <a
                  href="https://yourdomain.com/auth/signin"
                  id="magic-link-copy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-primary hover:text-primary/90 focus:outline-none focus:text-primary/90"
                  onClick={handleCopyLink}
                >
                  Copy magic link
                </a>
              </p>
              <p className="font-xs text-xs text-on-surface-variant/60 mt-1">
                If button doesn't work, open link in Safari
              </p>
            </div>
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