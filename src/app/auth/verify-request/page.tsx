"use client";

import Link from "next/link";
import { Brand } from "@/components/ui/Daftar";
import { useTranslation } from "@/lib/i18n/context";

export default function VerifyPage() {
  const { isRTL } = useTranslation();
  return (
    <main className="auth-page">
      <section className="ledger-sheet auth-form">
        <Brand />
        <h1>{isRTL ? "راجع بريدك" : "Check your email"}</h1>
        <p>
          {isRTL
            ? "افتح رابط الدخول اللي بعتناه لبريدك الإلكتروني."
            : "Open the sign-in link we sent to your email address."}
        </p>
        <Link className="btn btn-subtle" href="/auth/signin">
          {isRTL ? "ارجع لتسجيل الدخول" : "Back to sign-in"}
        </Link>
      </section>
    </main>
  );
}
