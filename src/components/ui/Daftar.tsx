"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/context";
import { formatMoney } from "@/lib/finance";
import { useOptionalStore } from "@/lib/store";

const paths = {
  today: "M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5",
  book: "M4 4h14a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V4Zm4 0v16m3-11h6m-6 4h5",
  plan: "M4 6h16v14H4zM8 3v5m8-5v5M4 11h16m-12 4h3",
  report: "M5 3v17h15M9 16v-5m4 5V7m4 9v-7",
  plus: "M12 5v14M5 12h14",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-12 13a8 8 0 0 1 16 0",
  mic: "M9 6a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0V6Zm-3 5v1a6 6 0 0 0 12 0v-1m-6 7v3m-3 0h6",
  stop: "M6 6h12v12H6z",
  type: "M3 6h18v13H3zM6 10h.01M9 10h.01m3 0h.01m3 0h.01m3 0h.01M7 15h10",
  calendar: "M4 6h16v15H4zM8 3v5m8-5v5M4 11h16",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  chevron: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M18 6 6 18",
  check: "m4 12 5 5L20 6",
  edit: "m5 15 10-10 4 4L9 19l-5 1 1-5Zm8-8 4 4",
  trash: "M3 6h18M8 6l1-3h6l1 3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-1.5 4.5 6 6",
  filter: "M3 6h18M6 12h12m-9 6h6",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  receipt: "M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6",
  wallet: "M3 7h16l2 3v9H3V6l13-3v4m5 5h-5v4h5",
  goal: "M3 21V4m1 1c5-3 9 3 15 0l-2 6 2 3c-6 3-10-3-15 0",
  giving:
    "M3 14h4l3 3h4a2 2 0 0 0 0-4h-3l-3-2H3m4 7 5 3 9-6a2 2 0 0 0-3-2l-3 2M15 7l-3-3a2 2 0 0 1 3-2 2 2 0 0 1 3 2l-3 3Z",
  settings:
    "M3 7h6m5 0h7M3 17h10m5 0h3M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm4 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  circle: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-9-5v6l4 2",
  repeat:
    "m16 2 4 4-4 4m4-4H8a4 4 0 0 0-4 4m4 12-4-4 4-4m-4 4h12a4 4 0 0 0 4-4",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  sun: "M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z",
  food: "M4 3v5a3 3 0 0 0 6 0V3M7 3v17M18 20V3c-4 2-5 8-3 10h3",
  transport:
    "M4 14l2-7h12l2 7v5h-2m-12 0H4v-5h16M7 19h10M6 6l2-2h8l2 2M7 16h1m8 0h1",
  bag: "M4 8h16l1 12H3L4 8Zm4 1V6a4 4 0 0 1 8 0v3",
  dots: "M5 12h.01m7 0h.01m7 0h.01",
  logout: "M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-9-1v6m0-10h.01",
  menu: "M3 6h18M3 12h18M3 18h18",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4",
  key: "M11 10a5 5 0 1 1 1 3L5 20H2v-3l8-7Zm5-4h.01",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  phone:
    "M7 2.5h10a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V4A1.5 1.5 0 0 1 7 2.5Zm3.5 15.8h3",
  inbox: "M3.5 13.5 7 5h10l3.5 8.5V19h-17v-5.5Zm0 0h5l1.75 2.5h3.5l1.75-2.5h5",
  cashIn: "M6 6v12h12m-12 0L18 6",
  cashOut: "M6 6h12v12m0-12L6 18",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff:
    "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-4 4.8M6.6 6.6C4 8.3 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4.1-.9",
};
export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Brand({ small = false }: { small?: boolean }) {
  const { isRTL } = useTranslation();
  return (
    <span className={small ? "brand brand-small" : "brand"}>
      <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
        <rect width="40" height="40" rx="9" fill="var(--accent)" />
        <path
          d="M9 11h8c2 0 3 1 3 3v16c-2-2-4-3-7-3H9V11Zm13 3c0-2 2-3 4-3h5v16h-4c-2 0-4 1-5 2V14Z"
          fill="var(--on-accent)"
        />
        <path
          d="M12 16h4m-4 4h4m9-4h3m-3 4h3"
          stroke="var(--accent)"
          strokeWidth="1.4"
        />
      </svg>
      <span>{isRTL ? "مصاريف" : "Masareef"}</span>
    </span>
  );
}

export function PageHeading({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {action}
    </header>
  );
}
export function SectionHeading({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <h2>{title}</h2>
      {action}
    </div>
  );
}
export function Money({
  amount,
  currency = "EGP",
}: {
  amount: number;
  currency?: string;
}) {
  const { language, isRTL: ar } = useTranslation();
  const store = useOptionalStore();
  const discreetMode = store?.discreetMode ?? false;
  const discreetVersion = store?.discreetVersion ?? 0;
  const [peekedAt, setPeekedAt] = useState<number | null>(null);
  const formatted = formatMoney(amount, currency, language);
  const masked = discreetMode && peekedAt !== discreetVersion;

  if (!discreetMode) {
    return <bdi className="money">{formatted}</bdi>;
  }

  return (
    <bdi
      className="money discreet-peek"
      aria-label={formatted}
      title={
        masked
          ? ar
            ? "اضغط لإظهار المبلغ"
            : "Click to peek"
          : ar
            ? "اضغط لإخفاء المبلغ"
            : "Click to hide"
      }
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setPeekedAt((prev) =>
          prev === discreetVersion ? null : discreetVersion,
        );
      }}
    >
      {masked ? "••••" : formatted}
    </bdi>
  );
}
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { isRTL } = useTranslation();
  useEffect(() => {
    const dialog = ref.current;
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      trigger?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-inner">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={isRTL ? "إغلاق" : "Close"}
          >
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export { categoryLabel } from "@/lib/i18n/categories";
export function displayDate(
  date: string,
  ar: boolean,
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "long",
    year: "numeric",
  },
) {
  if (!date) return "";
  const parsed = new Date(date.length === 10 ? date + "T12:00:00Z" : date);
  return Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
        calendar: "gregory",
        timeZone: "Africa/Cairo",
        ...options,
      }).format(parsed)
    : "";
}
