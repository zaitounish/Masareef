import Link from "next/link";
import { Brand } from "@/components/ui/Daftar";
import { readAppearance } from "@/lib/appearance";

export default async function ErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const [query, prefs] = await Promise.all([searchParams, readAppearance()]);
  const error = typeof query.error === "string" ? query.error : undefined;
  const ar = prefs.language === "ar-eg";
  const message =
    error === "Verification"
      ? ar
        ? "الرابط انتهت صلاحيته أو اتستخدم قبل كده. اطلب رابط جديد."
        : "This link has expired or was already used. Request a new one."
      : error?.startsWith("RateLimit")
        ? ar
          ? "وصلت للحد المؤقت لطلبات الدخول. جرّب بعد شوية."
          : "You have reached the temporary sign-in limit. Please try again later."
        : ar
          ? "تعذّر فتح حسابك. جرّب تطلب رابط دخول جديد."
          : "We could not open your account. Try requesting another sign-in link.";
  return (
    <main className="auth-page">
      <section className="ledger-sheet auth-form">
        <Brand />
        <h1>{ar ? "تعذّر تسجيل الدخول" : "Sign-in failed"}</h1>
        <p role="alert">{message}</p>
        <Link className="btn btn-primary" href="/auth/signin">
          {ar ? "اطلب رابط جديد" : "Request another link"}
        </Link>
      </section>
    </main>
  );
}
