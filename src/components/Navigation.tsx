"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signIn } from "next-auth/react";
import { useTheme } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n/context";
import { useCycles, useActiveCycle, useStore } from "@/lib/store";
import { monthLabel, monthKey, BudgetCycle, formatDate } from "@/lib/types";
import { ProfileModal } from "./ProfileModal";

export function Navigation() {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useTranslation();
  const { data: session, status } = useSession();
  const [showProfile, setShowProfile] = useState(false);
  const [showCycleMenu, setShowCycleMenu] = useState(false);

  const cycles = useCycles();
  const activeCycle = useActiveCycle();
  const { setActiveCycle } = useStore();
  const cycleMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (cycleMenuRef.current && !cycleMenuRef.current.contains(event.target as Node)) {
        setShowCycleMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeLabel = activeCycle?.mode === "monthly" && activeCycle.month
    ? monthLabel(activeCycle.month)
    : activeCycle?.mode === "custom"
    ? `${formatDate(activeCycle.startDate!)} – ${activeCycle.endDate ? formatDate(activeCycle.endDate) : "Ongoing"}`
    : monthLabel(monthKey(new Date()));

  const isAddPage = pathname === "/add";

  return (
    <>
      {/* Top Bar Header */}
      <header className="fixed top-0 inset-x-0 w-full z-50 pt-safe bg-surface/85 backdrop-blur-xl border-b border-white/5 shadow-[0_1px_12px_rgba(0,0,0,0.4)]">
        <div className="relative h-16 px-4 max-w-2xl mx-auto flex items-center justify-between gap-3">
          {/* Brand Left / Back button */}
          <div className="flex items-center gap-2 min-w-0 z-10">
            {isAddPage ? (
              <button
                onClick={() => router.back()}
                className="w-8 h-8 sm:w-10 sm:h-10 -ms-1 flex items-center justify-center rounded-full text-on-surface hover:bg-surface-container-high transition-colors"
                aria-label="Back"
              >
                <span className="material-symbols-outlined text-[18px] sm:text-[20px]">arrow_back_ios_new</span>
              </button>
            ) : null}

            <Link href="/" className="flex items-center gap-1.5 sm:gap-2 group shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/masareef-logo.png"
                alt="Masareef"
                className="h-7 w-7 sm:h-8 sm:w-8 object-contain rounded-lg shadow-sm group-hover:scale-105 transition-transform shrink-0"
              />
              <span className="font-headline-sm text-headline-sm tracking-tight text-on-surface font-bold whitespace-nowrap">
                {isAddPage ? (language === "ar-eg" ? "إضافة" : "Add") : "Masareef"}
              </span>
            </Link>
          </div>

          {/* Dead-Center Cycle Selector */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-auto" ref={cycleMenuRef}>
            <button
              onClick={() => setShowCycleMenu((prev) => !prev)}
              className="flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-surface-container-high/90 text-on-surface hover:bg-surface-container-highest transition-all border border-white/5 active:scale-95 shadow-sm"
              title="Select Budget Cycle"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse shrink-0"></span>
              <span className="font-label-sm text-xs sm:text-label-sm text-on-surface font-semibold truncate max-w-[95px] sm:max-w-[160px]">
                {activeLabel}
              </span>
              <span className="material-symbols-outlined text-[15px] sm:text-[16px] text-on-surface-variant shrink-0">
                keyboard_arrow_down
              </span>
            </button>

            {/* Cycle Dropdown Popover */}
            {showCycleMenu && (
              <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 w-64 max-w-[calc(100vw-32px)] p-2 bg-surface-container-low border border-white/10 rounded-2xl shadow-2xl backdrop-blur-2xl z-50 flex flex-col gap-1 animate-in fade-in zoom-in-95 duration-150">
                <div className="px-3 py-1 text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                  {language === "ar-eg" ? "الدورات المالية" : "Budget Cycles"}
                </div>
                <div className="max-h-56 overflow-y-auto flex flex-col gap-1 no-scrollbar">
                  {cycles.map((c: BudgetCycle) => {
                    const isSelected = c.id === activeCycle?.id;
                    const label = c.mode === "monthly" && c.month
                      ? monthLabel(c.month)
                      : `${formatDate(c.startDate!)} – ${c.endDate ? formatDate(c.endDate) : "Ongoing"}`;
                    return (
                      <button
                        key={c.id}
                        onClick={() => {
                          setActiveCycle(c.id);
                          setShowCycleMenu(false);
                        }}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl text-start text-body-sm transition-colors ${
                          isSelected
                            ? "bg-primary-container text-on-primary-container font-semibold"
                            : "text-on-surface hover:bg-surface-container-high"
                        }`}
                      >
                        <span className="truncate">{label}</span>
                        {isSelected && (
                          <span className="material-symbols-outlined text-[18px]">check</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="border-t border-white/5 pt-1 mt-1">
                  <Link
                    href="/settings"
                    onClick={() => setShowCycleMenu(false)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-label-sm text-primary hover:bg-surface-container transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]">tune</span>
                    <span>{language === "ar-eg" ? "إدارة وتعديل الدورات" : "Manage Cycles"}</span>
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Right Controls: Avatar */}
          <div className="flex items-center gap-1.5 shrink-0 z-10 ms-auto">
            {/* Profile Avatar Button */}
            {status === "authenticated" ? (
              <button
                onClick={() => setShowProfile(true)}
                className="w-8 h-8 rounded-full overflow-hidden bg-primary-container text-on-primary-container flex items-center justify-center hover:opacity-90 active:scale-95 transition-all shadow-[0_0_12px_rgba(0,245,160,0.3)]"
                title={t.nav.profile}
              >
                {session.user?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={session.user.image} alt="avatar" className="w-full h-full object-cover" />
                ) : (
                  <span className="material-symbols-outlined text-on-primary-container text-[18px]">person</span>
                )}
              </button>
            ) : (
              <button
                onClick={() => void signIn()}
                className="w-8 h-8 rounded-full bg-surface-container-high text-on-surface flex items-center justify-center hover:bg-surface-container-highest active:scale-95 transition-all"
                title={t.nav.signIn}
              >
                <span className="material-symbols-outlined text-on-surface text-[18px]">person</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Profile Modal */}
      <ProfileModal isOpen={showProfile} onClose={() => setShowProfile(false)} />

      {/* Floating Bottom Navigation Bar */}
      <div className="fixed bottom-0 inset-x-0 w-full z-50 pb-safe pointer-events-none px-3 pb-3">
        <nav
          className="pointer-events-auto mx-auto max-w-lg bg-surface-container-low/90 backdrop-blur-2xl rounded-full px-3 py-1.5 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.85)] border border-white/8 flex items-center justify-between"
          role="navigation"
        >
          {/* Dashboard */}
          <Link
            href="/"
            className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] transition-colors ${
              pathname === "/"
                ? "text-primary-container font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ fontVariationSettings: pathname === "/" ? "'FILL' 1" : "'FILL' 0" }}
            >
              grid_view
            </span>
            <span className="font-label-sm text-[10px] mt-0.5">
              {language === "ar-eg" ? "الرئيسية" : "Home"}
            </span>
          </Link>

          {/* History */}
          <Link
            href="/history"
            className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] transition-colors ${
              pathname === "/history"
                ? "text-primary-container font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ fontVariationSettings: pathname === "/history" ? "'FILL' 1" : "'FILL' 0" }}
            >
              receipt_long
            </span>
            <span className="font-label-sm text-[10px] mt-0.5">
              {language === "ar-eg" ? "المعاملات" : "History"}
            </span>
          </Link>

          {/* Protruding Voice Action Button */}
          <div className="relative flex items-center justify-center -top-3.5 mx-0.5">
            <Link
              href="/add"
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-gradient-to-tr from-primary-fixed-dim via-primary-container to-primary text-on-primary-container flex items-center justify-center shadow-[0_0_24px_-4px_rgba(0,245,160,0.55)] hover:scale-105 active:scale-95 transition-transform"
              aria-label="Add Voice Expense"
            >
              <span className="material-symbols-outlined text-[24px] sm:text-[26px] text-on-primary-container" style={{ fontVariationSettings: "'FILL' 1" }}>
                mic
              </span>
            </Link>
          </div>

          {/* Commitments Quick Link */}
          <Link
            href="/commitments"
            className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] transition-colors ${
              pathname === "/commitments"
                ? "text-primary-container font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ fontVariationSettings: pathname === "/commitments" ? "'FILL' 1" : "'FILL' 0" }}
            >
              credit_card
            </span>
            <span className="font-label-sm text-[10px] mt-0.5">
              {language === "ar-eg" ? "الالتزامات" : "Bills"}
            </span>
          </Link>

          {/* Master Sheet Report Quick Link */}
          <Link
            href="/master-sheet"
            className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] transition-colors ${
              pathname === "/master-sheet"
                ? "text-primary-container font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ fontVariationSettings: pathname === "/master-sheet" ? "'FILL' 1" : "'FILL' 0" }}
            >
              analytics
            </span>
            <span className="font-label-sm text-[10px] mt-0.5">
              {language === "ar-eg" ? "التقرير" : "Report"}
            </span>
          </Link>

          {/* Settings */}
          <Link
            href="/settings"
            className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] transition-colors ${
              pathname === "/settings"
                ? "text-primary-container font-semibold"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ fontVariationSettings: pathname === "/settings" ? "'FILL' 1" : "'FILL' 0" }}
            >
              tune
            </span>
            <span className="font-label-sm text-[10px] mt-0.5">
              {language === "ar-eg" ? "الإعدادات" : "Settings"}
            </span>
          </Link>
        </nav>
      </div>
    </>
  );
}
