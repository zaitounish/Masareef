"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Brand } from "@/components/ui/Daftar";
import { useTranslation } from "@/lib/i18n/context";

function returnPath(candidate: string) {
  try {
    const target = new URL(candidate, window.location.origin);
    if (
      target.origin === window.location.origin &&
      !target.pathname.startsWith("//") &&
      !/^\/(auth|api)(\/|$)/.test(target.pathname)
    )
      return target.pathname + target.search + target.hash;
  } catch {
    /* Use the dashboard if an old link has an invalid destination. */
  }
  return "/";
}

export function SignInForm({
  dev,
  destination,
}: {
  dev: boolean;
  destination: string;
}) {
  const { isRTL, setLanguage } = useTranslation();
  const [address, setAddress] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const words = isRTL
    ? {
        heading: "افتح دفترك",
        help: "اكتب بريدك الإلكتروني، وهنبعت لك رابط دخول.",
        email: "البريد الإلكتروني",
        send: "ابعت رابط الدخول",
        wait: "لحظة واحدة",
        inbox: "راجع بريدك",
        sent: "بعتنا رابط الدخول إلى",
        different: "استخدم بريد تاني",
        retry: "تعذّر تسجيل الدخول. جرّب تاني.",
        limit: "طلبات كتير. جرّب بعد",
        minutes: "دقيقة.",
        local: "دخول للحساب التجريبي",
        localHelp: "اكتب بريد الحساب التجريبي على الجهاز ده.",
      }
    : {
        heading: "Open your ledger",
        help: "Enter your email address to receive a sign-in link.",
        email: "Email address",
        send: "Send sign-in link",
        wait: "Just a moment",
        inbox: "Check your email",
        sent: "We sent a sign-in link to",
        different: "Use a different address",
        retry: "We could not sign you in. Please try again.",
        limit: "Too many requests. Try again in",
        minutes: "minutes.",
        local: "Open local test account",
        localHelp: "Enter the email address of the local test account.",
      };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setPending(true);
    try {
      const callbackUrl = returnPath(destination);
      const result = await signIn(dev ? "dev-sign-in" : "email", {
        email: address.trim(),
        redirect: false,
        callbackUrl,
      });
      if (result?.error?.startsWith("RateLimit.")) {
        const minutes = Math.max(
          1,
          Math.ceil(Number(result.error.split(".")[1] || 3600) / 60),
        );
        const count = new Intl.NumberFormat(isRTL ? "ar-EG" : "en").format(
          minutes,
        );
        const unit = isRTL
          ? minutes === 1
            ? "دقيقة."
            : minutes <= 10
              ? "دقايق."
              : "دقيقة."
          : minutes === 1
            ? "minute."
            : "minutes.";
        setError(`${words.limit} ${count} ${unit}`);
      } else if (!result?.ok || result.error) setError(words.retry);
      else if (dev)
        window.location.assign(returnPath(result.url || callbackUrl));
      else setSent(true);
    } catch {
      setError(words.retry);
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="auth-page">
      <section className="ledger-sheet auth-form">
        <div className="auth-header">
          <Brand />
          <button
            type="button"
            className="auth-lang"
            lang={isRTL ? "en" : "ar-EG"}
            onClick={() => {
              setError("");
              void setLanguage(isRTL ? "en" : "ar-eg").catch(() =>
                setError(words.retry),
              );
            }}
          >
            {isRTL ? "English" : "العربية"}
          </button>
        </div>
        <h1>{sent ? words.inbox : words.heading}</h1>
        {sent ? (
          <>
            <p role="status">
              {words.sent} <bdi>{address}</bdi>.
            </p>
            <button
              className="btn btn-subtle"
              type="button"
              onClick={() => setSent(false)}
            >
              {words.different}
            </button>
          </>
        ) : (
          <form className="auth-form-inner" onSubmit={submit}>
            <p>{dev ? words.localHelp : words.help}</p>
            <label className="field">
              {words.email}
              <input
                type="email"
                dir="ltr"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </label>
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn btn-primary"
              type="submit"
              disabled={pending}
            >
              {pending ? words.wait : dev ? words.local : words.send}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
