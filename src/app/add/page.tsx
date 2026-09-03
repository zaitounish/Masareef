"use client";

import React, { useState, useRef } from "react";
import { useStore } from "@/lib/store";
import { Category, DEFAULT_CATEGORIES } from "@/lib/types";

type ExpenseData = {
  Amount: number;
  Description: string;
  Category: Category;
  Date: string;
};

type ProcessingStep = null | "transcribing" | "extracting";

export default function AddExpensePage() {
  const { state, addTransaction } = useStore();
  const [isRecording, setIsRecording] = useState(false);
  const [processingStep, setProcessingStep] = useState<ProcessingStep>(null);
  const [expenseData, setExpenseData] = useState<ExpenseData | null>(null);
  const [mode, setMode] = useState<"voice" | "manual">("voice");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<BlobPart[]>([]);

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder.current = new MediaRecorder(stream);
      audioChunks.current = [];

      mediaRecorder.current.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunks.current.push(e.data);
        }
      };

      mediaRecorder.current.onstop = async () => {
        const audioBlob = new Blob(audioChunks.current, { type: "audio/webm" });
        await processAudio(audioBlob);
      };

      mediaRecorder.current.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      setError("Could not access the microphone. Please check permissions.");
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

  const processAudio = async (blob: Blob) => {
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", blob, "recording.webm");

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
      if (!text) {
        throw new Error("No speech detected. Please try again.");
      }

      setProcessingStep("extracting");
      const extractRes = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, currency: state.currency }),
      });
      const extractData = await extractRes.json();
      if (!extractRes.ok) {
        throw new Error(extractData.error ?? "Extraction failed");
      }

      setExpenseData({
        Amount: Number(extractData.Amount) || 0,
        Description: extractData.Description || text,
        Category: (state.categories.includes(extractData.Category)
          ? extractData.Category
          : "Not Settled") as Category,
        Date: new Date().toISOString(),
      });
      setProcessingStep(null);
    } catch (err) {
      console.error("processAudio error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while processing your voice."
      );
      setProcessingStep(null);
    }
  };

  const handleSave = async () => {
    if (!expenseData) return;
    if (!Number.isFinite(expenseData.Amount) || expenseData.Amount <= 0) return;
    if (!expenseData.Date || Number.isNaN(new Date(expenseData.Date).getTime())) return;
    const result = await addTransaction({
      date: expenseData.Date,
      amount: expenseData.Amount,
      description: expenseData.Description.trim() || "Untitled expense",
      category: expenseData.Category,
    });
    if (result) {
      setExpenseData(null);
      setMode("voice");
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    }
  };

  return (
    <main className="flex-1 flex flex-col items-center justify-center p-container-padding w-full relative pb-28 gap-12 z-10">
      {!expenseData ? (
        <>
          {/* Status pill */}
          <div className="min-h-[36px] flex items-center justify-center">
            {saved ? (
              <div className="bg-secondary/10 px-4 py-1.5 rounded-full inline-flex items-center gap-2 border border-secondary/20">
                <span className="material-symbols-outlined text-[16px] text-secondary">
                  check_circle
                </span>
                <span className="font-label-caps text-label-caps text-secondary">
                  Saved!
                </span>
              </div>
            ) : isRecording ? (
              <div className="bg-secondary/10 px-4 py-1.5 rounded-full inline-flex items-center gap-2 border border-secondary/20">
                <span className="w-2 h-2 rounded-full bg-secondary animate-pulse"></span>
                <span className="font-label-caps text-label-caps text-secondary">
                  Listening...
                </span>
              </div>
            ) : processingStep === "transcribing" ? (
              <div className="bg-primary/10 px-4 py-1.5 rounded-full inline-flex items-center gap-2 border border-primary/20">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse"></span>
                <span className="font-label-caps text-label-caps text-primary">
                  Transcribing…
                </span>
              </div>
            ) : processingStep === "extracting" ? (
              <div className="bg-primary/10 px-4 py-1.5 rounded-full inline-flex items-center gap-2 border border-primary/20">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse"></span>
                <span className="font-label-caps text-label-caps text-primary">
                  Extracting expense…
                </span>
              </div>
            ) : error ? (
              <div className="bg-error/10 px-4 py-1.5 rounded-full inline-flex items-center gap-2 border border-error/20 max-w-[300px]">
                <span className="material-symbols-outlined text-[16px] text-error flex-shrink-0">
                  error
                </span>
                <span className="font-label-caps text-label-caps text-error text-center">
                  {error}
                </span>
              </div>
            ) : (
              <span className="text-transparent text-[12px] select-none">-</span>
            )}
          </div>

          {/* Instruction Text */}
          <div className="text-center space-y-4 w-full flex flex-col items-center">
            <p className="font-title-md text-title-md text-on-surface-variant max-w-[240px]">
              Say something like<br />
              <span className="text-on-surface font-body-lg text-body-lg mt-2 block opacity-80 italic">
                &quot;50 pounds for lunch today&quot;
              </span>
            </p>
          </div>

          {/* Voice FAB (Microphone) */}
          {mode === "voice" && (
            <div className="relative flex items-center justify-center w-40 h-40">
              {isRecording && (
                <>
                  <div
                    className="absolute inset-0 rounded-full bg-secondary/20 animate-listening-ripple"
                    style={{ animationDelay: "0s" }}
                  ></div>
                  <div
                    className="absolute inset-0 rounded-full bg-secondary/10 animate-listening-ripple"
                    style={{ animationDelay: "1s" }}
                  ></div>
                </>
              )}

              <button
                onClick={isRecording ? stopRecording : startRecording}
                disabled={processingStep !== null}
                className={`relative z-10 w-24 h-24 rounded-full flex items-center justify-center transition-transform duration-200 hover:scale-95 ${
                  isRecording
                    ? "bg-secondary text-on-secondary shadow-[0px_10px_25px_-5px_rgba(79,219,200,0.4)] animate-listening-core"
                    : "bg-surface-container-high text-primary border border-outline-variant shadow-lg"
                } ${processingStep !== null ? "opacity-50 cursor-not-allowed" : ""}`}
              >
                <span
                  className="material-symbols-outlined text-[40px]"
                  style={{
                    fontVariationSettings: isRecording ? "'FILL' 1" : "'FILL' 0",
                  }}
                >
                  {processingStep !== null ? "hourglass_empty" : "mic"}
                </span>
              </button>
            </div>
          )}

          {/* Manual Entry Form */}
          {mode === "manual" && (
            <div className="w-full max-w-[320px] bg-surface-container-high/90 backdrop-blur-xl border border-outline-variant/30 rounded-xl p-lg flex flex-col gap-lg shadow-[0px_10px_25px_-5px_rgba(0,0,0,0.5)] animate-in fade-in duration-300">
              <ManualForm
                currency={state.currency}
                onCancel={() => setMode("voice")}
                onSave={(data) => setExpenseData(data)}
              />
            </div>
          )}

          {/* Transcription Preview placeholder */}
          {mode === "voice" && (
            <div className="w-full max-w-[300px] bg-surface-container-high/60 backdrop-blur-md border border-outline-variant/20 rounded-xl p-5 flex items-center justify-center min-h-[80px] shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/30 to-transparent"></div>
              {processingStep ? (
                <div className="flex flex-col items-center gap-1">
                  <span className="font-title-md text-title-md text-primary-fixed-dim opacity-70">
                    {processingStep === "transcribing"
                      ? "🎙 Converting speech…"
                      : "🤖 Reading your expense…"}
                  </span>
                  {/* Step progress dots */}
                  <div className="flex gap-1.5 mt-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full transition-all ${
                        processingStep === "transcribing"
                          ? "bg-primary animate-pulse"
                          : "bg-primary"
                      }`}
                    ></span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full transition-all ${
                        processingStep === "extracting"
                          ? "bg-primary animate-pulse"
                          : "bg-outline-variant"
                      }`}
                    ></span>
                  </div>
                </div>
              ) : isRecording ? (
                <div className="flex items-center">
                  <span
                    className="font-title-md text-title-md text-primary-fixed-dim"
                    dir="rtl"
                  >
                    ...
                  </span>
                  <span className="inline-block w-1 h-5 bg-secondary ml-2 animate-pulse"></span>
                </div>
              ) : (
                <p className="font-title-md text-title-md text-on-surface-variant/50 text-center">
                  Tap to speak
                </p>
              )}
            </div>
          )}

          <div className="flex-1"></div>

          <button
            onClick={() => setMode(mode === "voice" ? "manual" : "voice")}
            className="flex items-center gap-2 px-6 py-3 rounded-full bg-surface-container border border-outline-variant/50 text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors font-label-caps text-label-caps"
          >
            <span className="material-symbols-outlined text-[18px]">
              {mode === "voice" ? "keyboard" : "mic"}
            </span>
            {mode === "voice" ? "Switch to Manual Entry" : "Switch to Voice Entry"}
          </button>
        </>
      ) : (
        <div className="w-full max-w-[320px] bg-surface-container-high/90 backdrop-blur-xl border border-outline-variant/30 rounded-xl p-lg flex flex-col gap-lg shadow-[0px_10px_25px_-5px_rgba(0,0,0,0.5)] z-20 animate-in fade-in slide-in-from-bottom-4 duration-500">
          <h3 className="font-title-md text-title-md text-on-surface border-b border-outline-variant/50 pb-2">
            Review Expense
          </h3>

          <div className="flex flex-col gap-4">
            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                AMOUNT ({state.currency})
              </label>
              <input
                type="number"
                min={0}
                value={expenseData.Amount || ""}
                onChange={(e) =>
                  setExpenseData({ ...expenseData, Amount: Number(e.target.value) })
                }
                className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>

            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                DESCRIPTION
              </label>
              <input
                type="text"
                value={expenseData.Description}
                onChange={(e) =>
                  setExpenseData({ ...expenseData, Description: e.target.value })
                }
                className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>

            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                CATEGORY
              </label>
<select
                value={expenseData.Category}
                onChange={(e) =>
                  setExpenseData({
                    ...expenseData,
                    Category: e.target.value as Category,
                  })
                }
                className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all appearance-none"
              >
                {(state.categories.length > 0
                  ? state.categories
                  : DEFAULT_CATEGORIES
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                DATE
              </label>
              <input
                type="date"
                value={expenseData.Date?.includes("T") ? expenseData.Date.split('T')[0] : ""}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const d = new Date(e.target.value + "T12:00:00");
                  if (Number.isNaN(d.getTime())) return;
                  setExpenseData({ ...expenseData, Date: d.toISOString() });
                }}
                className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
          </div>

          <div className="flex gap-4 mt-4">
            <button
              onClick={() => setExpenseData(null)}
              className="flex-1 py-3 rounded-xl border border-outline-variant text-on-surface-variant font-medium hover:bg-surface-variant/30 transition-colors font-label-caps text-label-caps"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="flex-1 py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function ManualForm({
  currency,
  onCancel,
  onSave,
}: {
  currency: string;
  onCancel: () => void;
  onSave: (data: ExpenseData) => void;
}) {
  const { state } = useStore();
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<Category>(
    (state.categories.length > 0 ? state.categories[0] : DEFAULT_CATEGORIES[0]) as Category
  );
  const [date, setDate] = useState(() => new Date().toISOString());

  const submit = () => {
    const value = Number(amount);
    if (!value || value <= 0) return;
    onSave({
      Amount: value,
      Description: description.trim() || "Manual entry",
      Category: category,
      Date: date,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <h3 className="font-title-md text-title-md text-on-surface border-b border-outline-variant/50 pb-2">
        Manual Entry
      </h3>

      <div>
        <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
          AMOUNT ({currency})
        </label>
        <input
          type="number"
          min={0}
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
        />
      </div>

      <div>
        <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
          DESCRIPTION
        </label>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Uber to khotowah"
          className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
        />
      </div>

      <div>
        <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
          CATEGORY
        </label>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
          className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all appearance-none"
        >
          {(state.categories.length > 0 ? state.categories : DEFAULT_CATEGORIES).map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
          DATE
        </label>
        <input
          type="date"
          value={date.split('T')[0]}
          onChange={(e) => setDate(new Date(e.target.value).toISOString())}
          className="w-full bg-surface border border-outline-variant rounded-lg px-4 py-3 font-body-sm text-body-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
        />
      </div>

      <div className="flex gap-4 mt-2">
        <button
          onClick={onCancel}
          className="flex-1 py-3 rounded-xl border border-outline-variant text-on-surface-variant font-medium hover:bg-surface-variant/30 transition-colors font-label-caps text-label-caps"
        >
          Cancel
        </button>
        <button
          onClick={submit}
          className="flex-1 py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps"
        >
          Add Expense
        </button>
      </div>
    </div>
  );
}
