"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import {
  bulkCreateTransactions,
  createTransaction,
  getFrequentMerchants,
} from "@/lib/actions";
import { saveAccountSettings } from "@/lib/account-actions";
import { cairoDate } from "@/lib/finance";
import { enqueueOfflineEntries } from "@/lib/offline-cache";
import {
  listDeviceDrafts,
  openDeviceDraft,
  writeDeviceDraft,
} from "@/lib/device-draft";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { evaluateMathExpression } from "@/lib/math-input";
import { useStore } from "@/lib/store";
import { DEFAULT_CATEGORIES, type ExpenseDraft } from "@/lib/types";
import {
  categoryLabel,
  displayDate,
  Icon,
  PageHeading,
} from "@/components/ui/Daftar";
import {
  ExpenseFields,
  type ExpenseFieldsValue,
} from "@/components/ui/ExpenseFields";
import { LoadingRows, SyncError } from "@/components/ui/LedgerViews";

type Mode = "manual" | "voice";
type EntryType = "expense" | "receipt" | "refund";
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
  Kind?: "expense" | "receipt" | "refund";
};

function normalizeEntryType(value: unknown): EntryType {
  return value === "receipt" || value === "refund" ? value : "expense";
}

async function prepareImageForUpload(file: File): Promise<Blob> {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return file;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image load failed"));
      el.src = objectUrl;
    });
    const maxDim = 1600;
    const needsResize = img.width > maxDim || img.height > maxDim;
    const needsCompress = file.size > 2 * 1024 * 1024;
    if (!needsResize && !needsCompress) return file;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    );
    return blob && blob.size > 0 ? blob : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function blankDraft(category = ""): Draft {
  return {
    amount: "",
    description: "",
    category,
    date: cairoDate(),
    kind: "expense",
    notes: "",
    originalAmount: "",
    originalCurrency: "",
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
    const fields = (row: Partial<ExpenseFieldsValue>): ExpenseFieldsValue => ({
      amount: typeof row.amount === "string" ? row.amount : "",
      description: typeof row.description === "string" ? row.description : "",
      category: typeof row.category === "string" ? row.category : category,
      kind: normalizeEntryType(row.kind),
      notes: typeof row.notes === "string" ? row.notes : "",
      walletId: typeof row.walletId === "string" ? row.walletId : undefined,
      originalAmount:
        typeof row.originalAmount === "string" ? row.originalAmount : "",
      originalCurrency:
        typeof row.originalCurrency === "string" ? row.originalCurrency : "",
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
      draft.notes ||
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
  const activeWallets =
    overview?.wallets?.filter((w) => !w.archived) ?? [];
  const defaultWalletId =
    activeWallets.find((w) => w.isDefault)?.id ?? "";
  const optionsForKind = (entryKind: EntryType) =>
    entryKind === "receipt"
      ? ["Bank income", ...allowed.filter((c) => c !== "Bank income")]
      : allowed;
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
  const [userToggledMode, setUserToggledMode] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<Message | null>(null);
  const [keyWarning, setKeyWarning] = useState(false);
  const [saved, setSaved] = useState(0);
  const [queuedNotice, setQueuedNotice] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [quickText, setQuickText] = useState("");
  const [merchants, setMerchants] = useState<
    Array<{ description: string; category: string }>
  >([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const deviceRun = useRef(0);
  const startedAt = useRef(0);
  const lock = useRef(false);
  const starting = useRef(false);
  const stillHere = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);

  const effectiveMode: Mode =
    !initialMode &&
    !meaningful(draft) &&
    !userToggledMode &&
    overview?.preferredAddMode
      ? overview.preferredAddMode
      : draft.mode;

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
    void getFrequentMerchants(owner)
      .then((rows) => {
        if (stillHere.current) setMerchants(rows);
      })
      .catch(() => {});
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
    setQueuedNotice(false);
    setError(null);
    persist({
      ...draft,
      mode: effectiveMode,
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
    if (result?.warning === "personal_key_auth_failed") setKeyWarning(true);
    const fallbackCategory = allowed.includes("Not Settled")
      ? "Not Settled"
      : (allowed[0] ?? "");
    const items: DraftItem[] = Array.isArray(result.Items) ? result.Items : [];
    const rows: ExpenseFieldsValue[] = items.map((item) => {
      const itemKind = normalizeEntryType(item.Kind);
      const validCats = optionsForKind(itemKind);
      return {
        amount:
          typeof item.Amount === "number" && item.Amount > 0
            ? String(item.Amount)
            : "",
        description:
          typeof item.Description === "string" ? item.Description : text,
        category: validCats.includes(item.Category || "")
          ? item.Category!
          : fallbackCategory,
        kind: itemKind,
        notes: "",
        date: item.DateNeedsReview
          ? ""
          : typeof item.Date === "string" &&
              /^\d{4}-\d{2}-\d{2}$/.test(item.Date)
            ? item.Date
            : cairoDate(),
      };
    });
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
              kind: "expense",
              notes: "",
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
    setKeyWarning(false);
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
      const result = await response.json();
      if (controller.signal.aborted || !stillHere.current) return;
      if (result?.warning === "personal_key_auth_failed") setKeyWarning(true);
      const text = result?.text;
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
    setKeyWarning(false);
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
          (err.name === "NotAllowedError" ||
            err.name === "PermissionDeniedError");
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
    setKeyWarning(false);
    const controller = new AbortController();
    request.current = controller;
    try {
      await extract(clean, draft, controller);
    } catch (reason) {
      handleVoiceError(reason, controller);
    }
  }
  async function extractQuickText() {
    if (stage !== "idle" || busy) return;
    const clean = quickText.trim();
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
    setQueuedNotice(false);
    setKeyWarning(false);
    const controller = new AbortController();
    request.current = controller;
    try {
      await extract(clean, { ...draft, mode: "voice" }, controller);
      if (stillHere.current) setQuickText("");
    } catch (reason) {
      handleVoiceError(reason, controller);
    }
  }
  async function scanImage(file: File) {
    if (stage !== "idle" || busy) return;
    setError(null);
    setSaved(0);
    setQueuedNotice(false);
    setKeyWarning(false);
    const controller = new AbortController();
    request.current = controller;
    setStage("extracting");
    try {
      const prepared = await prepareImageForUpload(file);
      if (prepared.size > 5 * 1024 * 1024) {
        throw {
          text: w(
            "This image is too large. Choose an image up to 5 MB.",
            "الصورة كبيرة. اختار صورة حجمها لحد ٥ ميجابايت.",
          ),
        };
      }
      const body = new FormData();
      body.set("file", prepared, file.name || "receipt.jpg");
      body.set("language", language === "ar-eg" ? "ar" : "en");
      body.set("date", cairoDate());
      const response = await fetch("/api/extract-image", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (payload.code === "missing_key") {
          throw {
            keyNeeded: true,
            text: w(
              "Configure a Gemini key in Account to scan receipts, or type the expense.",
              "اضبط مفتاح Gemini في حسابك لمسح الإيصالات، أو اكتب المصروف.",
            ),
          };
        }
        if (payload.code === "image_size" || response.status === 413) {
          throw {
            text: w(
              "This image is too large. Choose an image up to 5 MB.",
              "الصورة كبيرة. اختار صورة حجمها لحد ٥ ميجابايت.",
            ),
          };
        }
        if (payload.code === "image_format" || response.status === 415) {
          throw {
            text: w(
              "Choose a JPEG, PNG or WebP image.",
              "اختار صورة بصيغة JPEG أو PNG أو WebP.",
            ),
          };
        }
        if (payload.code === "no_expense" || response.status === 422) {
          throw {
            text: w(
              "No transaction was detected in that image.",
              "ملقيناش معاملة واضحة في الصورة دي.",
            ),
          };
        }
        throw await failure(response);
      }
      const result = await response.json();
      if (controller.signal.aborted || !stillHere.current) return;
      if (result?.warning === "personal_key_auth_failed") setKeyWarning(true);
      const fallbackCategory = allowed.includes("Not Settled")
        ? "Not Settled"
        : (allowed[0] ?? "");
      const items: DraftItem[] = Array.isArray(result.Items)
        ? result.Items
        : [];
      const rows: ExpenseFieldsValue[] = items.map((item) => {
        const itemKind = normalizeEntryType(item.Kind);
        const validCats = optionsForKind(itemKind);
        return {
          amount:
            typeof item.Amount === "number" && item.Amount > 0
              ? String(item.Amount)
              : "",
          description:
            typeof item.Description === "string" ? item.Description : "",
          category: validCats.includes(item.Category || "")
            ? item.Category!
            : fallbackCategory,
          kind: itemKind,
          notes: "",
          walletId: defaultWalletId,
          originalAmount: "",
          originalCurrency: "",
          date: item.DateNeedsReview
            ? ""
            : typeof item.Date === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(item.Date)
              ? item.Date
              : cairoDate(),
        };
      });
      persist({
        ...draft,
        mode: "voice",
        items: rows.length
          ? rows
          : [
              {
                amount: "",
                description: "",
                category: fallbackCategory,
                kind: "expense",
                notes: "",
                walletId: defaultWalletId,
                originalAmount: "",
                originalCurrency: "",
                date: cairoDate(),
              },
            ],
        transcript: "",
        operationKey: "",
        attempted: false,
      });
      setStage("idle");
    } catch (reason) {
      handleVoiceError(reason, controller);
    }
  }
  function switchMode(mode: Mode) {
    if (draft.attempted || busy || stage !== "idle") return;
    setUserToggledMode(true);
    change({ mode });
    void saveAccountSettings(
      { preferredAddMode: mode },
      overview ? { ownerId: owner, currency: overview.currency } : undefined,
    ).catch(() => {});
  }
  const wrongLedger =
    draft.attempted &&
    !!currency &&
    (!draft.ledger ||
      draft.ledger.ownerId !== owner ||
      draft.ledger.currency !== currency);

  function validateDraftRows() {
    const rows = effectiveMode === "manual" ? [draft] : draft.items;
    const evaluatedRows = rows.map((row) => {
      const rawOrigAmt = row.originalAmount?.trim() ?? "";
      const rawOrigCur = row.originalCurrency?.trim() ?? "";
      const origAmt = rawOrigAmt ? evaluateMathExpression(rawOrigAmt) : null;
      return {
        ...row,
        resolvedAmount: evaluateMathExpression(row.amount),
        resolvedWalletId:
          row.walletId !== undefined ? row.walletId : defaultWalletId,
        rawOrigAmt,
        rawOrigCur,
        resolvedOrigAmt: origAmt,
      };
    });
    if (
      !evaluatedRows.length ||
      evaluatedRows.some(
        (row) =>
          !row.description.trim() ||
          !row.category ||
          row.resolvedAmount === null ||
          !(row.resolvedAmount > 0) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.date),
      )
    ) {
      setError({
        text: w(
          "Enter an amount, a description, a category and a valid date for every expense.",
          "اكتب المبلغ والوصف والفئة وتاريخ صحيح لكل مصروف.",
        ),
      });
      return null;
    }
    if (
      evaluatedRows.some(
        (row) =>
          (row.rawOrigAmt || row.rawOrigCur) &&
          (!row.rawOrigCur || row.resolvedOrigAmt === null),
      )
    ) {
      setError({
        text: w(
          "Enter both the original amount and original currency, or leave both empty.",
          "ادخل المبلغ الأصلي والعملة الأصلية معاً، أو سيب الاتنين فاضيين.",
        ),
      });
      return null;
    }
    const unavailable = evaluatedRows.find((row) => {
      const k = normalizeEntryType(row.kind);
      return (
        !(k === "receipt" && row.category === "Bank income") &&
        !allowed.includes(row.category)
      );
    });
    if (!draft.attempted && unavailable) {
      const label = categoryLabel(unavailable.category, ar);
      setError({
        text: w(
          "The category “" +
            label +
            "” was archived. Choose an active category before saving.",
          "الفئة «" +
            label +
            "» اتأرشفت. اختار فئة متاحة قبل الحفظ.",
        ),
      });
      return null;
    }
    return evaluatedRows;
  }

  async function queueOffline() {
    if (lock.current || busy || !formRef.current?.reportValidity()) return;
    if (!currency) {
      setError({
        text: w(
          "Wait for your account currency to load before queuing.",
          "استنى لحد ما عملة الدفتر تتحمّل قبل الإضافة لقائمة الانتظار.",
        ),
      });
      return;
    }
    const evaluatedRows = validateDraftRows();
    if (!evaluatedRows) return;
    const data: ExpenseDraft[] = evaluatedRows.map((row) => ({
      amount: row.resolvedAmount!,
      date: row.date,
      description: row.description.trim(),
      category: row.category,
      kind: normalizeEntryType(row.kind),
      notes: row.notes?.trim() ? row.notes.trim() : null,
      walletId: row.resolvedWalletId ? row.resolvedWalletId : null,
      originalAmount: row.resolvedOrigAmt ?? null,
      originalCurrency: row.rawOrigCur ? row.rawOrigCur : null,
    }));
    lock.current = true;
    setBusy(true);
    setError(null);
    setSaved(0);
    try {
      const key = withKey(draft).operationKey;
      await enqueueOfflineEntries(owner, currency, data, key);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("masareef:queue-updated"));
      }
      if (stillHere.current) {
        persist({ ...blankDraft(), mode: effectiveMode });
        setQueuedNotice(true);
        setConfirmDiscard(false);
      }
    } catch {
      if (stillHere.current) {
        setError({
          text: w(
            "Could not save to offline queue. Keep this draft open.",
            "مقدرناش نحفظ في قائمة الانتظار. سيب المسودة مفتوحة.",
          ),
        });
      }
    } finally {
      if (stillHere.current) setBusy(false);
      lock.current = false;
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current || wrongLedger || !formRef.current?.reportValidity())
      return;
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
    const evaluatedRows = validateDraftRows();
    if (!evaluatedRows) return;
    const ledger =
      draft.attempted && draft.ledger
        ? draft.ledger
        : { ownerId: owner, currency };
    const normalizedDraft: Draft =
      effectiveMode === "manual"
        ? {
            ...draft,
            mode: effectiveMode,
            amount: String(evaluatedRows[0].resolvedAmount!),
            walletId: evaluatedRows[0].resolvedWalletId,
          }
        : {
            ...draft,
            mode: effectiveMode,
            items: evaluatedRows.map((r) => ({
              amount: String(r.resolvedAmount!),
              description: r.description,
              category: r.category,
              date: r.date,
              kind: normalizeEntryType(r.kind),
              notes: r.notes ?? "",
              walletId: r.resolvedWalletId,
              originalAmount: r.rawOrigAmt,
              originalCurrency: r.rawOrigCur,
            })),
          };
    const submitting = {
      ...withKey(normalizedDraft),
      attempted: true,
      ledger,
    };
    persist(submitting);
    lock.current = true;
    setBusy(true);
    setError(null);
    setQueuedNotice(false);
    const data: ExpenseDraft[] = evaluatedRows.map((row) => ({
      amount: row.resolvedAmount!,
      date: row.date,
      description: row.description.trim(),
      category: row.category,
      kind: normalizeEntryType(row.kind),
      notes: row.notes?.trim() ? row.notes.trim() : null,
      walletId: row.resolvedWalletId ? row.resolvedWalletId : null,
      originalAmount: row.resolvedOrigAmt ?? null,
      originalCurrency: row.rawOrigCur ? row.rawOrigCur : null,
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
        const fallback = w(
          "Save could not be confirmed. Retry this same entry, or check your ledger.",
          "مقدرناش نأكد الحفظ. جرّب نفس العملية تاني أو راجع الدفتر.",
        );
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
          setError({
            text:
              err instanceof Error && err.message === "The ledger changed"
                ? w(
                    "Your ledger account or currency changed. Review the entry before saving.",
                    "حساب الدفتر أو العملة اتغيّروا. راجع العملية قبل الحفظ.",
                  )
                : localizeError(err, ar, fallback),
          });
        } else {
          setError({ text: fallback });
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
  const voiceReady = effectiveMode === "voice" && draft.items.length > 0;
  const activeKind: EntryType = voiceReady
    ? normalizeEntryType(draft.items[0]?.kind)
    : normalizeEntryType(draft.kind);
  const submitLabel = busy
    ? w("Saving…", "بنحفظ…")
    : draft.attempted
      ? w("Retry save", "حاول الحفظ تاني")
      : voiceReady && draft.items.length > 1
        ? w("Save all expenses", "احفظ كل المصاريف")
        : activeKind === "receipt"
          ? w("Save income", "احفظ الدخل")
          : activeKind === "refund"
            ? w("Save refund", "احفظ الاسترداد")
            : w("Save expense", "احفظ المصروف");

  const renderKindSelector = (
    current: EntryType,
    onSelect: (next: EntryType) => void,
    disabled = false,
  ) => (
    <div
      className="pill-row"
      role="group"
      aria-label={w("Entry type", "نوع المعاملة")}
    >
      {(
        [
          ["expense", w("Expense", "مصروف")],
          ["receipt", w("Income", "دخل")],
          ["refund", w("Refund", "استرداد")],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          className="pill-btn"
          disabled={disabled}
          aria-pressed={current === value}
          onClick={() => onSelect(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );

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
            aria-pressed={effectiveMode === "voice"}
            onClick={() => switchMode("voice")}
          >
            <Icon name="mic" size={17} />
            {w("Voice", "صوت")}
          </button>
          <button
            type="button"
            disabled={frozen || stage !== "idle"}
            aria-pressed={effectiveMode === "manual"}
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
        {keyWarning && (
          <p className="notice" role="status">
            {w(
              "Your personal API key failed authorization, so the shared server fallback was used.",
              "مفتاحك الشخصي فشل في التحقق، فتم استخدام المفتاح الاحتياطي مؤقتاً.",
            )}{" "}
            <Link className="text-link" href="/settings#voice">
              {w("Check keys", "راجع المفاتيح")}
            </Link>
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
        {queuedNotice && (
          <p className="notice" role="status">
            {w(
              "Queued offline on this device. It will sync automatically when online.",
              "اتحفظت في قائمة الانتظار على جهازك وهتتزامن تلقائياً أول ما النت يرجع.",
            )}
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
        {online && !voiceReady && !draft.attempted && (
          <section className="ledger-sheet stack">
            <div className="row" style={{ alignItems: "end" }}>
              <label className="field" style={{ flex: "1 1 16rem" }}>
                {w("Quick AI entry", "إدخال سريع بالذكاء الاصطناعي")}
                <input
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={!online || !currency || stage !== "idle" || busy}
                  placeholder={w(
                    "e.g. 50 lunch and 20 metro",
                    "مثلاً ٥٠ غدا و٢٠ مواصلات",
                  )}
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void extractQuickText();
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={
                  !online ||
                  !currency ||
                  stage !== "idle" ||
                  busy ||
                  !quickText.trim()
                }
                onClick={() => void extractQuickText()}
              >
                {stage === "extracting"
                  ? w("Extracting…", "بنستخرج…")
                  : w("Extract", "استخراج")}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void scanImage(file);
                }}
              />
              <button
                type="button"
                className="btn btn-subtle"
                disabled={!online || !currency || stage !== "idle" || busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Icon name="receipt" size={17} />
                {stage === "extracting"
                  ? w("Scanning…", "بنسحب البيانات…")
                  : w("Scan receipt / InstaPay", "مسح إيصال / إنستاباي")}
              </button>
            </div>
          </section>
        )}
        {effectiveMode === "voice" && !voiceReady && (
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
        {(effectiveMode === "manual" || voiceReady) && (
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
                <>
                  <div className="stack">
                    <label className="field">
                      {w("Transcript", "نص التسجيل")}
                      <textarea
                        rows={2}
                        dir="auto"
                        value={draft.transcript}
                        onChange={(e) => change({ transcript: e.target.value })}
                      />
                    </label>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-subtle"
                        disabled={!online || !currency || stage !== "idle"}
                        onClick={retryText}
                      >
                        {w("Re-extract", "إعادة استخراج")}
                      </button>
                    </div>
                  </div>
                  {draft.items.map((item, i) => {
                    const itemKind = normalizeEntryType(item.kind);
                    return (
                      <fieldset key={i} className="draft-item stack">
                        <legend>
                          {w("Expense", "مصروف")}{" "}
                          {new Intl.NumberFormat(ar ? "ar-EG" : "en").format(
                            i + 1,
                          )}
                        </legend>
                        {renderKindSelector(
                          itemKind,
                          (nextKind) =>
                            change({
                              items: draft.items.map((row, index) => {
                                if (index !== i) return row;
                                const nextCat =
                                  nextKind !== "receipt" &&
                                  row.category === "Bank income" &&
                                  !allowed.includes("Bank income")
                                    ? ""
                                    : row.category;
                                return {
                                  ...row,
                                  kind: nextKind,
                                  category: nextCat,
                                };
                              }),
                            }),
                          frozen,
                        )}
                        <ExpenseFields
                          value={{
                            ...item,
                            walletId:
                              item.walletId !== undefined
                                ? item.walletId
                                : defaultWalletId,
                          }}
                          currency={currency}
                          options={optionsForKind(itemKind)}
                          merchants={merchants}
                          wallets={activeWallets}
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
                            {w(
                              "Confirm the date for this expense.",
                              "أكّد تاريخ المصروف ده.",
                            )}
                          </p>
                        )}
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            change({
                              items: draft.items.filter(
                                (_, index) => i !== index,
                              ),
                            })
                          }
                        >
                          {w("Remove this item", "حذف البند ده")}
                        </button>
                      </fieldset>
                    );
                  })}
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-subtle"
                      onClick={() =>
                        change({
                          items: [
                            ...draft.items,
                            {
                              amount: "",
                              description: "",
                              category: allowed[0] ?? "",
                              date: cairoDate(),
                              kind: "expense",
                              notes: "",
                            },
                          ],
                        })
                      }
                    >
                      <Icon name="plus" size={16} />
                      {w("+ Add item", "+ إضافة بند")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {renderKindSelector(
                    normalizeEntryType(draft.kind),
                    (nextKind) => {
                      const nextCat =
                        nextKind !== "receipt" &&
                        draft.category === "Bank income" &&
                        !allowed.includes("Bank income")
                          ? ""
                          : draft.category;
                      change({ kind: nextKind, category: nextCat });
                    },
                    frozen,
                  )}
                  <ExpenseFields
                    value={{
                      ...draft,
                      walletId:
                        draft.walletId !== undefined
                          ? draft.walletId
                          : defaultWalletId,
                    }}
                    currency={currency}
                    options={optionsForKind(normalizeEntryType(draft.kind))}
                    merchants={merchants}
                    wallets={activeWallets}
                    onChange={change}
                  />
                </>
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
              <div className="row">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !online || !currency || wrongLedger}
                >
                  <Icon name="check" size={17} />
                  {submitLabel}
                </button>
                {!online && (
                  <button
                    type="button"
                    className="btn btn-subtle"
                    disabled={busy || !currency}
                    onClick={() => void queueOffline()}
                  >
                    <Icon name="clock" size={17} />
                    {w("Queue offline", "حفظ في الانتظار")}
                  </button>
                )}
              </div>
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
                      persist({ ...blankDraft(), mode: effectiveMode });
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
        {effectiveMode === "manual" && !storageFailed && (
          <small className="muted">{note}</small>
        )}
      </div>
    </main>
  );
}
