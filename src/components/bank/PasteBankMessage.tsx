"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { listBankFormatSenders } from "@/lib/bank-formats";
import { normalizeBankSender } from "@/lib/bank-sender";
import { importBankSms } from "@/lib/bank-pending";
import type { BankAlertView } from "@/lib/bank-types";
import { useStore } from "@/lib/store";
import { useWords } from "@/components/LedgerForm";
import { Dialog } from "@/components/ui/Daftar";

export function PasteBankMessage({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (alert: BankAlertView) => void;
}) {
  const w = useWords();
  const { mutate, overview, userId } = useStore();
  const [senders, setSenders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const locked = useRef(false);
  const intent = useRef("");
  useEffect(() => {
    if (!userId) return;
    let active = true;
    listBankFormatSenders(userId)
      .then((names) => {
        if (active) setSenders(names);
      })
      .catch(() => {
        /* Sender names can also be entered directly. */
      });
    return () => {
      active = false;
    };
  }, [userId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || !overview) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = String(values.get("text") || "").trim();
    const sender = String(values.get("sender") || "").trim();
    if (!text) {
      setFeedback(
        w(
          "Paste the bank transaction message first.",
          "الصق رسالة المعاملة البنكية الأول.",
        ),
      );
      return;
    }
    if (sender && !normalizeBankSender(sender)) {
      setFeedback(
        w(
          "Enter the bank sender name or phone number shown in Messages.",
          "اكتب اسم المرسل أو رقمه زي ما بيظهر في الرسائل.",
        ),
      );
      return;
    }
    locked.current = true;
    setBusy(true);
    setFeedback("");
    intent.current ||= crypto.randomUUID();
    try {
      const result = await mutate((ledger) =>
        importBankSms(
          { text, sender: sender || undefined },
          intent.current,
          ledger,
        ),
      );
      intent.current = "";
      if (result.status === "queued") {
        form.reset();
        onImported(result.alert);
        return;
      }
      if (result.reason === "verification") {
        const field = form.elements.namedItem("text");
        if (field instanceof HTMLTextAreaElement) field.value = "";
      }
      setFeedback(
        result.reason === "verification"
          ? w(
              "This looks like a verification code. Paste a purchase, withdrawal or deposit alert.",
              "دي باين إنها رسالة كود تأكيد. الصق رسالة شراء أو سحب أو إيداع.",
            )
          : w(
              "We couldn’t find a transaction in that message. Paste a single bank alert that describes money paid or received.",
              "ملقيناش معاملة في الرسالة. الصق رسالة بنك واحدة فيها تفاصيل مبلغ اتدفع أو اتقبض.",
            ),
      );
    } catch {
      setFeedback(
        w(
          "We couldn’t confirm the import. Your text is here. Check your connection and retry.",
          "مقدرناش نأكد استيراد الرسالة. النص لسه هنا. راجع الاتصال وجرّب تاني.",
        ),
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={w("Paste bank SMS", "الصق رسالة البنك")}
      onClose={() => {
        if (!locked.current) onClose();
      }}
    >
      <form
        className="stack"
        onSubmit={submit}
        onChange={() => {
          intent.current = "";
          setFeedback("");
        }}
        aria-busy={busy}
      >
        <p className="muted">
          {w(
            "Paste one transaction alert. Only its extracted details are kept for review.",
            "الصق رسالة معاملة واحدة. بنحتفظ بتفاصيل المعاملة المستخرجة للمراجعة.",
          )}
        </p>
        <fieldset className="stack" disabled={busy}>
          <label className="field">
            {w("Bank sender (optional)", "مرسل البنك (اختياري)")}
            <input
              name="sender"
              list="known-bank-senders"
              aria-describedby="bank-sender-hint"
              autoComplete="off"
              dir="auto"
              maxLength={64}
            />
          </label>
          <datalist id="known-bank-senders">
            {senders.map((sender) => (
              <option key={sender} value={sender} />
            ))}
          </datalist>
          <small className="muted" id="bank-sender-hint">
            {w(
              "Enter the sender shown in Messages to use that bank’s saved formats.",
              "اكتب اسم المرسل زي ما بيظهر في الرسائل عشان تستخدم صيغ البنك المحفوظة.",
            )}
          </small>
          <label className="field">
            {w("Message text", "نص الرسالة")}
            <textarea
              name="text"
              rows={5}
              dir="auto"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={4096}
            />
          </label>
        </fieldset>
        {feedback && (
          <p role="status" className="notice">
            {feedback}{" "}
            <Link className="text-link" href="/pending/formats">
              {w("Bank formats", "صيغ رسائل البنوك")}
            </Link>
          </p>
        )}
        <div className="row">
          <button
            className="btn btn-primary"
            type="submit"
            disabled={!overview || busy}
          >
            {busy
              ? w("Reading message…", "بنقرأ الرسالة…")
              : w("Add to Pending", "إضافة للمراجعة")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
