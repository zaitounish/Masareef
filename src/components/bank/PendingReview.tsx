"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { approveBankMessage, denyBankMessage } from "@/lib/bank-pending";
import type {
  BankAlertView,
  BankReview,
  BankReviewDirection,
} from "@/lib/bank-types";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { useWords } from "@/components/LedgerForm";
import {
  categoryLabel,
  Dialog,
  displayDate,
  Icon,
  Money,
} from "@/components/ui/Daftar";

export function PendingReview({
  alert,
  currency,
  onClose,
  onDecided,
}: {
  alert: BankAlertView;
  currency: string;
  onClose: () => void;
  onDecided: (result: BankAlertView, intended?: "approved" | "denied") => void;
}) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { overview, mutate } = useStore();
  const foreign = Boolean(alert.currency && alert.currency !== currency);
  const changedUnit = overview?.currency !== currency;
  const activeCategories =
    overview?.categories.filter((c) => !c.archived) ?? [];
  const activeWallets =
    overview?.wallets?.filter((w) => !w.archived) ?? [];
  const defaultWalletId =
    activeWallets.find((w) => w.isDefault)?.id ?? "";
  const hasSuggestedCategory = Boolean(
    alert.suggestedCategory &&
      activeCategories.some((c) => c.name === alert.suggestedCategory),
  );
  const [direction, setDirection] = useState<BankReviewDirection | "">(
    alert.direction ?? "",
  );
  const [category, setCategory] = useState(
    hasSuggestedCategory ? (alert.suggestedCategory ?? "") : "",
  );
  const [walletId, setWalletId] = useState(defaultWalletId);
  const [fromWalletId, setFromWalletId] = useState(activeWallets[0]?.id ?? "");
  const [toWalletId, setToWalletId] = useState(activeWallets[1]?.id ?? "");
  const [commitmentKey, setCommitmentKey] = useState("");
  const [confirmDeny, setConfirmDeny] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const intent = useRef("");
  const denial = useRef("");
  const denyButton = useRef<HTMLButtonElement>(null);
  const openCommitments =
    overview?.occurrences.filter((o) => !o.paid) ?? [];

  async function decide(
    action: () => Promise<BankAlertView>,
    intended: "approved" | "denied",
  ) {
    if (locked.current || changedUnit) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      onDecided(await action(), intended);
    } catch (err) {
      const fallback = w(
        "We couldn’t confirm the decision. Retry here, or close and refresh Pending to check its status.",
        "مقدرناش نأكد القرار. جرّب تاني، أو اقفل وحدّث قائمة المراجعة عشان تتأكد من الحالة.",
      );
      setError(
        err instanceof Error
          ? localizeError(err, ar, fallback)
          : fallback,
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      confirmDeny ||
      !overview ||
      (direction !== "expense" &&
        direction !== "income" &&
        direction !== "refund" &&
        direction !== "wallet_transfer")
    )
      return;
    const values = new FormData(event.currentTarget);
    const description = String(values.get("description") || "").trim();
    const chosenCategory = String(values.get("category") || category || "");
    const amount = Number(values.get("amount"));
    const isWalletTransfer = direction === "wallet_transfer";
    const needsCategory = direction === "expense" || direction === "refund";
    if (
      !description ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      (needsCategory &&
        !activeCategories.some((c) => c.name === chosenCategory))
    ) {
      setError(
        w(
          "Enter the amount, description and an active category for money out or refunds.",
          "راجع المبلغ والوصف، واختار فئة متاحة للمصروف أو الاسترداد.",
        ),
      );
      return;
    }
    if (
      isWalletTransfer &&
      (!fromWalletId || !toWalletId || fromWalletId === toWalletId)
    ) {
      setError(
        w(
          "Choose two different wallets for a wallet transfer.",
          "اختار محفظتين مختلفتين للتحويل.",
        ),
      );
      return;
    }
    const settled = values.get("settled") === "on";
    if (values.get("currency") !== currency || (foreign && !settled)) return;
    const matched =
      direction === "expense" && commitmentKey
        ? openCommitments.find(
            (o) => `${o.kind}|${o.commitmentId}|${o.dueDate}` === commitmentKey,
          )
        : undefined;
    const reviewed: BankReview = {
      direction,
      amount,
      postedOn: String(values.get("date")),
      currency,
      description,
      ...(needsCategory ? { category: chosenCategory } : {}),
      ...(isWalletTransfer
        ? { fromWalletId, toWalletId }
        : walletId
          ? { walletId }
          : {}),
      ...(foreign ? { confirmedSettlement: settled } : {}),
      ...(matched
        ? {
            commitment: {
              kind: matched.kind,
              id: matched.commitmentId,
              dueDate: matched.dueDate,
            },
          }
        : {}),
    };
    intent.current ||= crypto.randomUUID();
    void decide(
      () =>
        mutate((ledger) =>
          approveBankMessage(alert.id, reviewed, intent.current, ledger),
        ),
      "approved",
    );
  }

  function deny() {
    denial.current ||= crypto.randomUUID();
    void decide(
      () =>
        mutate((ledger) => denyBankMessage(alert.id, denial.current, ledger)),
      "denied",
    );
  }
  const source =
    alert.sender ||
    (alert.source === "device"
      ? w("Connected phone", "موبايل مربوط")
      : w("Pasted message", "رسالة ملصوقة"));

  return (
    <Dialog
      title={
        confirmDeny
          ? w("Deny this message?", "ترفض الرسالة دي؟")
          : w("Review bank message", "راجع رسالة البنك")
      }
      onClose={() => {
        if (!locked.current) onClose();
      }}
    >
      <form
        className="stack"
        onSubmit={approve}
        aria-busy={busy}
        onChange={() => {
          intent.current = "";
          setError("");
        }}
      >
        <div className="bank-source">
          <span>
            <Icon name="mail" size={17} />
            <bdi>{source}</bdi>
          </span>
          <small>
            {w("Received", "وصلت")}{" "}
            {displayDate(alert.receivedAt || alert.createdAt, ar, {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </small>
          {alert.reference && (
            <small className="bank-ref">
              {w("Reference", "رقم العملية")} <bdi>{alert.reference}</bdi>
            </small>
          )}
        </div>
        {changedUnit && (
          <p className="notice" role="status">
            {w(
              "Your ledger currency changed. Reopen this message to review it in the current currency.",
              "عملة الدفتر اتغيّرت. اقفل وافتح الرسالة تاني عشان تراجعها بالعملة الحالية.",
            )}
          </p>
        )}
        {alert.possibleDuplicate && !confirmDeny && (
          <p className="notice">
            {w(
              "Another alert or ledger entry may describe the same transaction.",
              "في رسالة تانية أو معاملة في الدفتر ممكن تكون لنفس العملية.",
            )}{" "}
            <Link
              href="/history"
              target="_blank"
              rel="noreferrer"
              className="text-link"
            >
              {w("Check ledger in a new tab", "راجع الدفتر في تبويب جديد")}
            </Link>
          </p>
        )}
        <fieldset
          className="stack"
          disabled={busy || confirmDeny}
          hidden={confirmDeny}
        >
          <label className="field">
            {w("Transaction type", "نوع المعاملة")}
            <select
              name="direction"
              required
              value={direction}
              aria-label={w("Transaction type", "نوع المعاملة")}
              onChange={(event) =>
                setDirection(event.target.value as typeof direction)
              }
            >
              <option value="">
                {w("Choose money in or out", "اختار مبلغ داخل أو خارج")}
              </option>
              <option value="expense">
                {w("Money out · Expense", "فلوس خارجة · مصروف")}
              </option>
              <option value="income">
                {w("Money in · Cash received", "فلوس داخلة · مبلغ مستلم")}
              </option>
              <option value="refund">
                {w("Refund / Offset", "استرداد / رد مبلغ")}
              </option>
              {activeWallets.length >= 2 && (
                <option value="wallet_transfer">
                  {w("Transfer between wallets", "تحويل بين المحافظ")}
                </option>
              )}
            </select>
          </label>
          {direction === "income" && (
            <p className="bank-note">
              {w(
                "Approval records cash received. Your spending allowance comes from Plan. Deny a salary already included in your period income.",
                "الموافقة بتسجّل مبلغ مستلم. ميزانية الصرف بتحددها من الخطة. لو مرتبك متسجّل في دخل الفترة، ارفض الرسالة.",
              )}
            </p>
          )}
          {direction === "refund" && (
            <p className="bank-note">
              {w(
                "Refunds reduce that category's net spending and restore your available budget.",
                "الاسترداد بيقلل صافي صرف الفئة دي ويرجّع المتاح في الميزانية.",
              )}
            </p>
          )}
          {foreign && (
            <p className="notice">
              {w("The bank reported", "المذكور في رسالة البنك")}{" "}
              {alert.amount === null ? (
                <bdi>{alert.currency}</bdi>
              ) : (
                <Money amount={alert.amount} currency={alert.currency!} />
              )}
              <span>. </span>
              {w(
                "Enter the exact settled amount from your statement in",
                "اكتب المبلغ النهائي من كشف الحساب بعملة",
              )}{" "}
              <bdi>{currency}</bdi>.
            </p>
          )}
          <div className="form-grid">
            <label className="field">
              {foreign
                ? w("Settled amount", "المبلغ النهائي")
                : w("Amount", "المبلغ")}
              <input
                type="number"
                name="amount"
                min=".01"
                step=".01"
                max="999999999999.99"
                inputMode="decimal"
                defaultValue={foreign ? "" : (alert.amount ?? "")}
                required
              />
            </label>
            <label className="field">
              {w("Ledger currency", "عملة الدفتر")}
              <select
                name="currency"
                aria-label={w("Ledger currency", "عملة الدفتر")}
                defaultValue={alert.currency === currency ? currency : ""}
                required
              >
                <option value="">{w("Confirm currency", "أكّد العملة")}</option>
                <option value={currency}>{currency}</option>
              </select>
            </label>
            <label className="field full">
              {w("Transaction date", "تاريخ المعاملة")}
              <input
                type="date"
                name="date"
                min="1900-01-01"
                max="2199-12-31"
                defaultValue={alert.postedOn || ""}
                required
              />
            </label>
            <label className="field full">
              {w("Merchant or description", "التاجر أو الوصف")}
              <input
                type="text"
                name="description"
                dir="auto"
                defaultValue={alert.description ?? ""}
                maxLength={500}
                required
              />
            </label>
            {(direction === "expense" || direction === "refund") && (
              <label className="field full">
                {w("Category", "الفئة")}
                <select
                  required
                  name="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-label={w("Category", "الفئة")}
                >
                  <option value="">
                    {w("Choose a category", "اختار الفئة")}
                  </option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {categoryLabel(c.name, ar)}
                    </option>
                  ))}
                </select>
                {hasSuggestedCategory &&
                  category === alert.suggestedCategory && (
                    <small>
                      {w(
                        "Suggested from your saved rules",
                        "مقترحة من القواعد المحفوظة",
                      )}
                    </small>
                  )}
              </label>
            )}
            {direction === "wallet_transfer" && activeWallets.length >= 2 && (
              <>
                <label className="field">
                  {w("From wallet", "من محفظة")}
                  <select
                    required
                    value={fromWalletId}
                    onChange={(e) => setFromWalletId(e.target.value)}
                  >
                    <option value="">
                      {w("Choose wallet", "اختار محفظة")}
                    </option>
                    {activeWallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  {w("To wallet", "إلى محفظة")}
                  <select
                    required
                    value={toWalletId}
                    onChange={(e) => setToWalletId(e.target.value)}
                  >
                    <option value="">
                      {w("Choose wallet", "اختار محفظة")}
                    </option>
                    {activeWallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {direction !== "wallet_transfer" && activeWallets.length > 0 && (
              <label className="field full">
                {w("Wallet (optional)", "المحفظة (اختياري)")}
                <select
                  value={walletId}
                  onChange={(e) => setWalletId(e.target.value)}
                >
                  <option value="">
                    {w("No specific wallet", "بدون محفظة محددة")}
                  </option>
                  {activeWallets.map((wallet) => (
                    <option key={wallet.id} value={wallet.id}>
                      {wallet.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {direction === "expense" && openCommitments.length > 0 && (
              <label className="field full">
                {w(
                  "Link to scheduled payment (optional)",
                  "ربط بموعد التزام في الخطة (اختياري)",
                )}
                <select
                  name="commitment"
                  value={commitmentKey}
                  onChange={(e) => {
                    const next = e.target.value;
                    setCommitmentKey(next);
                    const picked = openCommitments.find(
                      (o) =>
                        `${o.kind}|${o.commitmentId}|${o.dueDate}` === next,
                    );
                    if (
                      picked &&
                      !category &&
                      activeCategories.some((c) => c.name === picked.category)
                    )
                      setCategory(picked.category);
                  }}
                >
                  <option value="">
                    {w("Record as a separate expense", "سجّله كمصروف عادي")}
                  </option>
                  {openCommitments.map((o) => {
                    const key = `${o.kind}|${o.commitmentId}|${o.dueDate}`;
                    return (
                      <option key={key} value={key}>
                        {o.name} ·{" "}
                        {displayDate(o.dueDate, ar, {
                          day: "numeric",
                          month: "short",
                        })}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
          </div>
          {foreign && (
            <label className="bank-check">
              <input name="settled" type="checkbox" required />
              <span>
                {w(
                  "I checked the settled amount in",
                  "راجعت المبلغ النهائي بعملة",
                )}{" "}
                <bdi>{currency}</bdi>{" "}
                {w("on my bank statement.", "في كشف حسابي.")}
              </span>
            </label>
          )}
        </fieldset>
        {confirmDeny ? (
          <>
            <p>
              {w(
                "Remove this message from Pending without creating an entry?",
                "تشيل الرسالة من قائمة المراجعة من غير ما تسجّل معاملة؟",
              )}
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy || changedUnit}
                onClick={deny}
              >
                {busy
                  ? w("Denying…", "بنرفض…")
                  : w("Confirm denial", "أكّد الرفض")}
              </button>
              <button
                type="button"
                className="btn btn-subtle"
                autoFocus
                disabled={busy}
                onClick={() => {
                  setConfirmDeny(false);
                  setError("");
                  requestAnimationFrame(() => denyButton.current?.focus());
                }}
              >
                {w("Keep for review", "خليها للمراجعة")}
              </button>
            </div>
          </>
        ) : (
          <div className="bank-decisions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || changedUnit}
            >
              <Icon name="check" size={16} />
              {busy
                ? w("Approving…", "بنسجّل…")
                : w("Approve and record", "موافقة وتسجيل")}
            </button>
            <button
              ref={denyButton}
              type="button"
              className="btn btn-subtle"
              disabled={busy || changedUnit}
              onClick={() => {
                setConfirmDeny(true);
                setError("");
              }}
            >
              {w("Deny", "رفض")}
            </button>
          </div>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
