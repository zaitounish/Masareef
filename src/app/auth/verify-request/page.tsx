import Link from "next/link";

export default function VerifyRequestPage() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center p-container-padding relative z-10">
      <div className="w-full max-w-[360px] glass-card rounded-xl p-lg flex flex-col items-center gap-6 text-center">
        <span className="material-symbols-outlined text-[48px] text-secondary">
          mark_email_read
        </span>
        <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface">
          Check your email
        </h1>
        <div className="flex flex-col gap-3">
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            A sign in link has been sent to your email address.
          </p>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Click the link in the email to complete sign in.
          </p>
        </div>
        <div className="flex flex-col items-center gap-4 mt-2">
          <p className="font-body-sm text-body-sm text-on-surface-variant/60">
            Didn&apos;t receive the email? Check your spam folder.
          </p>
          <Link
            href="/auth/signin"
            className="font-label-caps text-label-caps text-primary hover:text-primary/80 transition-colors"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
