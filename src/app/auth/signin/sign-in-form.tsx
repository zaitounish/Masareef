"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Brand } from "@/components/ui/Daftar";
import { useTranslation } from "@/lib/i18n/context";

const PENDING_KEY = "masareef-signin-pending";
const PENDING_TTL_MS = 15 * 60 * 1000;
const PENDING_EVENT = "masareef-signin-pending";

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

function readPendingEmail(): string {
  if (typeof window === "undefined") return "";
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as { email?: string; sentAt?: number };
    if (
      typeof parsed.email === "string" &&
      parsed.email &&
      typeof parsed.sentAt === "number" &&
      Date.now() - parsed.sentAt < PENDING_TTL_MS
    ) {
      return parsed.email;
    }
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* Ignore malformed pending state. */
  }
  return "";
}

function subscribePending(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(PENDING_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(PENDING_EVENT, onChange);
  };
}

function serverPendingEmail() {
  return "";
}

function savePendingSignIn(email: string) {
  try {
    sessionStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ email, sentAt: Date.now() }),
    );
    window.dispatchEvent(new Event(PENDING_EVENT));
  } catch {
    /* Private browsing or full storage should not block sign-in. */
  }
}

function clearPendingSignIn() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
    window.dispatchEvent(new Event(PENDING_EVENT));
  } catch {
    /* Ignore storage errors. */
  }
}

export function SignInForm({
  dev,
  destination,
}: {
  dev: boolean;
  destination: string;
}) {
  const { isRTL, setLanguage } = useTranslation();
  const restoredEmail = useSyncExternalStore(
    subscribePending,
    readPendingEmail,
    serverPendingEmail,
  );
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [step, setStep] = useState<"auto" | "email" | "code">("auto");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState("");

  const address = typedEmail ?? restoredEmail;
  const sent =
    !dev && (step === "code" || (step === "auto" && Boolean(restoredEmail)));

  const words = isRTL
    ? {
        heading: "افتح دفترك",
        help: "اكتب بريدك الإلكتروني، وهنبعت لك رابط دخول وكود من ٦ أرقام.",
        email: "البريد الإلكتروني",
        send: "ابعت رابط وكود الدخول",
        wait: "لحظة واحدة",
        inbox: "راجع بريدك",
        sent: "بعتنا رابط الدخول وكود من ٦ أرقام إلى",
        appHint: "لو فاتح من تطبيق الموبايل، اكتب الكود هنا عشان تدخل على طول.",
        codeLabel: "كود الدخول (٦ أرقام)",
        verify: "ادخل بالكود",
        resend: "ابعت كود جديد",
        resent: "بعتنا كود جديد.",
        different: "استخدم بريد تاني",
        retry: "تعذّر تسجيل الدخول. جرّب تاني.",
        badCode: "الكود غير صحيح أو انتهت صلاحيته. راجع بريدك أو اطلب كود جديد.",
        limit: "طلبات كتير. جرّب بعد",
        local: "دخول للحساب التجريبي",
        localHelp: "اكتب بريد الحساب التجريبي على الجهاز ده.",
      }
    : {
        heading: "Open your ledger",
        help: "Enter your email address to receive a sign-in link and a 6-digit code.",
        email: "Email address",
        send: "Send sign-in link & code",
        wait: "Just a moment",
        inbox: "Check your email",
        sent: "We sent a sign-in link and a 6-digit code to",
        appHint:
          "Using Masareef as a phone app? Enter the 6-digit code right here without leaving the app.",
        codeLabel: "6-digit sign-in code",
        verify: "Sign in with code",
        resend: "Send a new code",
        resent: "New code sent.",
        different: "Use a different address",
        retry: "We could not sign you in. Please try again.",
        badCode:
          "Invalid or expired code. Check the email or request a new one.",
        limit: "Too many requests. Try again in",
        local: "Open local test account",
        localHelp: "Enter the email address of the local test account.",
      };

  function formatRateLimit(codeText: string) {
    const minutes = Math.max(
      1,
      Math.ceil(Number(codeText.split(".")[1] || 3600) / 60),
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
    return `${words.limit} ${count} ${unit}`;
  }

  async function requestEmailSignIn(isResend = false) {
    const cleanEmail = address.trim();
    if (!cleanEmail) return;
    setError("");
    setResent(false);
    if (isResend) setResending(true);
    else setPending(true);
    try {
      const callbackUrl = returnPath(destination);
      const result = await signIn(dev ? "dev-sign-in" : "email", {
        email: cleanEmail,
        redirect: false,
        callbackUrl,
      });
      if (result?.error?.startsWith("RateLimit.")) {
        setError(formatRateLimit(result.error));
      } else if (!result?.ok || result.error) {
        setError(words.retry);
      } else if (dev) {
        clearPendingSignIn();
        window.location.assign(returnPath(result.url || callbackUrl));
      } else {
        savePendingSignIn(cleanEmail);
        setStep("code");
        if (isResend) {
          setCode("");
          setResent(true);
        }
      }
    } catch {
      setError(words.retry);
    } finally {
      if (isResend) setResending(false);
      else setPending(false);
    }
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    await requestEmailSignIn(false);
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || resending) return;
    setError("");
    setResent(false);
    setPending(true);
    try {
      const callbackUrl = returnPath(destination);
      const result = await signIn("email-code", {
        email: address.trim(),
        code: code.trim(),
        redirect: false,
        callbackUrl,
      });
      if (result?.error?.startsWith("RateLimit.")) {
        setError(formatRateLimit(result.error));
      } else if (!result?.ok || result.error) {
        setError(words.badCode);
      } else {
        clearPendingSignIn();
        window.location.assign(returnPath(result.url || callbackUrl));
      }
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
          <form className="auth-form-inner" onSubmit={submitCode}>
            <p role="status">
              {words.sent} <bdi>{address}</bdi>.
            </p>
            <p className="muted">{words.appHint}</p>
            <label className="field">
              {words.codeLabel}
              <input
                className="otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={7}
                placeholder="000 000"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            {resent && (
              <p className="muted" role="status">
                {words.resent}
              </p>
            )}
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn btn-primary"
              type="submit"
              disabled={pending || resending}
            >
              {pending ? words.wait : words.verify}
            </button>
            <div className="auth-actions">
              <button
                className="btn btn-subtle"
                type="button"
                disabled={pending || resending}
                onClick={() => void requestEmailSignIn(true)}
              >
                {resending ? words.wait : words.resend}
              </button>
              <button
                className="btn btn-subtle"
                type="button"
                disabled={pending || resending}
                onClick={() => {
                  clearPendingSignIn();
                  setStep("email");
                  setCode("");
                  setResent(false);
                  setError("");
                }}
              >
                {words.different}
              </button>
            </div>
          </form>
        ) : (
          <form className="auth-form-inner" onSubmit={submitEmail}>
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
                onChange={(event) => setTypedEmail(event.target.value)}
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
