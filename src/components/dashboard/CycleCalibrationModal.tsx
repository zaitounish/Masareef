"use client";

import React, { useState } from "react";
import { useStore, useActiveCycle } from "@/lib/store";
import { formatAmount } from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";

interface CycleCalibrationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CycleCalibrationModal({ isOpen, onClose }: CycleCalibrationModalProps) {
  const { state, updateCycle } = useStore();
  const activeCycle = useActiveCycle();
  const { language } = useTranslation();

  const [modeTab, setModeTab] = useState<"inflow" | "ceiling">("inflow");
  const [inflowValue, setInflowValue] = useState<number>(activeCycle?.income || 26747);
  const [ceilingValue, setCeilingValue] = useState<number>(activeCycle?.budget || 10000);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleAdjust = (val: number) => {
    if (modeTab === "inflow") {
      setInflowValue((prev) => Math.max(0, prev + val));
    } else {
      setCeilingValue((prev) => Math.max(0, prev + val));
    }
  };

  const handleReset = () => {
    if (modeTab === "inflow") {
      setInflowValue(25000);
    } else {
      setCeilingValue(10000);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (activeCycle) {
        await updateCycle(activeCycle.id, {
          income: inflowValue,
          budget: ceilingValue,
          sadqaGoal: Math.round(inflowValue * 0.1),
        });
      }
      onClose();
    } catch (err) {
      console.error("Failed to calibrate cycle:", err);
    } finally {
      setSaving(false);
    }
  };

  const sadqaCalculated = Math.round(inflowValue * 0.1);
  const surplusCalculated = Math.max(0, inflowValue - ceilingValue - sadqaCalculated);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center select-none">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-surface-container-lowest/70 backdrop-blur-md transition-opacity"
        onClick={onClose}
      />

      {/* Bottom Sheet Container */}
      <div className="relative z-50 w-full max-w-lg bg-surface-container-low rounded-t-[28px] shadow-[0_-12px_48px_rgba(0,0,0,0.85)] border-t border-white/10 flex flex-col max-h-[92vh] overflow-y-auto no-scrollbar animate-in slide-in-from-bottom duration-300">
        {/* Drag Handle */}
        <div className="w-full pt-3 pb-2 flex items-center justify-center cursor-pointer" onClick={onClose}>
          <div className="w-12 h-1.5 rounded-full bg-surface-container-highest"></div>
        </div>

        {/* Header */}
        <div className="px-5 pb-3 flex items-start justify-between">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary-container text-[20px]">tune</span>
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">
                {language === "ar-eg" ? "معايرة الدورة الشهرية" : "Calibrate Monthly Cycle"}
              </h2>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
              {language === "ar-eg" ? "تعديل التدفقات المالية الشهرية وسقف المصروفات الحية" : "Adapt fluctuating monthly inflow and recalculate spending ceilings"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Segmented Mode Control */}
        <div className="px-5 pt-1 pb-3">
          <div className="grid grid-cols-2 p-1 bg-surface-container-lowest rounded-full border border-white/5">
            <button
              type="button"
              onClick={() => setModeTab("inflow")}
              className={`py-2 px-3 rounded-full font-label-md text-label-md transition-all flex items-center justify-center gap-1.5 ${
                modeTab === "inflow"
                  ? "bg-surface-container-high text-primary-container shadow-sm font-semibold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">monetization_on</span>
              <span>{language === "ar-eg" ? "الدخل الوارد" : "Monthly Inflow"}</span>
            </button>
            <button
              type="button"
              onClick={() => setModeTab("ceiling")}
              className={`py-2 px-3 rounded-full font-label-md text-label-md transition-all flex items-center justify-center gap-1.5 ${
                modeTab === "ceiling"
                  ? "bg-surface-container-high text-primary-container shadow-sm font-semibold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">pie_chart</span>
              <span>{language === "ar-eg" ? "سقف المصروفات" : "Living Ceiling"}</span>
            </button>
          </div>
        </div>

        {/* Active Form Body */}
        <div className="px-5 flex flex-col gap-4 pb-8">
          {/* Numeric Display Box */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center px-1">
              <label className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                {modeTab === "inflow"
                  ? (language === "ar-eg" ? "إجمالي الدخل للشهر" : "Active Inflow")
                  : (language === "ar-eg" ? "سقف الإنفاق اليومي والشخصي" : "Living Allowance Ceiling")}
              </label>
              <span className="font-label-sm text-label-sm text-primary-container flex items-center gap-1 bg-surface-container-highest px-2.5 py-0.5 rounded-full border border-white/5">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-ping"></span>
                <span>{language === "ar-eg" ? "إعادة حساب مباشر" : "Live Recalculating"}</span>
              </span>
            </div>

            {/* Glowing Interactive Surface */}
            <div className="relative bg-surface-container-lowest rounded-2xl p-4 flex items-center justify-between shadow-[0_0_24px_-4px_rgba(0,245,160,0.35)] border border-primary/20 transition-all">
              <div className="flex items-baseline gap-1">
                <input
                  type="number"
                  value={modeTab === "inflow" ? inflowValue : ceilingValue}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 0;
                    if (modeTab === "inflow") setInflowValue(val);
                    else setCeilingValue(val);
                  }}
                  className="bg-transparent font-display-hero-mobile text-display-hero-mobile text-on-surface tracking-tight font-bold font-tabular-balance focus:outline-none w-48"
                />
                <span className="w-0.5 h-8 bg-primary-container inline-block animate-pulse -mb-0.5"></span>
              </div>
              <div className="flex flex-col items-end gap-1">
                <div className="px-2.5 py-1 rounded-full bg-surface-container-high text-primary-container font-label-md text-label-md font-semibold tracking-wider">
                  {state.currency}
                </div>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {modeTab === "inflow" ? "Total incoming" : "Max monthly allowance"}
                </span>
              </div>
            </div>

            {/* Quick Adjustment Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto py-1 no-scrollbar">
              <button
                type="button"
                onClick={() => handleAdjust(1000)}
                className="px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:scale-95 transition-all text-label-sm font-label-sm shrink-0 flex items-center gap-1 border border-white/5"
              >
                <span className="material-symbols-outlined text-[14px] text-primary-container">add</span>
                <span>1,000</span>
              </button>
              <button
                type="button"
                onClick={() => handleAdjust(2500)}
                className="px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:scale-95 transition-all text-label-sm font-label-sm shrink-0 flex items-center gap-1 border border-white/5"
              >
                <span className="material-symbols-outlined text-[14px] text-primary-container">add</span>
                <span>2,500</span>
              </button>
              <button
                type="button"
                onClick={() => handleAdjust(5000)}
                className="px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:scale-95 transition-all text-label-sm font-label-sm shrink-0 flex items-center gap-1 border border-white/5"
              >
                <span className="material-symbols-outlined text-[14px] text-primary-container">add</span>
                <span>5,000</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-1.5 rounded-full bg-surface-container-highest text-on-surface-variant hover:text-on-surface active:scale-95 transition-all text-label-sm font-label-sm shrink-0 flex items-center gap-1 border border-white/5"
              >
                <span className="material-symbols-outlined text-[14px]">restart_alt</span>
                <span>{language === "ar-eg" ? "المعدل القياسي" : "Average"}</span>
              </button>
            </div>
          </div>

          {/* Allocation Breakdown Card */}
          <div className="bg-surface-container rounded-2xl p-4 flex flex-col gap-3 border border-white/5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[18px]">shopping_bag</span>
                <span className="font-label-md text-label-md text-on-surface font-semibold">
                  {language === "ar-eg" ? "توزيع التدفق المالي" : "Calculated Flow Breakdown"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-surface-container-low border border-white/5">
                <span className="font-label-sm text-label-sm text-primary-container block">Living Cap</span>
                <span className="font-tabular-item text-tabular-item font-bold text-on-surface">
                  {formatAmount(ceilingValue)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-surface-container-low border border-white/5">
                <span className="font-label-sm text-label-sm text-secondary block">Sadqa (10%)</span>
                <span className="font-tabular-item text-tabular-item font-bold text-secondary">
                  {formatAmount(sadqaCalculated)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-surface-container-low border border-white/5">
                <span className="font-label-sm text-label-sm text-on-surface-variant block">Surplus</span>
                <span className="font-tabular-item text-tabular-item font-bold text-primary">
                  {formatAmount(surplusCalculated)}
                </span>
              </div>
            </div>
          </div>

          {/* Save Action */}
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-3.5 px-4 rounded-2xl bg-primary-container text-on-primary-container font-headline-sm text-headline-sm font-semibold flex items-center justify-center gap-2 shadow-[0_0_24px_-4px_rgba(0,245,160,0.4)] active:scale-[0.98] transition-all"
          >
            <span className="material-symbols-outlined text-[20px]">verified</span>
            <span>{saving ? (language === "ar-eg" ? "جاري الحفظ..." : "Saving...") : (language === "ar-eg" ? "تطبيق المعايرة فوراً" : "Apply Calibration")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
