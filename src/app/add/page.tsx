"use client";

import React, { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { Category } from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";

type ExpenseData = {
  Amount: number;
  Description: string;
  Category: Category;
  Date: string;
};

type ProcessingStep = null | "transcribing" | "extracting";

const categoryTranslations: Record<string, string> = {
  Food: "أكل وشرب 🍔",
  Transportation: "مواصلات وأوبر 🚗",
  Lifestyle: "خروجات وحياة ☕",
  "Not a necessity": "كماليات وفرفشة ✨",
  Sadqa: "صدقة وخير 🤲",
  "Not Settled": "معلقة ⏳",
  Instalments: "أقساط 💳",
  Bills: "فواتير واشتراكات 🧾",
  "Gam'eya": "جمعيات 👥",
  Pharmacy: "صيدلية وعلاج 💊",
  Groceries: "سوبرماركت 🛒",
};

const getAudioMimeConfig = () => {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    return { mimeType: "audio/webm", ext: "webm" };
  }
  const candidates = [
    { mimeType: "audio/webm;codecs=opus", ext: "webm" },
    { mimeType: "audio/webm", ext: "webm" },
    { mimeType: "audio/mp4", ext: "mp4" },
    { mimeType: "audio/aac", ext: "aac" },
    { mimeType: "audio/ogg;codecs=opus", ext: "ogg" },
    { mimeType: "audio/wav", ext: "wav" },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // Continue next candidate
    }
  }
  return { mimeType: "", ext: "webm" };
};

export default function AddExpensePage() {
  const router = useRouter();
  const { state, addTransaction, addBatchTransactions } = useStore();
  const { t, language, setLanguage } = useTranslation();

  const [isRecording, setIsRecording] = useState(false);
  const [processingStep, setProcessingStep] = useState<ProcessingStep>(null);
  const [expenseData, setExpenseData] = useState<ExpenseData | null>(null);
  const [batchItems, setBatchItems] = useState<ExpenseData[] | null>(null);
  const [mode, setMode] = useState<"voice" | "manual">("voice");
  const [error, setError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Manual Form State
  const [manualAmount, setManualAmount] = useState("");
  const [manualDesc, setManualDesc] = useState("");
  const [manualCat, setManualCat] = useState<Category>("Food");
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().split("T")[0]);

  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<BlobPart[]>([]);
  const activeExtRef = useRef<string>("webm");

  // Rotating inspiration prompts
  const samplePrompts = language === "ar-eg" ? [
    { text: '"50 جنيه فطار في الشغل"', sub: "يصنفها تلقائياً في فئة الأكل والشرب 🍔" },
    { text: '"120 جنيه سوبرماركت كارفور"', sub: "تُسجل في فئة البقالة مع التاج 🛒" },
    { text: '"دفعت 80 جنيه بنزين للموتوسيكل"', sub: "تحول اللهجة العامية فوراً للمواصلات 🚗" },
    { text: '"30 جنيه صدقة في الجامع"', sub: "تُضاف لمخصصات البركة والخير 🤲" },
    { text: '"150 جنيه صيدلية علاج ومسكن"', sub: "تُصنف في فئة الصحة والصيدلية 💊" }
  ] : [
    { text: '"50 pounds for lunch today"', sub: "Categorizes automatically to Dining" },
    { text: '"120 EGP grocery at Carrefour"', sub: "Categorizes to Supplies & tagged Carrefour" },
    { text: '"دفعت 80 جنيه بنزين"', sub: "Auto-converts Arabic dialect to Transportation" },
    { text: '"30 EGP Sadqa at the mosque"', sub: "Allocates to Faith & Goodwill reserve" },
    { text: '"150 pounds pharmacy medicine"', sub: "Categorizes to Health & Family" }
  ];

  const [promptIdx, setPromptIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setPromptIdx((prev) => (prev + 1) % samplePrompts.length);
    }, 4200);
    return () => clearInterval(timer);
  }, [samplePrompts.length]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const config = getAudioMimeConfig();
      activeExtRef.current = config.ext;
      const options: MediaRecorderOptions = config.mimeType ? { mimeType: config.mimeType } : {};

      try {
        mediaRecorder.current = new MediaRecorder(stream, options);
      } catch {
        mediaRecorder.current = new MediaRecorder(stream);
      }

      audioChunks.current = [];

      mediaRecorder.current.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunks.current.push(e.data);
        }
      };

      mediaRecorder.current.onstop = async () => {
        const actualType = mediaRecorder.current?.mimeType || config.mimeType || "audio/webm";
        const audioBlob = new Blob(audioChunks.current, { type: actualType });
        await processAudio(audioBlob, activeExtRef.current);
      };

      mediaRecorder.current.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      setError(language === "ar-eg" ? "تعذر الوصول للميكروفون. يرجى منح الإذن." : "Microphone access denied. Please grant permission.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorder.current && isRecording) {
      mediaRecorder.current.stop();
      mediaRecorder.current.stream.getTracks().forEach((track) => track.stop());
      setIsRecording(false);
      setProcessingStep("transcribing");
    }
  };

  const processAudio = async (blob: Blob, ext: string = "webm") => {
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", blob, `recording.${ext}`);
      formData.append("language", language === "ar-eg" ? "ar" : "en");

      setProcessingStep("transcribing");
      const transcribeRes = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });
      const transcribeData = await transcribeRes.json();
      if (!transcribeRes.ok) {
        throw new Error(transcribeData.error ?? "Transcription failed");
      }

      const text = transcribeData.text as string;
      if (!text || text.trim().length === 0) {
        throw new Error(language === "ar-eg" ? "لم نتمكن من سماع صوتك.. جرّب مرة ثانية!" : "Could not hear voice. Please try again!");
      }

      setProcessingStep("extracting");
      const extractRes = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          currency: state.currency,
          language: language === "ar-eg" ? "ar" : "en"
        }),
      });
      const extractData = await extractRes.json();
      if (!extractRes.ok) {
        throw new Error(extractData.error ?? "Extraction failed");
      }

      const rawItems: Array<{ Amount?: number; Description?: string; Category?: string }> =
        Array.isArray(extractData.Items) ? extractData.Items : [];

      const parsedItems: ExpenseData[] = rawItems
        .filter((it) => Number(it.Amount) > 0)
        .map((it) => ({
          Amount: Number(it.Amount),
          Description: it.Description || text,
          Category: (state.categories.includes(it.Category || "")
            ? it.Category
            : "Food") as Category,
          Date: new Date().toISOString(),
        }));

      if (parsedItems.length > 1) {
        setBatchItems(parsedItems);
        setExpenseData(null);
      } else if (parsedItems.length === 1) {
        setExpenseData(parsedItems[0]);
        setBatchItems(null);
      } else {
        setExpenseData({
          Amount: Number(extractData.Amount) || 0,
          Description: extractData.Description || text,
          Category: (state.categories.includes(extractData.Category)
            ? extractData.Category
            : "Food") as Category,
          Date: new Date().toISOString(),
        });
        setBatchItems(null);
      }

      setProcessingStep(null);
      showToast(language === "ar-eg" ? "تم استخراج المعاملة بنجاح ✨" : "Voice parsed successfully ✨");
    } catch (err) {
      console.error("processAudio error:", err);
      setError(
        err instanceof Error
          ? err.message
          : language === "ar-eg"
          ? "حدث خطأ في معالجة الصوت.. جرّب تاني!"
          : "Error processing audio. Please try again!"
      );
      setProcessingStep(null);
    }
  };

  const quickLog = async (cat: Category, defaultDesc: string) => {
    const amountStr = prompt(
      language === "ar-eg"
        ? `كم دفعت في ${categoryTranslations[cat] || cat}؟`
        : `How much did you spend on ${cat}?`,
      "50"
    );
    if (!amountStr) return;
    const amt = parseFloat(amountStr);
    if (isNaN(amt) || amt <= 0) return;

    await addTransaction({
      date: new Date().toISOString(),
      amount: amt,
      description: defaultDesc,
      category: cat,
    });
    showToast(language === "ar-eg" ? `تم تسجيل ${amt} ${state.currency} في ${categoryTranslations[cat] || cat}` : `Logged ${amt} ${state.currency} to ${cat}`);
  };

  const handleSaveSingle = async () => {
    if (!expenseData) return;
    if (!Number.isFinite(expenseData.Amount) || expenseData.Amount <= 0) return;

    await addTransaction({
      date: expenseData.Date,
      amount: expenseData.Amount,
      description: expenseData.Description.trim() || "Expense",
      category: expenseData.Category,
    });

    setExpenseData(null);
    showToast(language === "ar-eg" ? "تم حفظ المعاملة بنجاح ✅" : "Expense saved successfully ✅");
    setTimeout(() => router.push("/"), 800);
  };

  const handleSaveBatch = async () => {
    if (!batchItems || batchItems.length === 0) return;
    await addBatchTransactions(
      batchItems.map((b) => ({
        date: b.Date,
        amount: b.Amount,
        description: b.Description.trim() || "Expense",
        category: b.Category,
      }))
    );
    setBatchItems(null);
    showToast(language === "ar-eg" ? `تم حفظ ${batchItems.length} مصاريف بنجاح ✅` : `Saved ${batchItems.length} expenses ✅`);
    setTimeout(() => router.push("/"), 800);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(manualAmount);
    if (isNaN(amt) || amt <= 0) {
      setError(language === "ar-eg" ? "يرجى كتابة مبلغ صحيح" : "Please enter a valid amount");
      return;
    }

    await addTransaction({
      date: new Date(manualDate).toISOString(),
      amount: amt,
      description: manualDesc.trim() || "Expense",
      category: manualCat,
    });

    setManualAmount("");
    setManualDesc("");
    showToast(language === "ar-eg" ? "تم حفظ المعاملة يدوياً ✅" : "Expense saved manually ✅");
    setTimeout(() => router.push("/"), 800);
  };

  return (
    <main className="flex flex-col relative w-full pt-20 pb-32 bg-surface select-none">
      <div className="flex flex-col w-full px-4 pb-8 overflow-hidden relative">
        {/* Ambient Glows */}
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-primary-container/10 blur-[90px] pointer-events-none"></div>
        <div className="absolute bottom-20 -right-16 w-60 h-60 rounded-full bg-secondary/10 blur-[80px] pointer-events-none"></div>

        {/* Top Feature Ribbon */}
        <div className="flex items-center justify-between mt-1 mb-4">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high text-on-surface border border-white/5">
            <span className="w-2 h-2 rounded-full bg-primary-fixed animate-ping"></span>
            <span className="font-label-sm text-label-sm tracking-wider uppercase text-primary font-semibold">
              {processingStep === "transcribing"
                ? (language === "ar-eg" ? "جاري تحويل الصوت..." : "Transcribing Voice...")
                : processingStep === "extracting"
                ? (language === "ar-eg" ? "جاري استخراج البيانات..." : "Extracting Entities...")
                : (language === "ar-eg" ? "المستمع الذكي AI" : "AI Neural Listener")}
            </span>
          </div>

          <button
            onClick={() => setLanguage(language === "ar-eg" ? "en" : "ar-eg")}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-white/5 transition-colors"
          >
            <span className="material-symbols-outlined text-[15px] text-secondary">translate</span>
            <span className="font-label-sm text-label-sm font-semibold">
              {language === "ar-eg" ? "مصري 🇪🇬" : "EN 🇬🇧"}
            </span>
          </button>
        </div>

        {/* Voice Pacing Radar & Prompt Carousel */}
        <div className="flex flex-col items-center text-center mt-1 mb-6">
          <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-widest mb-1.5">
            {language === "ar-eg" ? "رادار التسجيل الصوتي" : "Voice Pacing Radar"}
          </span>
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
            {language === "ar-eg" ? "قل مثلاً:" : "Say something like..."}
          </h2>

          <div className="mt-3 px-5 py-3 rounded-2xl bg-surface-container-low/90 backdrop-blur-md shadow-lg max-w-sm w-full border border-white/5 transition-all duration-500">
            <p className="font-title-md text-title-md text-primary font-medium tracking-tight italic">
              {samplePrompts[promptIdx].text}
            </p>
            <span className="font-body-sm text-body-sm text-on-surface-variant block mt-1">
              {samplePrompts[promptIdx].sub}
            </span>
          </div>
        </div>

        {/* Radial Voice Trigger Interface */}
        <div className="relative flex flex-col items-center justify-center my-4 py-6">
          {/* Outer Pulsing Rings */}
          <div className={`absolute w-64 h-64 rounded-full bg-primary-container/5 ${isRecording ? "animate-pulse scale-110" : ""}`}></div>
          <div className={`absolute w-52 h-52 rounded-full bg-primary-container/10 ${isRecording ? "animate-ping" : ""}`} style={{ animationDuration: "2.5s" }}></div>
          <div className="absolute w-40 h-40 rounded-full bg-surface-container-high shadow-2xl border border-white/5"></div>

          {/* Central Button */}
          <button
            onClick={isRecording ? stopRecording : startRecording}
            disabled={processingStep !== null}
            aria-label={isRecording ? "Stop Recording" : "Start Voice Recording"}
            className={`relative z-10 w-28 h-28 rounded-full bg-gradient-to-tr from-primary-fixed-dim via-primary-container to-primary flex items-center justify-center shadow-[0_0_36px_rgba(0,245,160,0.45)] hover:scale-105 active:scale-95 transition-all duration-200 ${
              isRecording ? "scale-105 ring-4 ring-primary-container/50" : ""
            }`}
          >
            <div className="w-24 h-24 rounded-full bg-surface flex flex-col items-center justify-center gap-1.5 overflow-hidden relative">
              {/* Waveform Dock */}
              <div className="flex items-center gap-1 h-6">
                <span className={`w-1 rounded-full bg-primary-container transition-all duration-150 ${isRecording ? "wave-bar-animated" : "h-3"}`}></span>
                <span className={`w-1 rounded-full bg-primary-container transition-all duration-150 ${isRecording ? "wave-bar-animated" : "h-5"}`}></span>
                <span className={`w-1 rounded-full bg-primary transition-all duration-150 ${isRecording ? "wave-bar-animated" : "h-6"}`}></span>
                <span className={`w-1 rounded-full bg-primary-container transition-all duration-150 ${isRecording ? "wave-bar-animated" : "h-4"}`}></span>
                <span className={`w-1 rounded-full bg-primary-container transition-all duration-150 ${isRecording ? "wave-bar-animated" : "h-2"}`}></span>
              </div>
              <span className="material-symbols-outlined text-[28px] text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>
                {isRecording ? "stop" : "mic"}
              </span>
            </div>
          </button>
        </div>

        {/* Status Pill */}
        <div className="flex flex-col items-center px-4 mb-6">
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-surface-container text-on-surface shadow-inner border border-white/5">
            <span className="material-symbols-outlined text-[18px] text-primary">
              {isRecording ? "radio_button_checked" : "graphic_eq"}
            </span>
            <span className="font-body-md text-body-md text-on-surface tracking-wide">
              {isRecording
                ? (language === "ar-eg" ? "استمع الآن.. اضغط للإيقاف" : "Listening now... Tap to stop")
                : processingStep
                ? (language === "ar-eg" ? "جاري المعالجة بالذكاء الاصطناعي..." : "Processing audio with AI...")
                : (language === "ar-eg" ? "اضغط وتحدث بالعربية أو الإنجليزية" : "Tap & speak in English or Arabic (عامية)")}
            </span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-2 text-center">
            {language === "ar-eg" ? 'يفهم المقادير العامية بدقة مثل: "ميتين جنيه سوبرماركت"' : 'Understands colloquial amounts, e.g. "ميتين جنيه سوبرماركت"'}
          </p>
          {error && (
            <p className="font-body-sm text-body-sm text-error mt-2 text-center bg-error-container/20 px-3 py-1 rounded-full">
              {error}
            </p>
          )}
        </div>

        {/* Single Expense Extraction Confirmation Card */}
        {expenseData && (
          <div className="mb-6 p-4 rounded-2xl bg-surface-container-high border border-primary/30 shadow-xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-3">
              <span className="font-label-md text-label-md text-primary font-semibold uppercase">
                {language === "ar-eg" ? "تم التعرف على المصروف" : "Extracted Expense"}
              </span>
              <button onClick={() => setExpenseData(null)} className="text-on-surface-variant hover:text-on-surface">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="flex items-baseline justify-between mb-3">
              <input
                type="number"
                value={expenseData.Amount}
                onChange={(e) => setExpenseData({ ...expenseData, Amount: parseFloat(e.target.value) || 0 })}
                className="bg-transparent font-display-hero-mobile text-display-hero-mobile font-bold text-primary-container focus:outline-none w-36"
              />
              <span className="font-title-md text-title-md text-primary">{state.currency}</span>
            </div>
            <div className="flex flex-col gap-2 mb-4">
              <input
                type="text"
                value={expenseData.Description}
                onChange={(e) => setExpenseData({ ...expenseData, Description: e.target.value })}
                className="bg-surface-container-low px-3 py-2 rounded-xl text-on-surface font-body-md border border-white/5 focus:outline-none focus:ring-1 focus:ring-primary-container"
                placeholder="Description"
              />
              <select
                value={expenseData.Category}
                onChange={(e) => setExpenseData({ ...expenseData, Category: e.target.value as Category })}
                className="bg-surface-container-low px-3 py-2 rounded-xl text-on-surface font-body-md border border-white/5 focus:outline-none"
              >
                {state.categories.map((c) => (
                  <option key={c} value={c} className="bg-surface text-on-surface">
                    {categoryTranslations[c] || c}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={handleSaveSingle}
              className="w-full py-3 rounded-xl bg-primary-container text-on-primary-container font-headline-sm text-headline-sm font-semibold flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(0,245,160,0.35)] active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[20px]">check</span>
              <span>{language === "ar-eg" ? "تأكيد وحفظ" : "Confirm & Save"}</span>
            </button>
          </div>
        )}

        {/* Batch Multi-Expense Extraction Cards */}
        {batchItems && batchItems.length > 0 && (
          <div className="mb-6 p-4 rounded-2xl bg-surface-container-high border border-primary/30 shadow-xl flex flex-col gap-3 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between">
              <span className="font-label-md text-label-md text-primary font-semibold uppercase">
                {language === "ar-eg" ? `تم تقسيم ${batchItems.length} مصاريف منفصلة` : `Extracted ${batchItems.length} distinct expenses`}
              </span>
              <button onClick={() => setBatchItems(null)} className="text-on-surface-variant hover:text-on-surface">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto no-scrollbar">
              {batchItems.map((item, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-surface-container-low border border-white/5 flex items-center justify-between">
                  <div>
                    <p className="font-tabular-item text-tabular-item text-on-surface font-semibold">{item.Description}</p>
                    <span className="font-label-sm text-label-sm text-primary">{categoryTranslations[item.Category] || item.Category}</span>
                  </div>
                  <span className="font-tabular-item text-tabular-item text-error font-bold">
                    -{item.Amount} {state.currency}
                  </span>
                </div>
              ))}
            </div>
            <button
              onClick={handleSaveBatch}
              className="w-full py-3 rounded-xl bg-primary-container text-on-primary-container font-headline-sm text-headline-sm font-semibold flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(0,245,160,0.35)] active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[20px]">done_all</span>
              <span>{language === "ar-eg" ? `حفظ كل الـ ${batchItems.length} مصاريف` : `Save All ${batchItems.length} Expenses`}</span>
            </button>
          </div>
        )}

        {/* Instant 1-Tap Logging */}
        <div className="flex flex-col gap-2 mt-2">
          <div className="flex items-center justify-between px-1">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              {language === "ar-eg" ? "تسجيل سريع بضغطة واحدة" : "Instant 1-Tap Logging"}
            </span>
            <span className="font-label-sm text-label-sm text-primary">
              {language === "ar-eg" ? "الأكثر تكراراً" : "Frequent"}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            <button
              onClick={() => quickLog("Food", language === "ar-eg" ? "طعام وغداء" : "Dining")}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-surface-container-low hover:bg-surface-container-high transition-colors active:scale-95 border border-white/5"
            >
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[20px]">restaurant</span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface font-medium truncate w-full text-center">
                {language === "ar-eg" ? "طعام" : "Food"}
              </span>
            </button>

            <button
              onClick={() => quickLog("Transportation", language === "ar-eg" ? "مواصلات وأوبر" : "Transit")}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-surface-container-low hover:bg-surface-container-high transition-colors active:scale-95 border border-white/5"
            >
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[20px]">directions_car</span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface font-medium truncate w-full text-center">
                {language === "ar-eg" ? "مواصلات" : "Transit"}
              </span>
            </button>

            <button
              onClick={() => quickLog("Food", language === "ar-eg" ? "سوبرماركت ومستلزمات" : "Grocery")}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-surface-container-low hover:bg-surface-container-high transition-colors active:scale-95 border border-white/5"
            >
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[20px]">shopping_cart</span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface font-medium truncate w-full text-center">
                {language === "ar-eg" ? "بقالة" : "Grocery"}
              </span>
            </button>

            <button
              onClick={() => quickLog("Lifestyle", language === "ar-eg" ? "صيدلية وعلاج" : "Pharmacy")}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-surface-container-low hover:bg-surface-container-high transition-colors active:scale-95 border border-white/5"
            >
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-tertiary-fixed-dim">
                <span className="material-symbols-outlined text-[20px]">medication</span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface font-medium truncate w-full text-center">
                {language === "ar-eg" ? "صيدلية" : "Pharma"}
              </span>
            </button>

            <button
              onClick={() => quickLog("Sadqa", language === "ar-eg" ? "صدقة جارية وخير" : "Sadqa & Charity")}
              className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl bg-surface-container-low hover:bg-surface-container-high transition-colors active:scale-95 border border-white/5"
            >
              <div className="w-10 h-10 rounded-xl bg-secondary/15 flex items-center justify-center text-secondary">
                <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                  volunteer_activism
                </span>
              </div>
              <span className="font-label-sm text-label-sm text-secondary font-medium truncate w-full text-center">
                {language === "ar-eg" ? "صدقة" : "Sadqa"}
              </span>
            </button>
          </div>
        </div>

        {/* Switch to Manual Entry Drawer / Toggle */}
        <div className="mt-6 flex flex-col items-center">
          <button
            onClick={() => setMode(mode === "voice" ? "manual" : "voice")}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-6 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high active:scale-98 transition-all border border-white/5"
          >
            <span className="material-symbols-outlined text-[20px] text-on-surface-variant">
              {mode === "manual" ? "mic" : "keyboard"}
            </span>
            <span className="font-body-md text-body-md font-medium tracking-wide">
              {mode === "manual"
                ? (language === "ar-eg" ? "العودة للتسجيل الصوتي" : "Switch to Voice Entry")
                : (language === "ar-eg" ? "التبديل للإدخال اليدوي" : "Switch to Manual Entry")}
            </span>
          </button>
        </div>

        {/* Manual Entry Form */}
        {mode === "manual" && (
          <form onSubmit={handleManualSubmit} className="mt-4 p-5 rounded-2xl bg-surface-container-low border border-white/5 shadow-xl flex flex-col gap-3 animate-in fade-in duration-200">
            <div>
              <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">
                {language === "ar-eg" ? "المبلغ" : "Amount"}
              </label>
              <div className="flex items-center gap-2 mt-1 bg-surface-container px-3 py-2 rounded-xl border border-white/5">
                <input
                  type="number"
                  step="any"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder="0.00"
                  className="bg-transparent font-headline-sm text-headline-sm text-on-surface font-bold focus:outline-none w-full"
                  required
                />
                <span className="font-label-md text-label-md text-primary font-semibold">{state.currency}</span>
              </div>
            </div>

            <div>
              <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">
                {language === "ar-eg" ? "الوصف" : "Description"}
              </label>
              <input
                type="text"
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder={language === "ar-eg" ? "مثال: فطار، أوبر، مشتريات..." : "e.g. Lunch, Uber, Supplies..."}
                className="mt-1 bg-surface-container px-3 py-2.5 rounded-xl text-on-surface font-body-md border border-white/5 focus:outline-none w-full"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">
                  {language === "ar-eg" ? "الفئة" : "Category"}
                </label>
                <select
                  value={manualCat}
                  onChange={(e) => setManualCat(e.target.value as Category)}
                  className="mt-1 bg-surface-container px-3 py-2.5 rounded-xl text-on-surface font-body-md border border-white/5 focus:outline-none w-full"
                >
                  {state.categories.map((c) => (
                    <option key={c} value={c} className="bg-surface text-on-surface">
                      {categoryTranslations[c] || c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">
                  {language === "ar-eg" ? "التاريخ" : "Date"}
                </label>
                <input
                  type="date"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="mt-1 bg-surface-container px-3 py-2 rounded-xl text-on-surface font-body-md border border-white/5 focus:outline-none w-full"
                />
              </div>
            </div>

            <button
              type="submit"
              className="mt-2 py-3 rounded-xl bg-primary-container text-on-primary-container font-headline-sm text-headline-sm font-semibold shadow-[0_0_20px_rgba(0,245,160,0.35)] active:scale-95 transition-all"
            >
              {language === "ar-eg" ? "حفظ المصروف" : "Save Expense"}
            </button>
          </form>
        )}

        {/* Global Toast Notification */}
        {toastMsg && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-full bg-primary-container text-on-primary-container font-body-sm text-body-sm font-semibold shadow-2xl flex items-center gap-2 z-50 animate-in fade-in slide-in-from-bottom-3 duration-200">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
            <span>{toastMsg}</span>
          </div>
        )}
      </div>
    </main>
  );
}
