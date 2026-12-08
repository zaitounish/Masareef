"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/context";
import type { BudgetCycle, Transaction } from "@/lib/types";
import {
  categoryLabel,
  displayDate,
  Icon,
  Money,
  type IconName,
} from "./Daftar";

export function cycleLabel(cycle: BudgetCycle, ar: boolean) {
  if (cycle.mode === "monthly" && cycle.month)
    return displayDate(cycle.month + "-01", ar, {
      month: "long",
      year: "numeric",
    });
  const start = displayDate(cycle.startDate || "", ar, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const end = cycle.endDate
    ? displayDate(cycle.endDate, ar, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : ar
      ? "مستمرة"
      : "Open";
  return start + " / " + end;
}
export function ActionLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className="text-link">
      {children}
      <Icon name="arrow" size={15} className="directional" />
    </Link>
  );
}
export function Blank({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="blank">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function LoadingRows() {
  const { isRTL: ar } = useTranslation();
  return (
    <div className="stack" role="status">
      <span className="sr-only">{ar ? "جاري التحميل" : "Loading"}</span>
      <div className="ledger-sheet loading-sheet stack" aria-hidden="true">
        <div className="loading-line" style={{ width: "35%" }} />
        <div
          className="loading-line"
          style={{ width: "63%", height: "2.4rem" }}
        />
      </div>
      <div className="loading-line" style={{ width: "82%" }} />
      <div className="loading-line" style={{ width: "60%" }} />
    </div>
  );
}
export function SyncError({ retry }: { retry: () => void }) {
  const { isRTL: ar } = useTranslation();
  return (
    <div className="notice" role="alert">
      <p>
        {ar
          ? "مقدرناش نحمّل الدفتر. راجع اتصالك وجرّب تاني."
          : "We could not load your ledger. Check your connection and try again."}
      </p>
      <button type="button" className="text-link" onClick={retry}>
        {ar ? "إعادة المحاولة" : "Retry"}
      </button>
    </div>
  );
}
export function EntryRow({
  entry,
  currency,
  edit,
  showDate = true,
}: {
  entry: Transaction;
  currency: string;
  edit?: () => void;
  showDate?: boolean;
}) {
  const { isRTL: ar } = useTranslation();
  const icons: Record<string, IconName> = {
    Food: "food",
    Transportation: "transport",
    Lifestyle: "bag",
    Sadqa: "giving",
    Bills: "receipt",
    Instalments: "calendar",
    "Gam'eya": "repeat",
  };
  const icon =
    entry.kind === "transfer"
      ? "goal"
      : entry.kind === "wallet_transfer"
        ? "repeat"
        : entry.kind === "receipt"
          ? "wallet"
          : icons[entry.category] || "receipt";
  const label =
    entry.kind === "transfer"
      ? ar
        ? "تحويل للادخار"
        : "Savings transfer"
      : entry.kind === "wallet_transfer"
        ? ar
          ? "تحويل بين المحافظ"
          : "Wallet transfer"
        : entry.kind === "receipt"
          ? ar
            ? "مبلغ مستلم"
            : "Money received"
          : entry.kind === "refund"
            ? ar
              ? `استرداد · ${categoryLabel(entry.category, ar)}`
              : `Refund · ${categoryLabel(entry.category, ar)}`
            : categoryLabel(entry.category, ar);
  const incoming = entry.kind === "receipt" || entry.kind === "refund";
  const isTransfer =
    entry.kind === "transfer" || entry.kind === "wallet_transfer";
  const content = (
    <>
      <span
        className={
          "entry-icon" +
          (incoming ? " incoming" : isTransfer ? " transfer" : "")
        }
      >
        <Icon name={icon} size={18} />
      </span>
      <span className="entry-main">
        <strong dir="auto">{entry.description}</strong>
        <small>
          {label}
          {showDate && (
            <>
              {" "}
              ·{" "}
              {displayDate(entry.date, ar, { month: "short", day: "numeric" })}
            </>
          )}
        </small>
      </span>
      <span className={"entry-amount" + (incoming ? " incoming" : "")}>
        {incoming && <span aria-hidden="true">+</span>}
        <Money amount={entry.amount} currency={currency} />
      </span>
      {edit ? (
        <Icon name="chevron" size={15} className="directional entry-chevron" />
      ) : (
        <span aria-hidden="true" />
      )}
    </>
  );
  const verb =
    entry.kind === "expense" || entry.kind === "refund"
      ? ar
        ? "تعديل "
        : "Edit "
      : ar
        ? "عرض "
        : "View ";
  return (
    <li>
      {edit ? (
        <button
          type="button"
          className="entry-row entry-edit"
          onClick={edit}
          aria-label={verb + entry.description}
        >
          {content}
        </button>
      ) : (
        <div className="entry-row">{content}</div>
      )}
    </li>
  );
}
