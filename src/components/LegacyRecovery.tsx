"use client";

import { useEffect, useRef, useState } from "react";
import { readLegacySnapshot, type LegacyItem } from "@/lib/legacy-records";
import { monthDay } from "@/lib/finance";
import { importLegacyBatch } from "@/lib/legacy-import";
import { useStore } from "@/lib/store";
import { useTranslation } from "@/lib/i18n/context";
import { Dialog, SectionHeading } from "./ui/Daftar";
import { useWords } from "./LedgerForm";

const sourceKey = "masareef-store-v1";
const claimKey = "masareef:legacy-claim:v2";
type Preview = ReturnType<typeof readLegacySnapshot>;
type Choice = {
  kind: "firstDate" | "priorImport";
  index: number;
  candidates: { id: string; label: string }[];
};
type Resolution = NonNullable<LegacyItem["resolution"]>;

function localClaim(): {
  owner: string;
  complete: boolean;
  fingerprint: string;
  sourceNamespace?: string;
} | null {
  const value = localStorage.getItem(claimKey);
  return value ? JSON.parse(value) : null;
}

async function fingerprint(raw: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(raw),
  );
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

export function LegacyRecovery({ userId }: { userId: string }) {
  const w = useWords();
  const { isRTL: ar } = useTranslation();
  const { refresh, overview } = useStore();
  const [present, setPresent] = useState(false);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmedCurrency, setConfirmedCurrency] = useState("");
  const running = useRef(false);
  const snapshot = useRef({ raw: "", hash: "" });
  const resolutions = useRef(new Map<number, Resolution>());
  const firstDates = useRef(new Map<number, string>());

  useEffect(() => {
    let active = true;
    let version = 0;
    async function check() {
      const latest = ++version;
      let available = false;
      try {
        const raw = localStorage.getItem(sourceKey);
        const claim = localClaim();
        available = Boolean(
          raw &&
            (!claim ||
              (claim.owner === userId &&
                (!claim.complete ||
                  claim.fingerprint !== (await fingerprint(raw))))),
        );
      } catch {
        /* The browser can disable local storage. */
      }
      if (active && latest === version) setPresent(available);
    }
    void check();
    function changed(event: StorageEvent) {
      if (!event.key || event.key === sourceKey || event.key === claimKey)
        void check();
    }
    window.addEventListener("storage", changed);
    return () => {
      active = false;
      window.removeEventListener("storage", changed);
    };
  }, [userId]);

  async function inspect() {
    setOpen(true);
    setNote("");
    setPreview(null);
    setChoice(null);
    setConfirmedCurrency("");
    resolutions.current.clear();
    firstDates.current.clear();
    try {
      const claim = localClaim();
      if (claim && claim.owner !== userId) throw new Error();
      const raw = localStorage.getItem(sourceKey);
      if (!raw) throw new Error();
      const signatures: unknown = JSON.parse(
        localStorage.getItem("masareef-migrated-sigs") ?? "[]",
      );
      const parsed = readLegacySnapshot(raw, {
        complete: Boolean(localStorage.getItem("masareef-migrated-v1")),
        signatures: new Set(
          Array.isArray(signatures)
            ? signatures.filter((s): s is string => typeof s === "string")
            : [],
        ),
      });
      snapshot.current = { raw, hash: await fingerprint(raw) };
      setPreview(parsed);
    } catch {
      setNote(
        w(
          "This copy needs manual review. You can download its financial records.",
          "النسخة دي محتاجة مراجعة يدوية. تقدر تنزّل السجلات المالية.",
        ),
      );
    }
  }

  function download() {
    try {
      const data = JSON.parse(localStorage.getItem(sourceKey) ?? "{}");
      const financial = Object.fromEntries(
        [
          "transactions",
          "goals",
          "monthlySettings",
          "cycles",
          "installments",
          "recurringExpenses",
          "gameyas",
          "categories",
          "currency",
        ]
          .filter((k) => k in data)
          .map((k) => [k, data[k]]),
      );
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(financial, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "Masareef-legacy-ledger.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setNote(w("The file could not be read.", "مقدرناش نقرأ الملف."));
    }
  }

  async function claim(resolution?: Resolution, firstDate?: string) {
    if (!preview || running.current || !overview) return;
    const records = structuredClone(preview);
    const currency = preview.currency ?? confirmedCurrency;
    if (currency !== overview.currency) return;
    if (choice && resolution) resolutions.current.set(choice.index, resolution);
    if (choice && firstDate) firstDates.current.set(choice.index, firstDate);
    running.current = true;
    setBusy(true);
    setChoice(null);
    setNote("");
    const source = snapshot.current;
    function verifyDevice() {
      const previous = localClaim();
      if (previous && previous.owner !== userId) throw new Error("owner");
      if (localStorage.getItem(sourceKey) !== source.raw)
        throw new Error("changed");
    }
    async function recover() {
      verifyDevice();
      const sourceNamespace =
        localClaim()?.sourceNamespace ?? crypto.randomUUID();
      localStorage.setItem(
        claimKey,
        JSON.stringify({
          owner: userId,
          complete: false,
          fingerprint: source.hash,
          sourceNamespace,
        }),
      );
      let count = 0,
        expenseMinor = 0,
        savedMinor = 0;
      for (let offset = 0; offset < records.items.length; offset += 25) {
        verifyDevice();
        const items = records.items
          .slice(offset, offset + 25)
          .map((item, i) => ({
            ...item,
            resolution: resolutions.current.get(offset + i),
            firstDate: firstDates.current.get(offset + i),
          }));
        const result = await importLegacyBatch({
          owner: userId,
          currency,
          sourceNamespace,
          items,
        });
        if (!result.ok) {
          if (
            result.reason === "priorImport" ||
            result.reason === "firstDate"
          ) {
            setChoice({
              kind: result.reason,
              index: offset + result.index,
              candidates: result.candidates,
            });
          } else if (result.reason === "currency") {
            setNote(
              w(
                "The device and account currencies differ. Check the original amounts before importing.",
                "عملة الجهاز مختلفة عن عملة الحساب. راجع المبالغ الأصلية قبل الاسترجاع.",
              ),
            );
          } else {
            setNote(
              w(
                "A record differs from the ledger. Check the original before continuing.",
                "فيه سجل مختلف عن الدفتر. راجع النسخة الأصلية قبل ما تكمّل.",
              ) +
                " #" +
                new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                  offset + result.index + 1,
                ),
            );
          }
          await refresh();
          return;
        }
        count += result.count;
        expenseMinor += result.expenseMinor;
        savedMinor += result.savedMinor;
      }
      if (
        count !== records.items.length ||
        expenseMinor !== records.expenseMinor ||
        savedMinor !== records.savedMinor
      )
        throw new Error("reconciliation");
      verifyDevice();
      localStorage.setItem(
        claimKey,
        JSON.stringify({
          owner: userId,
          complete: true,
          fingerprint: source.hash,
          sourceNamespace,
        }),
      );
      await refresh();
      setPreview(null);
      setNote(
        w(
          "The records and amounts match your device copy. You can download a backup.",
          "عدد السجلات والمبالغ مطابقين لنسخة الجهاز. تقدر تنزّل نسخة احتياطية.",
        ),
      );
    }
    try {
      if (navigator.locks) await navigator.locks.request(claimKey, recover);
      else await recover();
    } catch (error) {
      if (error instanceof Error && error.message === "changed") {
        setChoice(null);
        setPreview(null);
        setNote(
          w(
            "The device copy changed. Reopen it to review the latest records.",
            "نسخة الجهاز اتغيرت. افتحها من جديد عشان تراجع أحدث السجلات.",
          ),
        );
      } else
        setNote(
          w(
            "Recovery paused. Retry with this account to continue from the confirmed records.",
            "الاسترجاع اتوقف. جرّب بنفس الحساب عشان تكمّل من آخر سجلات مؤكدة.",
          ),
        );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  if (!present) return null;
  const disputed = choice && preview?.items[choice.index].row;
  return (
    <section className="section">
      <SectionHeading
        title={w("Earlier device data", "بيانات قديمة على الجهاز")}
      />
      <p className="muted">
        {w(
          "This browser holds an older Masareef ledger. Open it only if it belongs to you.",
          "في دفتر مصاريف قديم على المتصفح ده. افتحه لو هو بتاعك.",
        )}
      </p>
      <button className="text-action" onClick={inspect}>
        {w("Review my device copy", "راجع نسختي على الجهاز")}
      </button>
      {open && (
        <Dialog
          title={w("Device recovery", "استرجاع نسخة الجهاز")}
          onClose={() => {
            if (busy) return;
            setOpen(false);
            try {
              const claim = localClaim();
              if (
                claim?.complete &&
                claim.fingerprint === snapshot.current.hash &&
                localStorage.getItem(sourceKey) === snapshot.current.raw
              )
                setPresent(false);
            } catch {}
          }}
        >
          <div className="stack">
            {preview && !choice && (
              <>
                <p>
                  {w("Expenses", "المصاريف")}{" "}
                  {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                    preview.expenses,
                  )}{" "}
                  · {w("Savings goals", "أهداف التحويش")}{" "}
                  {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                    preview.goals,
                  )}
                </p>
                <p className="muted">
                  {w(
                    "Claim these records for your signed-in account. An interrupted import can be retried.",
                    "اربط السجلات دي بحسابك الحالي. لو العملية اتوقفت تقدر تكملها.",
                  )}
                </p>
                {overview && !preview.currency && (
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={confirmedCurrency === overview.currency}
                      onChange={(e) =>
                        setConfirmedCurrency(
                          e.target.checked ? overview.currency : "",
                        )
                      }
                    />
                    {w(
                      "I confirm that the amounts on this device are in",
                      "بأكّد إن المبالغ على الجهاز دي بعملة",
                    )}{" "}
                    <bdi>{overview.currency}</bdi>
                  </label>
                )}
                {overview &&
                  preview.currency &&
                  preview.currency !== overview.currency && (
                    <p className="notice">
                      {w(
                        "The device copy uses",
                        "عملة النسخة الموجودة على الجهاز",
                      )}{" "}
                      <bdi>{preview.currency}</bdi>.{" "}
                      {w("Your account uses", "عملة حسابك")}{" "}
                      <bdi>{overview.currency}</bdi>.
                    </p>
                  )}
                <button
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    !overview ||
                    (preview.currency ?? confirmedCurrency) !==
                      overview.currency
                  }
                  onClick={() => claim()}
                >
                  {busy
                    ? w("Checking records…", "بنراجع السجلات…")
                    : w(
                        "These are my records, import them",
                        "دي سجلاتي، استرجعها",
                      )}
                </button>
              </>
            )}
            {choice?.kind === "firstDate" && disputed?.type === "recurring" && (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  const first = String(
                    new FormData(event.currentTarget).get("firstDate") ?? "",
                  );
                  if (
                    first &&
                    disputed.data.billingCycle !== "weekly" &&
                    monthDay(first.slice(0, 7), disputed.data.dueDay) !== first
                  ) {
                    setNote(
                      w(
                        "Choose the scheduled billing day, or the last day in a shorter month.",
                        "اختار يوم الاستحقاق المسجّل، أو آخر يوم في الشهر الأقصر.",
                      ),
                    );
                    return;
                  }
                  if (first) void claim(undefined, first);
                }}
              >
                <strong>{disputed.data.name}</strong>
                {disputed.data.billingCycle !== "weekly" && (
                  <small>
                    {w("Scheduled billing day", "يوم الاستحقاق المسجّل")}{" "}
                    {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                      disputed.data.dueDay,
                    )}
                  </small>
                )}
                <label className="field">
                  {w("First due date", "أول تاريخ استحقاق")}
                  <input name="firstDate" type="date" required />
                </label>
                <p className="muted">
                  {w(
                    "The device copy is missing this bill’s first date. Use the date from your bill to restore its schedule.",
                    "أول تاريخ استحقاق مش محفوظ على الجهاز. اكتب التاريخ الموجود على الفاتورة عشان نرجّع مواعيدها.",
                  )}
                </p>
                <button className="btn btn-primary" type="submit">
                  {w("Continue recovery", "كمّل الاسترجاع")}
                </button>
              </form>
            )}
            {choice?.kind === "priorImport" && (
              <div
                className="stack"
                role="group"
                aria-label={w("Review earlier import", "راجع الاسترجاع السابق")}
              >
                <p>
                  {w(
                    "An earlier import may have saved this record. Choose a matching ledger entry or keep it as a separate record.",
                    "ممكن السجل ده يكون اتحفظ قبل كده. اختار السجل المطابق في الدفتر أو احفظه كسجل منفصل.",
                  )}
                </p>
                <strong>
                  {disputed?.type === "transaction"
                    ? disputed.data.description
                    : disputed?.type === "goal"
                      ? disputed.data.title
                      : ""}
                </strong>
                {disputed?.type === "goal" && (
                  <p className="muted">
                    {w(
                      "Linking an empty goal restores the device’s saved balance.",
                      "لو ربطت هدف رصيده صفر، هنرجّع الرصيد المحفوظ على الجهاز.",
                    )}
                  </p>
                )}
                {choice.candidates.map((c) => (
                  <button
                    key={c.id}
                    className="btn"
                    onClick={() => claim({ targetId: c.id })}
                  >
                    {w("Use existing entry", "اربط بسجل موجود")} ·{" "}
                    <bdi>{c.label}</bdi>
                  </button>
                ))}
                <button
                  className="text-action"
                  onClick={() => claim("separate")}
                >
                  {w("Keep as a separate record", "احفظ كسجل منفصل")}
                </button>
              </div>
            )}
            {note && (
              <p className="notice" role="status">
                {note}
              </p>
            )}
            <button className="btn" onClick={download}>
              {w("Download financial records", "نزّل السجلات المالية")}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
