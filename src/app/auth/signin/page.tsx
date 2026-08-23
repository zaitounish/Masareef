"use client";

import { useState, useEffect } from "react";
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
  const [signInUrl, setSignInUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getProviders().then((providers) => {
      setIsDev(!!providers?.["dev-sign-in"]);
      setProvidersLoaded(true);
    });
    setSignInUrl(`${window.location.origin}/auth/signin`);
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

  const handleCopyLink = async () => {
    const link = signInUrl || `${window.location.origin}/auth/signin`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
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
      setCopied(true);
    }
    setTimeout(() => setCopied(false), 2000);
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

            {/* Visible link + copy icon for users who can't tap the button */}
            <div className="mt-2 pt-4 border-t border-outline-variant/30">
              <p className="font-label-caps text-label-caps text-on-surface-variant mb-2">
                CAN'T TAP THE BUTTON? COPY THIS LINK
              </p>
              <div className="flex items-center gap-2 bg-surface-container-high border border-outline-variant rounded-lg pl-3 pr-1.5 py-1.5">
                <span className="flex-1 min-w-0 font-mono-data text-[11px] text-on-surface break-all select-all">
                  {signInUrl || "https://masareef-zaitounish.vercel.app/auth/signin"}
                </span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    copied
                      ? "bg-secondary/20 text-secondary"
                      : "bg-primary/10 text-primary active:bg-primary/25"
                  }`}
                  aria-label="Copy sign-in link to clipboard"
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {copied ? "check" : "content_copy"}
                  </span>
                </button>
              </div>
              {copied && (
                <p className="text-xs text-secondary mt-1.5">
                  Copied! Paste it into your browser's address bar.
                </p>
              )}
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