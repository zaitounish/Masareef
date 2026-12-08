"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { useTranslation } from "@/lib/i18n/context";
import { Brand, Icon, type IconName } from "@/components/ui/Daftar";
import { countPendingBankMessages } from "@/lib/bank-pending";
import { confirmLedgerCurrency } from "@/lib/account-actions";
import { useStore } from "@/lib/store";

const items: { href: string; icon: IconName; en: string; ar: string }[] = [
  { href: "/", icon: "today", en: "Today", ar: "النهارده" },
  { href: "/history", icon: "book", en: "Ledger", ar: "الدفتر" },
  { href: "/add", icon: "plus", en: "Add", ar: "تسجيل" },
  { href: "/commitments", icon: "plan", en: "Plan", ar: "الخطة" },
  { href: "/settings", icon: "user", en: "Account", ar: "حسابي" },
];
const report = {
  href: "/master-sheet",
  icon: "report" as const,
  en: "Reports",
  ar: "التقارير",
};
const pending = {
  href: "/pending",
  icon: "inbox" as const,
  en: "Pending",
  ar: "قيد المراجعة",
};
const bankPageNames: Record<string, { en: string; ar: string }> = {
  "/pending/formats": { en: "Bank formats", ar: "صيغ رسائل البنوك" },
  "/pending/setup": { en: "Connect bank SMS", ar: "ربط رسائل البنك" },
};

export function Navigation({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { isRTL: ar } = useTranslation();
  const { data: session } = useSession();
  const { overview, mutate, userId, revision, discreetMode, setDiscreetMode } =
    useStore();
  const toggleDiscreet = () => {
    void setDiscreetMode(!discreetMode).catch(() => {});
  };
  const [confirmingCurrency, setConfirmingCurrency] = useState(false);
  const [currencyError, setCurrencyError] = useState("");
  const isAuth = path?.startsWith("/auth") || path === "/offline";
  const isPending = path === "/pending" || path.startsWith("/pending/");
  const currentItem =
    bankPageNames[path] ??
    [...items, report, pending].find((item) => item.href === path);
  const [waiting, setWaiting] = useState<{
    owner: string;
    count: number;
  } | null>(null);
  useEffect(() => {
    if (isAuth || !userId) return;
    let live = true;
    let running = false;
    const read = async () => {
      if (
        running ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return;
      running = true;
      try {
        const count = await countPendingBankMessages(userId);
        if (live) setWaiting({ owner: userId, count });
      } catch {
        if (live) setWaiting(null);
      } finally {
        running = false;
      }
    };
    void read();
    const timer = window.setInterval(read, 60000);
    window.addEventListener("online", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("online", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [isAuth, userId, revision, path]);
  const count = waiting?.owner === userId ? waiting?.count || 0 : 0;
  const countLabel =
    count > 0 ? (
      <span className="pending-count">
        {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(count)}
      </span>
    ) : null;

  useEffect(() => {
    if (currentItem)
      document.title = ar
        ? currentItem.ar + " | مصاريف"
        : currentItem.en + " | Masareef";
  }, [currentItem, ar]);

  if (isAuth) return children;

  const navLink = (item: (typeof items)[number]) => {
    const active =
      item.href === path || (isPending && item.href === pending.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={[
          "nav-link",
          active ? "selected" : "",
          item.href === "/add" ? "nav-add" : "",
        ].join(" ")}
      >
        <span className="nav-icon">
          <Icon name={item.icon} />
        </span>
        <span>{ar ? item.ar : item.en}</span>
        {item.href === pending.href && countLabel}
      </Link>
    );
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {ar ? "انتقل للمحتوى" : "Skip to content"}
      </a>
      <aside className="side-rail">
        <Link href="/" className="rail-brand">
          <Brand />
        </Link>
        <nav
          className="rail-menu"
          aria-label={ar ? "التنقل الرئيسي" : "Main navigation"}
        >
          {navLink(items[2])}
          {navLink(items[0])}
          {navLink(items[1])}
          {navLink(pending)}
          {navLink(items[3])}
          {navLink(report)}
        </nav>
        {userId && (
          <button
            type="button"
            className={"nav-link rail-discreet" + (discreetMode ? " selected" : "")}
            aria-pressed={discreetMode}
            onClick={toggleDiscreet}
          >
            <span className="nav-icon">
              <Icon name={discreetMode ? "eyeOff" : "eye"} />
            </span>
            <span>
              {discreetMode
                ? ar
                  ? "إظهار المبالغ"
                  : "Show amounts"
                : ar
                  ? "إخفاء المبالغ"
                  : "Hide amounts"}
            </span>
          </button>
        )}
        <Link
          href="/settings"
          className={"rail-account" + (path === "/settings" ? " selected" : "")}
          aria-current={path === "/settings" ? "page" : undefined}
        >
          <span className="avatar">
            {session?.user?.image ? (
              <Image
                unoptimized
                alt=""
                width={36}
                height={36}
                src={session.user.image}
              />
            ) : (
              <Icon name="user" size={19} />
            )}
          </span>
          <span>
            <strong>{ar ? "حسابي" : "Account"}</strong>
            {session?.user?.name && (
              <small dir="auto">{session.user.name}</small>
            )}
          </span>
          <Icon name="chevron" size={15} className="directional" />
        </Link>
      </aside>
      <div className="work-area">
        <div className="mobile-mast">
          <Link href="/">
            <Brand small />
          </Link>
          <div className="row" style={{ gap: "0.25rem", flexWrap: "nowrap" }}>
            {userId && (
              <button
                type="button"
                className={
                  "mobile-pending mobile-discreet" +
                  (discreetMode ? " selected" : "")
                }
                aria-pressed={discreetMode}
                aria-label={
                  discreetMode
                    ? ar
                      ? "إظهار الأرصدة"
                      : "Show balances"
                    : ar
                      ? "إخفاء الأرصدة"
                      : "Hide balances"
                }
                onClick={toggleDiscreet}
              >
                <Icon name={discreetMode ? "eyeOff" : "eye"} size={18} />
              </button>
            )}
            <Link
              className="mobile-pending"
              href={report.href}
              aria-current={path === report.href ? "page" : undefined}
            >
              <Icon name={report.icon} size={18} />
              <span>{ar ? report.ar : report.en}</span>
            </Link>
            <Link
              className="mobile-pending"
              href="/pending"
              aria-current={isPending ? "page" : undefined}
            >
              <Icon name="inbox" size={18} />
              <span>{ar ? pending.ar : pending.en}</span>
              {countLabel}
            </Link>
          </div>
        </div>
        <div id="main-content" tabIndex={-1}>
          {overview &&
            !overview.currencyConfirmed &&
            path !== "/settings" && (
              <section className="notice currency-banner" role="status">
                <p>
                  {ar ? (
                    <>
                      أكّد إن عملة دفترك الحالية هي{" "}
                      <bdi>{overview.currency}</bdi> عشان تقدر تحفظ الميزانيات
                      والمعاملات.
                    </>
                  ) : (
                    <>
                      Confirm your ledger currency (
                      <bdi>{overview.currency}</bdi>) once to enable saving
                      budgets and entries.
                    </>
                  )}
                </p>
                {currencyError && (
                  <p className="error-message" role="alert">
                    {currencyError}
                  </p>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={confirmingCurrency}
                    onClick={async () => {
                      setConfirmingCurrency(true);
                      setCurrencyError("");
                      try {
                        await mutate((ledger) =>
                          confirmLedgerCurrency(overview.currency, ledger),
                        );
                      } catch {
                        setCurrencyError(
                          ar
                            ? "مقدرناش نأكد العملة. جرّب تاني."
                            : "Could not confirm currency. Please try again.",
                        );
                      } finally {
                        setConfirmingCurrency(false);
                      }
                    }}
                  >
                    {confirmingCurrency
                      ? ar
                        ? "بنأكد…"
                        : "Confirming…"
                      : ar
                        ? `أكّد العملة (${overview.currency})`
                        : `Confirm ${overview.currency}`}
                  </button>
                  <Link className="text-action" href="/settings#currency">
                    {ar ? "مراجعة في حسابي" : "Review in Account"}
                  </Link>
                </div>
              </section>
            )}
          {children}
        </div>
      </div>
      <nav
        className="bottom-nav"
        aria-label={ar ? "التنقل الرئيسي" : "Main navigation"}
      >
        {items.map((item) => navLink(item))}
      </nav>
    </div>
  );
}
