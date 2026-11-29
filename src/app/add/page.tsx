"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { bulkCreateTransactions, createTransaction } from "@/lib/actions";
import { cairoDate } from "@/lib/finance";
import {
  listDeviceDrafts,
  openDeviceDraft,
  writeDeviceDraft,
} from "@/lib/device-draft";
import { useTranslation } from "@/lib/i18n/context";
import { useStore } from "@/lib/store";
import { DEFAULT_CATEGORIES } from "@/lib/types";
import { displayDate, Icon, PageHeading } from "@/components/ui/Daftar";
import {
  ExpenseFields,
  type ExpenseFieldsValue,
} from "@/components/ui/ExpenseFields";
import { LoadingRows, SyncError } from "@/components/ui/LedgerViews";

type Mode = "manual" | "voice";
type Draft = ExpenseFieldsValue & {
  mode: Mode;
  items: ExpenseFieldsValue[];
  transcript: string;
  operationKey: string;
  attempted: boolean;
  ledger?: { ownerId: string; currency: string };
};
type Stage =
  | "idle"
  | "permission"
  | "recording"
  | "transcribing"
  | "extracting";
type Message = { text: string; keyNeeded?: boolean };
type DraftItem = {
  Amount?: number | null;
  Description?: string;
  Category?: string;
  Date?: string;
  DateNeedsReview?: boolean;
};

function blankDraft(category = ""): Draft {
  return {
    amount: "",
    description: "",
    category,
    date: cairoDate(),
    mode: "voice",
    items: [],
    transcript: "",
    operationKey: "",
    attempted: false,
  };
}
function readDraft(raw: string | null, category: string) {
  const fresh = blankDraft(category);
  try {
    if (!raw) return fresh;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return fresh;
    const fields = (row: Partial<ExpenseFieldsValue>) => ({
      amount: typeof row.amount === "string" ? row.amount : "",
      description: typeof row.description === "string" ? row.description : "",
      category: typeof row.category === "string" ? row.category : category,
      date:
        row.date === ""
          ? ""
          : typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
            ? row.date
            : fresh.date,
    });
    return {
      ...fields(saved),
      mode: saved.mode === "voice" ? ("voice" as const) : ("manual" as const),
      items: Array.isArray(saved.items)
        ? saved.items
            .filter((r: unknown) => r && typeof r === "object")
            .map(fields)
        : [],
      transcript: typeof saved.transcript === "string" ? saved.transcript : "",
      operationKey:
        typeof saved.operationKey === "string" ? saved.operationKey : "",
      attempted: saved.attempted === true,
      ledger:
        typeof saved.ledger?.ownerId === "string" &&
        typeof saved.ledger?.currency === "string"
          ? { ownerId: saved.ledger.ownerId, currency: saved.ledger.currency }
          : undefined,
    };
  } catch {
    return fresh;
  }
}
function withKey(draft: Draft) {
  return draft.operationKey
    ? draft
    : { ...draft, operationKey: crypto.randomUUID() };
}
function meaningful(draft: Draft) {
  return Boolean(
    draft.amount ||
      draft.description ||
      draft.items.length ||
      draft.transcript ||
      draft.attempted,
  );
}

function AddContent() {
  const { userId, loading } = useStore();
  const { isRTL: ar } = useTranslation();
  const params = useSearchParams();
  const requested = params.get("category");
  const category = requested === "Sadqa" ? requested : "";
  const mode = params.get("mode");
  const initialMode = category
    ? "manual"
    : mode === "manual" || mode === "voice"
      ? mode
      : undefined;
  if (!userId)
    return (
      <main className="page page-narrow">
        <PageHeading title={ar ? "سجّل مصروف" : "Add an expense"} />
        <p role="status" className="muted">
          {loading
            ? ar
              ? "بنفتح الدفتر…"
              : "Opening your ledger…"
            : ar
              ? "سجّل الدخول علشان تفتح مسوداتك."
              : "Sign in to open your drafts."}
        </p>
      </main>
    );
  return (
    <EntryEditor
      key={[userId, category, initialMode].join("/")}
      owner={userId}
      initialCategory={category}
      initialMode={initialMode}
    />
  );
}
export default function AddPage() {
  return (
    <Suspense
      fallback={
        <main className="page page-narrow">
          <LoadingRows />
        </main>
      }
    >
      <AddContent />
    </Suspense>
  );
}

function EntryEditor({
  owner,
  initialCategory,
  initialMode,
}: {
  owner: string;
  initialCategory: string;
  initialMode?: Mode;
}) {
  const { overview, mutate, error: accountError, refresh } = useStore();
  const { isRTL: ar, language } = useTranslation();
  const w = (en: string, arabic: string) => (ar ? arabic : en);
  const allowed = overview?.categories
    .filter((c) => !c.archived)
    .map((c) => c.name) || [...DEFAULT_CATEGORIES];
  const currency = overview?.currency || "";
  const [initialSlot] = useState(() => {
    const first = openDeviceDraft(owner);
    if ((initialCategory || initialMode) && first.raw) {
      const existing = readDraft(first.raw, "");
      if (
        meaningful(existing) &&
        ((initialCategory && existing.category !== initialCategory) ||
          (initialMode && existing.mode !== initialMode))
      ) {
        return openDeviceDraft(
          owner,
          "masareef:draft:" + owner + ":" + crypto.randomUUID(),
        );
      }
    }
    return first;
  });
  const slot = useRef(initialSlot);
  const [otherDrafts, setOtherDrafts] = useState(() =>
    listDeviceDrafts(owner, initialSlot.key),
  );
  const [draft, setDraft] = useState<Draft>(() => {
    const existing = readDraft(initialSlot.raw, initialCategory);
    return initialMode && !meaningful(existing)
      ? {
          ...existing,
          mode: initialMode,
          category: initialCategory || existing.category,
        }
      : existing;
  });
  const [stage, setStage] = useState<Stage>("idle");
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<Message | null>(null);
  const [saved, setSaved] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef<AbortController | null>(null);
  const deviceRun = useRef(0);
  const startedAt = useRef(0);
  const lock = useRef(false);
  const starting = useRef(false);
  const stillHere = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    stillHere.current = true;
    const generation = deviceRun;
    const syncNetwork = () => setOnline(navigator.onLine);
    const syncDrafts = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith("masareef:draft:" + owner)) {
        setOtherDrafts(listDeviceDrafts(owner, slot.current.key));
      }
    };
    syncNetwork();
    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);
    window.addEventListener("storage", syncDrafts);
    return () => {
      stillHere.current = false;
      generation.current++;
      request.current?.abort();
      const active = recorder.current;
      if (active) {
        active.onstop = null;
        active.ondataavailable = null;
        if (active.state !== "inactive") active.stop();
      }
      stream.current?.getTracks().forEach((track) => track.stop());
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
      window.removeEventListener("storage", syncDrafts);
    };
  }, [owner]);

  function persist(next: Draft) {
    const nextDraft = meaningful(next) ? withKey(next) : next;
    try {
      slot.current = writeDeviceDraft(
        owner,
        slot.current,
        meaningful(nextDraft) ? JSON.stringify(nextDraft) : null,
      );
      setOtherDrafts(listDeviceDrafts(owner, slot.current.key));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
    setDraft(nextDraft);
  }
  function selectDraft(key: string) {
    slot.current = openDeviceDraft(owner, key);
    setDraft(readDraft(slot.current.raw, initialCategory));
    setOtherDrafts(listDeviceDrafts(owner, key));
    setError(null);
    setSaved(0);
    setConfirmDiscard(false);
  }
  function change(patch: Partial<Draft>) {
    setSaved(0);
    setError(null);
    persist({
      ...draft,
      ...patch,
      attempted: false,
      operationKey: "",
      ledger: undefined,
    });
  }
  function cancelRecording() {
    deviceRun.current++;
    starting.current = false;
    request.current?.abort();
    const active = recorder.current;
    if (active) {
      active.onstop = null;
      active.ondataavailable = null;
      if (active.state !== "inactive") active.stop();
    }
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
    setStage("idle");
  }
  useEffect(() => {
    if (stage !== "recording") return;
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 60 && recorder.current?.state === "recording")
        recorder.current.stop();
    }, 300);
    return () => clearInterval(timer);
  }, [stage]);

  async function extract(
    text: string,
    base: Draft,
    controller: AbortController,
  ) {
    setStage("extracting");
    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        currency,
        language: language === "ar-eg" ? "ar" : "en",
        date: cairoDate(),
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw await failure(response);
    const result = await response.json();
    if (controller.signal.aborted || !stillHere.current) return;
    const fallbackCategory = allowed.includes("Not Settled")
      ? "Not Settled"
      : (allowed[0] ?? "");
    const items: DraftItem[] = Array.isArray(result.Items) ? result.Items : [];
    const rows = items.map((item) => ({
      amount:
        typeof item.Amount === "number" && item.Amount > 0
          ? String(item.Amount)
          : "",
      description:
        typeof item.Description === "string" ? item.Description : text,
      category: allowed.includes(item.Category || "")
        ? item.Category!
        : fallbackCategory,
      date: item.DateNeedsReview
        ? ""
        : typeof item.Date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.Date)
          ? item.Date
          : cairoDate(),
    }));
    persist({
      ...base,
      mode: "voice",
      items: rows.length
        ? rows
        : [
            {
              amount: "",
              description: text,
              category: fallbackCategory,
              date: cairoDate(),
            },
          ],
      transcript: text,
      operationKey: "",
      attempted: false,
    });
    setStage("idle");
  }

  async function failure(response: Response): Promise<Message> {
    const payload = await response.json().catch(() => ({}));
    if (payload.code === "missing_key")
      return {
        keyNeeded: true,
        text: w(
          "Connect a voice provider in Account, or type this expense.",
          "اربط خدمة الصوت من حسابك، أو اكتب المصروف.",
        ),
      };
    if (response.status === 401)
      return {
        text: w(
          "Your session expired. Sign in again to process voice notes.",
          "انتهت جلستك. سجّل دخولك تاني علشان تكمل.",
        ),
      };
    if (response.status === 415)
      return {
        text: w(
          "That recording format is unsupported on this device. Try typing.",
          "صيغة التسجيل مش مدعومة على الجهاز ده. جرّب الكتابة.",
        ),
      };
    if (response.status === 422 && payload.code === "no_expense")
      return {
        text: w(
          "No expense was detected in that note. Edit the transcript or type it manually.",
          "ملقيناش مصروف واضح في التسجيل. عدّل النص أو اكتب المصروف.",
        ),
      };
    if (response.status === 400)
      return {
        text: w(
          "Enter a clearer note before extracting.",
          "اكتب أو سجّل ملاحظة أوضح قبل الاستخراج.",
        ),
      };
    if (response.status === 413)
      return {
        text: w(
          "That recording is too large. Try a shorter note.",
          "التسجيل كبير. جرّب تسجيل أقصر.",
        ),
      };
    if (response.status === 429)
      return {
        text: w(
          "Too many requests. Give it a moment and try again.",
          "في طلبات كتير. استنى شوية وجرّب تاني.",
        ),
      };
    return {
      text: w(
        "Voice processing is unavailable. You can retry or type the expense.",
        "معالجة الصوت مش متاحة. تقدر تجرّب تاني أو تكتب المصروف.",
      ),
    };
  }
  function handleVoiceError(reason: unknown, controller: AbortController) {
    if (!stillHere.current || controller.signal.aborted) return;
    const message =
      reason && typeof reason === "object" && "text" in reason
        ? (reason as Message)
        : {
            text: w(
              "Could not connect. Your draft is still here.",
              "مقدرناش نتصل. المسودة لسه موجودة.",
            ),
          };
    setError(message);
    setStage("idle");
  }
  async function processClip(blob: Blob, name: string) {
    if (!stillHere.current) return;
    if (!blob.size || blob.size > 4_000_000) {
      setError({
        text: w(
          "Use a shorter recording or type the expense.",
          "جرّب تسجيل أقصر أو اكتب المصروف.",
        ),
      });
      setStage("idle");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setStage("transcribing");
    try {
      const body = new FormData();
      body.set("file", blob, name);
      body.set("language", "auto");
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if (!response.ok) throw await failure(response);
      const { text } = await response.json();
      if (controller.signal.aborted || !stillHere.current) return;
      if (typeof text !== "string" || !text.trim())
        throw {
          text: w(
            "We could not hear an expense. Try again or type it.",
            "مسمعناش مصروف واضح. جرّب تاني أو اكتبه.",
          ),
        };
      const base = {
        ...draft,
        transcript: text,
        items: [],
        mode: "voice" as const,
        operationKey: "",
        attempted: false,
      };
      persist(base);
      await extract(text, base, controller);
    } catch (reason) {
      handleVoiceError(reason, controller);
    }
  }
  async function record() {
    if (
      starting.current ||
      stage !== "idle" ||
      recorder.current?.state === "recording"
    )
      return;
    setSaved(0);
    setError(null);
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError({
        text: w(
          "This browser cannot record audio. Use Type to enter the expense.",
          "المتصفح مش بيدعم التسجيل. اختار كتابة وسجّل المصروف.",
        ),
      });
      return;
    }
    starting.current = true;
    const run = ++deviceRun.current;
    setStage("permission");
    let granted: MediaStream | null = null;
    try {
      granted = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!stillHere.current || run !== deviceRun.current) {
        granted.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = granted;
      const mime = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        "audio/webm",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      let active: MediaRecorder;
      try {
        active = new MediaRecorder(
          granted,
          mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined,
        );
      } catch {
        active = new MediaRecorder(granted);
      }
      const parts: Blob[] = [];
      let size = 0;
      active.ondataavailable = (e) => {
        if (e.data.size) {
          parts.push(e.data);
          size += e.data.size;
        }
        if (size >= 3_800_000 && active.state === "recording") active.stop();
      };
      active.onstop = () => {
        granted?.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        stream.current = null;
        if (!stillHere.current || run !== deviceRun.current) return;
        const type = active.mimeType || mime || parts[0]?.type || "audio/webm";
        void processClip(
          new Blob(parts, { type }),
          "expense." +
            (type.includes("mp4")
              ? "mp4"
              : type.includes("ogg")
                ? "ogg"
                : "webm"),
        );
      };
      active.onerror = () => {
        if (!stillHere.current) return;
        cancelRecording();
        setError({
          text: w(
            "Recording stopped. Try again or type the expense.",
            "التسجيل وقف. جرّب تاني أو اكتب المصروف.",
          ),
        });
      };
      recorder.current = active;
      if ((active.mimeType || mime || "").includes("mp4")) active.start();
      else active.start(350);
      startedAt.current = Date.now();
      setSeconds(0);
      setStage("recording");
    } catch (err) {
      granted?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      recorder.current = null;
      if (stillHere.current && run === deviceRun.current) {
        const denied =
          err instanceof DOMException &&
          (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
        setError({
          text: denied
            ? w(
                "Microphone permission was denied. Allow access or use Type.",
                "إذن المايك مرفوض. اسمح بالمايك أو اختار كتابة.",
              )
            : w(
                "Microphone unavailable on this device. Use Type instead.",
                "المايك مش متاح على الجهاز ده. اختار كتابة.",
              ),
        });
        setStage("idle");
      }
    } finally {
      if (run === deviceRun.current) starting.current = false;
    }
  }
  async function retryText() {
    if (stage !== "idle") return;
    const clean = draft.transcript.trim();
    if (!clean) {
      setError({
        text: w(
          "Enter a note before extracting.",
          "اكتب ملاحظة الأول قبل استخراج المصاريف.",
        ),
      });
      return;
    }
    setError(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      await extract(clean, draft, controller);
    } catch (reason) {
      handleVoiceError(reason, controller);
    }
  }
  function switchMode(mode: Mode) {
    if (draft.attempted || busy || stage !== "idle") return;
    change({ mode });
  }
  const wrongLedger =
    draft.attempted &&
    !!currency &&
    (!draft.ledger ||
      draft.ledger.ownerId !== owner ||
      draft.ledger.currency !== currency);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current || wrongLedger || !formRef.current?.reportValidity())
      return;
    const rows = draft.mode === "manual" ? [draft] : draft.items;
    if (
      !rows.length ||
      rows.some(
        (row) =>
          !row.description.trim() ||
          !row.category ||
          !(Number(row.amount) > 0) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.date),
      )
    ) {
      setError({
        text: w(
          "Enter an amount, a description, a category and a valid date for every expense.",
          "اكتب المبلغ والوصف والفئة وتاريخ صحيح لكل مصروف.",
        ),
      });
      return;
    }
    if (!currency && navigator.onLine) {
      setError({
        text: w(
          "Wait for your account currency to load before saving.",
          "استنى لحد ما عملة الدفتر تتحمّل قبل الحفظ.",
        ),
      });
      return;
    }
    if (!navigator.onLine) {
      setError({
        text: w(
          "Reconnect to save. The draft stays on this device.",
          "اتصل بالإنترنت علشان تحفظ. المسودة موجودة على الجهاز.",
        ),
      });
      return;
    }
    const unavailable = rows.find((row) => !allowed.includes(row.category));
    if (!draft.attempted && unavailable) {
      setError({
        text: w(
          "The category “" +
            unavailable.category +
            "” was archived. Choose an active category before saving.",
          "الفئة «" +
            unavailable.category +
            "» اتأرشفت. اختار فئة متاحة قبل الحفظ.",
        ),
      });
      return;
    }
    const ledger =
      draft.attempted && draft.ledger
        ? draft.ledger
        : { ownerId: owner, currency };
    const submitting = { ...withKey(draft), attempted: true, ledger };
    persist(submitting);
    lock.current = true;
    setBusy(true);
    setError(null);
    const data = rows.map((row) => ({
      amount: Number(row.amount),
      date: row.date,
      description: row.description.trim(),
      category: row.category,
    }));
    try {
      await mutate((context) => {
        if (
          context.ownerId !== ledger.ownerId ||
          context.currency !== ledger.currency
        ) {
          throw new Error("The ledger changed");
        }
        return data.length === 1
          ? createTransaction(data[0], submitting.operationKey, ledger).then(
              () => undefined,
            )
          : bulkCreateTransactions(data, submitting.operationKey, ledger).then(
              () => undefined,
            );
      });
      if (stillHere.current) {
        const otherMode =
          submitting.mode === "voice" &&
          (submitting.amount || submitting.description)
            ? {
                ...submitting,
                mode: "manual" as const,
                items: [],
                transcript: "",
                attempted: false,
                operationKey: "",
                ledger: undefined,
              }
            : submitting.mode === "manual" &&
                (submitting.items.length || submitting.transcript)
              ? {
                  ...blankDraft(),
                  mode: "voice" as const,
                  items: submitting.items,
                  transcript: submitting.transcript,
                }
              : { ...blankDraft(), mode: submitting.mode };
        persist(otherMode);
        setSaved(data.length);
        setConfirmDiscard(false);
      }
    } catch (err) {
      if (stillHere.current) {
        const deterministic =
          err instanceof Error &&
          /The ledger changed|available category|Unsupported precision|Confirm your ledger currency|account or currency changed/i.test(
            err.message,
          );
        if (deterministic) {
          persist({
            ...submitting,
            attempted: false,
            operationKey: "",
            ledger: undefined,
          });
          setError({ text: err.message });
        } else {
          setError({
            text: w(
              "Save could not be confirmed. Retry this same entry, or check your ledger.",
              "مقدرناش نأكد الحفظ. جرّب نفس العملية تاني أو راجع الدفتر.",
            ),
          });
        }
      }
    } finally {
      if (stillHere.current) setBusy(false);
      lock.current = false;
    }
  }
  const frozen = busy || draft.attempted;
  const note = w(
    "Your manual draft stays on this device until you save.",
    "المسودة بتفضل على الجهاز لحد ما تحفظها.",
  );
  const voiceReady = draft.mode === "voice" && draft.items.length > 0;
  return (
    <main className="page page-narrow">
      <PageHeading title={w("Add an expense", "سجّل مصروف")} />
      <div className="stack">
        {otherDrafts.length > 0 && (
          <details className="other-drafts">
            <summary>
              {w("Other drafts on this device", "مسودات تانية على الجهاز")} (
              {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                otherDrafts.length,
              )}
              )
            </summary>
            <ul>
              {otherDrafts.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="text-link"
                    disabled={busy || stage !== "idle" || storageFailed}
                    onClick={() => selectDraft(item.key)}
                  >
                    <bdi>
                      {item.description ||
                        (item.voice
                          ? w("Voice note", "تسجيل صوتي")
                          : w("Expense", "مصروف"))}
                    </bdi>
                    {item.date && " · " + displayDate(item.date, ar)}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {overview && !overview.currencyLocked && (
          <div className="row">
            <span className="muted">
              {w("Ledger currency", "عملة الدفتر")} ·{" "}
              <bdi>{overview.currency}</bdi>
            </span>
            <Link className="text-link" href="/settings#currency">
              {w("Change", "تغيير")}
            </Link>
          </div>
        )}
        <div
          className="mode-tabs"
          role="group"
          aria-label={w("Entry method", "طريقة التسجيل")}
        >
          <button
            type="button"
            disabled={frozen || stage !== "idle"}
            aria-pressed={draft.mode === "voice"}
            onClick={() => switchMode("voice")}
          >
            <Icon name="mic" size={17} />
            {w("Voice", "صوت")}
          </button>
          <button
            type="button"
            disabled={frozen || stage !== "idle"}
            aria-pressed={draft.mode === "manual"}
            onClick={() => switchMode("manual")}
          >
            <Icon name="type" size={17} />
            {w("Type", "كتابة")}
          </button>
        </div>
        {accountError && !overview && online && (
          <SyncError retry={() => void refresh()} />
        )}
        {!online && (
          <p className="notice" role="status">
            {w(
              "Offline. You can keep writing and save after reconnecting.",
              "أنت من غير إنترنت. كمل كتابة واحفظ بعد ما الاتصال يرجع.",
            )}
          </p>
        )}
        {storageFailed && (
          <p className="error-message" role="alert">
            {w(
              "Device storage is unavailable. Keep this page open until the entry is saved.",
              "تخزين الجهاز مش متاح. خليك في الصفحة لحد ما المصروف يتحفظ.",
            )}
          </p>
        )}
        {saved > 0 && (
          <p className="notice" role="status">
            {w("Saved to your ledger.", "اتحفظ في الدفتر.")}{" "}
            <Link className="text-link" href="/history">
              {w("Open ledger", "افتح الدفتر")}
            </Link>
          </p>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error.text}{" "}
            {error.keyNeeded && (
              <Link className="text-link" href="/settings#voice">
                {w("Account settings", "إعدادات الحساب")}
              </Link>
            )}
          </p>
        )}
        {draft.mode === "voice" && !voiceReady && (
          <section className="ledger-sheet">
            <h2 className="balance-caption">{w("Voice note", "تسجيل صوتي")}</h2>
            <div className="record-area">
              {stage === "idle" && !draft.transcript && (
                <>
                  <button
                    type="button"
                    className="record-action"
                    disabled={!online || !currency}
                    onClick={record}
                  >
                    <span className="record-disc">
                      <Icon name="mic" size={25} />
                    </span>
                    {w("Start recording", "ابدأ التسجيل")}
                  </button>
                  <p className="muted">
                    {w(
                      "For example, “Fifty pounds for lunch and twenty for the bus.”",
                      "مثلاً «خمسين جنيه غدا وعشرين جنيه مواصلات»",
                    )}
                  </p>
                </>
              )}
              {stage === "permission" && (
                <>
                  <p role="status">
                    {w(
                      "Waiting for microphone permission…",
                      "بنستنى إذن المايك…",
                    )}
                  </p>
                  <button className="btn btn-subtle" onClick={cancelRecording}>
                    {w("Cancel", "إلغاء")}
                  </button>
                </>
              )}
              {stage === "recording" && (
                <>
                  <button
                    type="button"
                    className="record-action live"
                    onClick={() =>
                      recorder.current?.state === "recording" &&
                      recorder.current.stop()
                    }
                  >
                    <span className="record-disc">
                      <Icon name="stop" size={23} />
                    </span>
                    {w("Stop recording", "إيقاف التسجيل")}
                  </button>
                  <p className="muted badge badge-muted" role="timer">
                    <bdi>
                      {ar
                        ? `${new Intl.NumberFormat("ar-EG").format(0)}:${new Intl.NumberFormat("ar-EG", { minimumIntegerDigits: 2 }).format(seconds)} / ${new Intl.NumberFormat("ar-EG").format(1)}:${new Intl.NumberFormat("ar-EG", { minimumIntegerDigits: 2 }).format(0)}`
                        : `0:${String(seconds).padStart(2, "0")} / 1:00`}
                    </bdi>
                  </p>
                  <button
                    className="text-link"
                    type="button"
                    onClick={cancelRecording}
                  >
                    {w("Discard recording", "إلغاء التسجيل")}
                  </button>
                </>
              )}
              {(stage === "transcribing" || stage === "extracting") && (
                <>
                  <p role="status">
                    {stage === "transcribing"
                      ? w("Transcribing your note…", "بنحوّل صوتك لنص…")
                      : w("Preparing your expenses…", "بنجهّز المصاريف…")}
                  </p>
                  <button
                    className="btn btn-subtle"
                    type="button"
                    onClick={cancelRecording}
                  >
                    {w("Cancel", "إلغاء")}
                  </button>
                </>
              )}
              {stage === "idle" && draft.transcript && (
                <>
                  <label className="field">
                    {w("Transcript", "نص التسجيل")}
                    <textarea
                      rows={3}
                      dir="auto"
                      value={draft.transcript}
                      onChange={(e) => change({ transcript: e.target.value })}
                    />
                  </label>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!online || !currency}
                      onClick={retryText}
                    >
                      {w("Review expenses", "مراجعة المصاريف")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-subtle"
                      onClick={() => change({ transcript: "", items: [] })}
                    >
                      {w("Discard note", "إلغاء التسجيل")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        )}
        {(draft.mode === "manual" || voiceReady) && (
          <form
            ref={formRef}
            className="ledger-sheet stack"
            onSubmit={save}
            aria-busy={busy}
          >
            <h2 className="balance-caption">
              {voiceReady
                ? w("Review expenses", "راجع المصاريف")
                : w("Expense details", "تفاصيل المصروف")}
            </h2>
            <fieldset disabled={frozen} className="stack">
              {voiceReady ? (
                draft.items.map((item, i) => (
                  <fieldset key={i} className="draft-item">
                    <legend>
                      {w("Expense", "مصروف")}{" "}
                      {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(i + 1)}
                    </legend>
                    <ExpenseFields
                      value={item}
                      currency={currency}
                      options={allowed}
                      onChange={(value) =>
                        change({
                          items: draft.items.map((row, index) =>
                            index === i ? value : row,
                          ),
                        })
                      }
                    />
                    {!item.date && (
                      <p className="muted">
                        {w("Confirm the date for this expense.", "أكّد تاريخ المصروف ده.")}
                      </p>
                    )}
                    <button
                      type="button"
                      className="text-link"
                      onClick={() =>
                        change({
                          items: draft.items.filter((_, index) => i !== index),
                        })
                      }
                    >
                      {w("Remove this item", "حذف البند ده")}
                    </button>
                  </fieldset>
                ))
              ) : (
                <ExpenseFields
                  value={draft}
                  currency={currency}
                  options={allowed}
                  onChange={change}
                />
              )}
            </fieldset>
            {draft.attempted && !busy && (
              <p className="muted">
                {wrongLedger
                  ? w(
                      "The original account or currency could not be verified. Check the ledger before discarding this draft.",
                      "مقدرناش نأكد الحساب أو العملة الأصلية. راجع الدفتر قبل ما تحذف المسودة.",
                    )
                  : w(
                      "Retry uses the original save reference.",
                      "إعادة المحاولة بتستخدم نفس رقم الحفظ.",
                    )}{" "}
                <Link className="text-link" href="/history">
                  {w("Check ledger", "راجع الدفتر")}
                </Link>
              </p>
            )}
            <div className="draft-bar">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !online || !currency || wrongLedger}
              >
                <Icon name="check" size={17} />
                {busy
                  ? w("Saving…", "بنحفظ…")
                  : draft.attempted
                    ? w("Retry save", "حاول الحفظ تاني")
                    : voiceReady && draft.items.length > 1
                      ? w("Save all expenses", "احفظ كل المصاريف")
                      : w("Save expense", "احفظ المصروف")}
              </button>
              {meaningful(draft) && (
                <button
                  type="button"
                  disabled={busy}
                  className="text-link"
                  onClick={() => setConfirmDiscard(true)}
                >
                  {w("Discard draft", "حذف المسودة")}
                </button>
              )}
            </div>
            {confirmDiscard && (
              <div className="notice">
                <p>
                  {w(
                    "Discard this device’s draft? Check your ledger first if a save was interrupted.",
                    "تحذف المسودة من الجهاز؟ راجع الدفتر الأول لو الحفظ اتقطع.",
                  )}
                </p>
                <div className="row">
                  <button
                    className="btn btn-subtle"
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                  >
                    {w("Keep draft", "خلي المسودة")}
                  </button>
                  <button
                    className="btn btn-danger"
                    type="button"
                    onClick={() => {
                      persist({ ...blankDraft(), mode: draft.mode });
                      setConfirmDiscard(false);
                      setError(null);
                    }}
                  >
                    {w("Discard", "حذف")}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}
        {draft.mode === "manual" && !storageFailed && (
          <small className="muted">{note}</small>
        )}
      </div>
    </main>
  );
}
