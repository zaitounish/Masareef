"use client";

import { useEffect, useState } from "react";
import { getFinanceOverview } from "@/lib/actions";
import { cairoDate } from "@/lib/finance";
import { useStore } from "@/lib/store";
import type { Occurrence } from "@/lib/types";
import { useWords } from "@/components/LedgerForm";
import { Money } from "@/components/ui/Daftar";

type MonthResult = {
  month: string;
  version: number;
  entries: Occurrence[] | null;
  reserved?: number;
};
export function PaymentSchedule({
  onPay,
  dateLabel,
}: {
  onPay: (item: Occurrence) => void;
  dateLabel: (value: string) => string;
}) {
  const { overview, revision, userId } = useStore();
  const w = useWords();
  const [month, setMonth] = useState("");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<MonthResult | null>(null);
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  useEffect(() => {
    if (!validMonth || !userId) return;
    let live = true;
    getFinanceOverview("month:" + month)
      .then((res) => {
        if (!live) return;
        if (res.ownerId === userId)
          setResult({
            month,
            version: revision,
            entries: res.occurrences,
            reserved: res.totals.reserved,
          });
        else setResult({ month, version: revision, entries: null });
      })
      .catch(() => {
        if (live) setResult({ month, version: revision, entries: null });
      });
    return () => {
      live = false;
    };
  }, [month, validMonth, userId, revision, reload]);
  if (!overview) return null;
  const current =
    result?.month === month && result.version === revision ? result : null;
  const items = validMonth
    ? current?.entries
    : month
      ? []
      : overview.occurrences;
  const reserved = validMonth
    ? current?.reserved
    : month
      ? undefined
      : overview.totals.reserved;
  return (
    <>
      {reserved !== undefined && (
        <p className="section-note">
          {w("Reserved this period", "محجوز للفترة دي")}{" "}
          <strong>
            <Money amount={reserved} currency={overview.currency} />
          </strong>
        </p>
      )}
      <div className="agenda-filter">
        <label className="field">
          {w("View payments by month", "اعرض دفعات شهر")}
          <input
            type="month"
            placeholder="YYYY-MM"
            pattern="\d{4}-(0[1-9]|1[0-2])"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>
        {month && (
          <button className="text-action" onClick={() => setMonth("")}>
            {w("Back to current period", "ارجع للفترة الحالية")}
          </button>
        )}
      </div>
      {!items ? (
        <p className="section-note" role="status">
          {current
            ? w("This month could not be loaded.", "مقدرناش نحمّل الشهر ده.")
            : w("Loading payments…", "بنحمّل الدفعات…")}{" "}
          {current && (
            <button
              className="text-action"
              onClick={() => {
                setResult(null);
                setReload((n) => n + 1);
              }}
            >
              {w("Retry", "جرّب تاني")}
            </button>
          )}
        </p>
      ) : items.length ? (
        <ul className="account-list">
          {items.map((o) => (
            <li
              key={[o.kind, o.commitmentId, o.dueDate].join("/")}
              className="account-line"
            >
              <div>
                <strong>
                  <bdi>{o.name}</bdi>
                </strong>
                <small className="row">
                  <span>{dateLabel(o.dueDate)}</span>
                  <span
                    className={
                      "badge " +
                      (o.paid
                        ? "badge-good"
                        : o.dueDate < cairoDate()
                          ? "badge-danger"
                          : "badge-muted")
                    }
                  >
                    {o.paid
                      ? w("Paid", "مدفوع")
                      : o.dueDate < cairoDate()
                        ? w("Overdue", "متأخر")
                        : w("Upcoming", "قريب")}
                  </span>
                </small>
              </div>
              <div className="line-actions">
                <Money amount={o.amount} currency={overview.currency} />
                {!o.paid && (
                  <button className="btn btn-subtle" onClick={() => onPay(o)}>
                    {w("Pay", "ادفع")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          {w(
            "No payments are due this period.",
            "مفيش دفعات مستحقة في الفترة دي.",
          )}
        </p>
      )}
    </>
  );
}
