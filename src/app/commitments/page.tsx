"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  useStore,
  useInstallments,
  useRecurringExpenses,
  useGameyas,
  useCommitmentSummary,
} from "@/lib/store";
import { formatAmount } from "@/lib/types";
import { useTranslation } from "@/lib/i18n/context";

export default function CommitmentsPage() {
  const {
    state,
    createInstallment,
    payInstallment,
    deleteInstallment,
    createRecurringExpense,
    payRecurringExpense,
    deleteRecurringExpense,
    createGameya,
    payGameyaShare,
    deleteGameya,
  } = useStore();

  const installments = useInstallments();
  const recurring = useRecurringExpenses();
  const gameyas = useGameyas();
  const summary = useCommitmentSummary();
  const { t, language } = useTranslation();

  const [activeTab, setActiveTab] = useState<"installments" | "recurring" | "gameya">("installments");

  // Modal States
  const [showInstallmentModal, setShowInstallmentModal] = useState(false);
  const [showRecurringModal, setShowRecurringModal] = useState(false);
  const [showGameyaModal, setShowGameyaModal] = useState(false);

  // Form states - Installment
  const [instName, setInstName] = useState("");
  const [instTotal, setInstTotal] = useState("");
  const [instMonthly, setInstMonthly] = useState("");
  const [instMonths, setInstMonths] = useState("");
  const [instDueDay, setInstDueDay] = useState("1");
  const [instProvider, setInstProvider] = useState("");
  const [instCategory, setInstCategory] = useState("Lifestyle");
  const [instNotes, setInstNotes] = useState("");

  // Form states - Recurring
  const [recName, setRecName] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recCycle, setRecCycle] = useState("monthly");
  const [recDueDay, setRecDueDay] = useState("1");
  const [recCategory, setRecCategory] = useState("Lifestyle");

  // Form states - Gam'eya
  const [gamName, setGamName] = useState("");
  const [gamShare, setGamShare] = useState("");
  const [gamMonths, setGamMonths] = useState("");
  const [gamPayoutMonth, setGamPayoutMonth] = useState("1");
  const [gamPayoutAmount, setGamPayoutAmount] = useState("");

  const [payingId, setPayingId] = useState<string | null>(null);

  // Handle auto-calculating monthly if total and months are entered
  const handleInstTotalChange = (val: string) => {
    setInstTotal(val);
    const tot = parseFloat(val);
    const m = parseFloat(instMonths);
    if (tot > 0 && m > 0) {
      setInstMonthly(String(Math.round(tot / m)));
    }
  };

  const handleInstMonthsChange = (val: string) => {
    setInstMonths(val);
    const m = parseFloat(val);
    const tot = parseFloat(instTotal);
    if (tot > 0 && m > 0) {
      setInstMonthly(String(Math.round(tot / m)));
    }
  };

  const handleCreateInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    const tot = parseFloat(instTotal);
    const mon = parseFloat(instMonthly);
    const mths = parseInt(instMonths, 10);
    const due = parseInt(instDueDay, 10) || 1;
    if (!instName.trim() || !tot || !mon || !mths) return;

    await createInstallment({
      name: instName.trim(),
      totalAmount: tot,
      monthlyAmount: mon,
      totalMonths: mths,
      dueDay: due,
      provider: instProvider.trim() || undefined,
      category: instCategory || "Lifestyle",
      notes: instNotes.trim() || undefined,
    });

    setInstName("");
    setInstTotal("");
    setInstMonthly("");
    setInstMonths("");
    setInstProvider("");
    setInstNotes("");
    setShowInstallmentModal(false);
  };

  const handleCreateRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(recAmount);
    const due = parseInt(recDueDay, 10) || 1;
    if (!recName.trim() || !amt) return;

    await createRecurringExpense({
      name: recName.trim(),
      amount: amt,
      billingCycle: recCycle,
      dueDay: due,
      category: recCategory || "Lifestyle",
    });

    setRecName("");
    setRecAmount("");
    setShowRecurringModal(false);
  };

  const handleCreateGameya = async (e: React.FormEvent) => {
    e.preventDefault();
    const share = parseFloat(gamShare);
    const mths = parseInt(gamMonths, 10);
    const pMonth = parseInt(gamPayoutMonth, 10);
    const pAmount = parseFloat(gamPayoutAmount);
    if (!gamName.trim() || !share || !mths || !pMonth || !pAmount) return;

    await createGameya({
      name: gamName.trim(),
      monthlyShare: share,
      totalMonths: mths,
      payoutMonth: pMonth,
      payoutAmount: pAmount,
    });

    setGamName("");
    setGamShare("");
    setGamMonths("");
    setGamPayoutAmount("");
    setShowGameyaModal(false);
  };

  const handlePayInstallment = async (id: string) => {
    setPayingId(id);
    await payInstallment(id);
    setPayingId(null);
  };

  const handlePayRecurring = async (id: string) => {
    setPayingId(id);
    await payRecurringExpense(id);
    setPayingId(null);
  };

  const handlePayGameya = async (id: string) => {
    setPayingId(id);
    await payGameyaShare(id);
    setPayingId(null);
  };

  const now = new Date();
  const currentMonthNum = now.getMonth();
  const currentYearNum = now.getFullYear();
  const isPaidThisMonth = (iso?: string | null) => {
    if (!iso) return false;
    const d = new Date(iso);
    return d.getFullYear() === currentYearNum && d.getMonth() === currentMonthNum;
  };

  return (
    <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-4 px-4 pt-20 pb-32">
      {/* Header */}
      <section className="flex items-center justify-between">
        <div>
          <h1 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
            {t.commitments.title}
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            {t.commitments.subtitle}
          </p>
        </div>
        <Link
          href="/master-sheet"
          className="px-3 py-1.5 rounded-full bg-surface-container-high hover:bg-surface-bright text-primary font-label-sm text-label-sm border border-white/5 transition-colors flex items-center gap-1 shrink-0"
        >
          <span className="material-symbols-outlined text-[16px]">analytics</span>
          <span>{language === "ar-eg" ? "التقرير الشامل" : "Master Sheet"}</span>
        </Link>
      </section>

      {/* Summary Bento Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-surface-container p-4 flex flex-col justify-between h-28 relative overflow-hidden border border-white/5 shadow-md">
          <div className="absolute -right-4 -top-4 w-24 h-24 bg-primary-container/10 rounded-full blur-xl pointer-events-none"></div>
          <div className="flex items-center gap-1.5 text-primary-container">
            <span className="material-symbols-outlined text-[18px]">credit_card</span>
            <h3 className="font-label-sm text-label-sm font-semibold uppercase tracking-wider">
              {t.commitments.summaryTotalMonthly}
            </h3>
          </div>
          <div>
            <span className="font-tabular-balance text-headline-sm font-bold text-on-surface">
              {formatAmount(summary.totalMonthly)}{" "}
              <span className="text-sm font-normal text-on-surface-variant font-tabular-item">{state.currency}</span>
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container p-4 flex flex-col justify-between h-28 border border-white/5 shadow-md">
          <span className="font-label-sm text-label-sm font-semibold text-on-surface-variant uppercase">
            {t.commitments.summaryInstallments}
          </span>
          <div>
            <span className="font-tabular-balance text-headline-sm font-bold text-secondary">
              {formatAmount(summary.installmentsMonthly)}{" "}
              <span className="text-sm font-normal text-on-surface-variant font-tabular-item">{state.currency}</span>
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container p-4 flex flex-col justify-between h-28 border border-white/5 shadow-md">
          <span className="font-label-sm text-label-sm font-semibold text-on-surface-variant uppercase">
            {t.commitments.summaryBills}
          </span>
          <div>
            <span className="font-tabular-balance text-headline-sm font-bold text-tertiary">
              {formatAmount(summary.recurringMonthly)}{" "}
              <span className="text-sm font-normal text-on-surface-variant font-tabular-item">{state.currency}</span>
            </span>
          </div>
        </div>
      </section>

      {/* Tab Navigation */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-1 border-b border-white/5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          <button
            onClick={() => setActiveTab("installments")}
            className={`px-3 py-1.5 rounded-full font-label-sm text-label-sm font-semibold transition-all shrink-0 ${
              activeTab === "installments"
                ? "bg-primary-container text-on-primary-container shadow-[0_0_12px_rgba(0,245,160,0.3)]"
                : "text-on-surface-variant hover:text-on-surface bg-surface-container-low"
            }`}
          >
            {t.commitments.tabInstallments} ({installments.length})
          </button>
          <button
            onClick={() => setActiveTab("recurring")}
            className={`px-3 py-1.5 rounded-full font-label-sm text-label-sm font-semibold transition-all shrink-0 ${
              activeTab === "recurring"
                ? "bg-primary-container text-on-primary-container shadow-[0_0_12px_rgba(0,245,160,0.3)]"
                : "text-on-surface-variant hover:text-on-surface bg-surface-container-low"
            }`}
          >
            {t.commitments.tabRecurring} ({recurring.length})
          </button>
          <button
            onClick={() => setActiveTab("gameya")}
            className={`px-3 py-1.5 rounded-full font-label-sm text-label-sm font-semibold transition-all shrink-0 ${
              activeTab === "gameya"
                ? "bg-primary-container text-on-primary-container shadow-[0_0_12px_rgba(0,245,160,0.3)]"
                : "text-on-surface-variant hover:text-on-surface bg-surface-container-low"
            }`}
          >
            {t.commitments.tabGameya} ({gameyas.length})
          </button>
        </div>

        {/* Add Button for Active Tab */}
        {activeTab === "installments" && (
          <button
            onClick={() => setShowInstallmentModal(true)}
            className="self-start sm:self-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-secondary text-on-secondary font-label-sm text-label-sm font-bold hover:brightness-110 active:scale-95 transition-all shadow-md shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>{t.commitments.addInstallment}</span>
          </button>
        )}
        {activeTab === "recurring" && (
          <button
            onClick={() => setShowRecurringModal(true)}
            className="self-start sm:self-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-secondary text-on-secondary font-label-sm text-label-sm font-bold hover:brightness-110 active:scale-95 transition-all shadow-md shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>{t.commitments.addRecurring}</span>
          </button>
        )}
        {activeTab === "gameya" && (
          <button
            onClick={() => setShowGameyaModal(true)}
            className="self-start sm:self-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-secondary text-on-secondary font-label-sm text-label-sm font-bold hover:brightness-110 active:scale-95 transition-all shadow-md shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>{t.commitments.addGameya}</span>
          </button>
        )}
      </section>

      {/* Tab 1: Installments (الأقساط) */}
      {activeTab === "installments" && (
        <section className="flex flex-col gap-4">
          {installments.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center glass-card rounded-2xl p-6">
              <span className="material-symbols-outlined text-[48px] text-on-surface-variant/40">
                credit_score
              </span>
              <p className="font-title-md text-title-md text-on-surface">
                {t.commitments.noInstallments}
              </p>
              <button
                onClick={() => setShowInstallmentModal(true)}
                className="mt-2 px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110 transition-all"
              >
                {t.commitments.addInstallment}
              </button>
            </div>
          ) : (
            installments.map((inst) => {
              const percent = Math.min(100, Math.round((inst.paidMonths / inst.totalMonths) * 100));
              const remainingMonths = Math.max(0, inst.totalMonths - inst.paidMonths);
              const remainingAmount = Math.max(0, inst.totalAmount - inst.paidMonths * inst.monthlyAmount);
              const paidThisM = isPaidThisMonth(inst.lastPaidDate);
              const isCompleted = inst.status === "completed" || inst.paidMonths >= inst.totalMonths;

              return (
                <div
                  key={inst.id}
                  className={`glass-card rounded-2xl p-5 flex flex-col gap-3 transition-all ${
                    isCompleted ? "opacity-75 border-secondary/30" : ""
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-title-md text-title-md text-on-surface font-semibold">
                          {inst.name}
                        </h4>
                        {inst.provider && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/20 text-primary font-medium">
                            {inst.provider}
                          </span>
                        )}
                        {isCompleted && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-secondary/20 text-secondary font-bold">
                            {t.commitments.completedBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-on-surface-variant mt-0.5">
                        {t.commitments.installmentProgress
                          .replace("{paid}", String(inst.paidMonths))
                          .replace("{total}", String(inst.totalMonths))}{" "}
                        ·{" "}
                        <span className="text-secondary font-semibold">
                          {formatAmount(inst.monthlyAmount)} {state.currency} / شهر
                        </span>
                      </p>
                    </div>

                    <button
                      onClick={() => deleteInstallment(inst.id)}
                      className="text-on-surface-variant/40 hover:text-error transition-colors p-1"
                      title={t.common.delete}
                    >
                      <span className="material-symbols-outlined text-[20px]">delete</span>
                    </button>
                  </div>

                  {/* Progress Bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-[12px] text-on-surface-variant font-medium">
                      <span>{percent}% سددت</span>
                      <span>
                        {remainingMonths > 0
                          ? t.commitments.installmentRemainingMonths
                              .replace("{months}", String(remainingMonths))
                              .replace("{amount}", formatAmount(remainingAmount))
                          : "تم السداد بالكامل 🎉"}
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500 bg-gradient-to-r from-primary to-secondary"
                        style={{ width: `${percent}%` }}
                      ></div>
                    </div>
                  </div>

                  {/* Footer & Pay Action */}
                  <div className="flex items-center justify-between pt-2 border-t border-outline-variant/20 mt-1">
                    <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
                      <span className="material-symbols-outlined text-[16px]">calendar_today</span>
                      <span>
                        {t.commitments.installmentDueDay.replace("{day}", String(inst.dueDay))}
                      </span>
                    </div>

                    {!isCompleted && (
                      <button
                        onClick={() => handlePayInstallment(inst.id)}
                        disabled={payingId === inst.id || paidThisM}
                        className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full font-label-caps text-label-caps font-bold transition-all ${
                          paidThisM
                            ? "bg-secondary/20 text-secondary cursor-default"
                            : "bg-primary text-on-primary hover:brightness-110 active:scale-95 shadow-md"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {paidThisM ? "check_circle" : "check"}
                        </span>
                        {payingId === inst.id
                          ? t.common.loading
                          : paidThisM
                          ? t.dashboard.paidBadge
                          : t.commitments.payMonthAction}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Tab 2: Recurring Expenses (فواتير واشتراكات) */}
      {activeTab === "recurring" && (
        <section className="flex flex-col gap-4">
          {recurring.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center glass-card rounded-2xl p-6">
              <span className="material-symbols-outlined text-[48px] text-on-surface-variant/40">
                receipt
              </span>
              <p className="font-title-md text-title-md text-on-surface">
                {t.commitments.noRecurring}
              </p>
              <button
                onClick={() => setShowRecurringModal(true)}
                className="mt-2 px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110 transition-all"
              >
                {t.commitments.addRecurring}
              </button>
            </div>
          ) : (
            recurring.map((rec) => {
              const paidThisM = isPaidThisMonth(rec.lastPaidDate);

              return (
                <div
                  key={rec.id}
                  className="glass-card rounded-2xl p-5 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-tertiary/20 flex items-center justify-center text-tertiary flex-shrink-0">
                      <span className="material-symbols-outlined text-[22px]">receipt_long</span>
                    </div>
                    <div>
                      <h4 className="font-title-md text-[16px] text-on-surface font-semibold">
                        {rec.name}
                      </h4>
                      <p className="text-[12px] text-on-surface-variant">
                        {formatAmount(rec.amount)} {state.currency} ·{" "}
                        {rec.billingCycle === "yearly"
                          ? t.commitments.recurringCycleYearly
                          : rec.billingCycle === "weekly"
                          ? t.commitments.recurringCycleWeekly
                          : t.commitments.recurringCycleMonthly}{" "}
                        · {t.commitments.recurringDueAlert.replace("{day}", String(rec.dueDay))}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      onClick={() => handlePayRecurring(rec.id)}
                      disabled={payingId === rec.id || paidThisM}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-label-caps text-label-caps font-bold transition-all ${
                        paidThisM
                          ? "bg-secondary/20 text-secondary cursor-default"
                          : "bg-primary text-on-primary hover:brightness-110 active:scale-95 shadow-md"
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {paidThisM ? "check_circle" : "check"}
                      </span>
                      {paidThisM ? t.dashboard.paidBadge : t.commitments.payBillAction}
                    </button>

                    <button
                      onClick={() => deleteRecurringExpense(rec.id)}
                      className="text-on-surface-variant/40 hover:text-error transition-colors p-1"
                      title={t.common.delete}
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Tab 3: Gam'eyas (الجمعيات المصرية) */}
      {activeTab === "gameya" && (
        <section className="flex flex-col gap-4">
          {gameyas.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center glass-card rounded-2xl p-6">
              <span className="material-symbols-outlined text-[48px] text-on-surface-variant/40">
                diversity_3
              </span>
              <p className="font-title-md text-title-md text-on-surface">
                {t.commitments.noGameya}
              </p>
              <button
                onClick={() => setShowGameyaModal(true)}
                className="mt-2 px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110 transition-all"
              >
                {t.commitments.addGameya}
              </button>
            </div>
          ) : (
            gameyas.map((gam) => {
              const paidThisM = isPaidThisMonth(gam.lastPaidDate);
              const percent = Math.min(100, Math.round((gam.paidMonths / gam.totalMonths) * 100));

              return (
                <div key={gam.id} className="glass-card rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-title-md text-title-md text-on-surface font-semibold">
                          {gam.name}
                        </h4>
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                            gam.isReceived
                              ? "bg-secondary/20 text-secondary"
                              : "bg-tertiary/20 text-tertiary"
                          }`}
                        >
                          {gam.isReceived
                            ? t.commitments.gameyaReceivedBadge
                            : t.commitments.gameyaNotReceivedBadge}
                        </span>
                      </div>
                      <p className="text-[13px] text-on-surface-variant mt-0.5">
                        {t.commitments.gameyaShare.replace("{amount}", formatAmount(gam.monthlyShare))}{" "}
                        · {t.commitments.gameyaPayoutTurn.replace("{month}", String(gam.payoutMonth))}{" "}
                        ·{" "}
                        <span className="font-semibold text-primary">
                          {t.commitments.gameyaPayoutAmount.replace("{amount}", formatAmount(gam.payoutAmount))}
                        </span>
                      </p>
                    </div>

                    <button
                      onClick={() => deleteGameya(gam.id)}
                      className="text-on-surface-variant/40 hover:text-error transition-colors p-1"
                      title={t.common.delete}
                    >
                      <span className="material-symbols-outlined text-[20px]">delete</span>
                    </button>
                  </div>

                  {/* Progress Bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-[12px] text-on-surface-variant font-medium">
                      <span>
                        سددت {gam.paidMonths} من {gam.totalMonths} شهر
                      </span>
                      <span>{percent}%</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500 bg-gradient-to-r from-tertiary to-secondary"
                        style={{ width: `${percent}%` }}
                      ></div>
                    </div>
                  </div>

                  {/* Pay action */}
                  <div className="flex items-center justify-end pt-2 border-t border-outline-variant/20">
                    <button
                      onClick={() => handlePayGameya(gam.id)}
                      disabled={payingId === gam.id || paidThisM || gam.paidMonths >= gam.totalMonths}
                      className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full font-label-caps text-label-caps font-bold transition-all ${
                        paidThisM
                          ? "bg-secondary/20 text-secondary cursor-default"
                          : "bg-primary text-on-primary hover:brightness-110 active:scale-95 shadow-md"
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {paidThisM ? "check_circle" : "check"}
                      </span>
                      {paidThisM ? t.dashboard.paidBadge : t.commitments.gameyaPayShareAction}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Modal: Add Installment */}
      {showInstallmentModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card bg-surface-container border border-outline-variant rounded-2xl p-6 w-[92vw] max-w-lg shadow-2xl flex flex-col gap-4 mx-auto my-auto relative z-10 flex-shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="font-title-md text-title-md text-on-surface font-bold">
                {t.commitments.modalAddInstallmentTitle}
              </h3>
              <button
                onClick={() => setShowInstallmentModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateInstallment} className="flex flex-col gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                  اسم القسط / السلعة
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.commitments.namePlaceholder}
                  value={instName}
                  onChange={(e) => setInstName(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.totalAmountLabel}
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="12000"
                    value={instTotal}
                    onChange={(e) => handleInstTotalChange(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.totalMonthsLabel}
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="12"
                    value={instMonths}
                    onChange={(e) => handleInstMonthsChange(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.monthlyAmountLabel}
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="1000"
                    value={instMonthly}
                    onChange={(e) => setInstMonthly(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.dueDayLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={instDueDay}
                    onChange={(e) => setInstDueDay(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                  {t.commitments.providerLabel}
                </label>
                <input
                  type="text"
                  placeholder={t.commitments.providerPlaceholder}
                  value={instProvider}
                  onChange={(e) => setInstProvider(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInstallmentModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface font-label-caps text-label-caps"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Recurring Bill */}
      {showRecurringModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card bg-surface-container border border-outline-variant rounded-2xl p-6 w-[92vw] max-w-lg shadow-2xl flex flex-col gap-4 mx-auto my-auto relative z-10 flex-shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="font-title-md text-title-md text-on-surface font-bold">
                {t.commitments.modalAddRecurringTitle}
              </h3>
              <button
                onClick={() => setShowRecurringModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateRecurring} className="flex flex-col gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                  اسم الفاتورة أو الاشتراك
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثلاً: نت منزلي WE، اشتراك الجيم"
                  value={recName}
                  onChange={(e) => setRecName(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    المبلغ ({state.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="350"
                    value={recAmount}
                    onChange={(e) => setRecAmount(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    يوم السداد في الشهر
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={recDueDay}
                    onChange={(e) => setRecDueDay(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRecurringModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface font-label-caps text-label-caps"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Gam'eya */}
      {showGameyaModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-card bg-surface-container border border-outline-variant rounded-2xl p-6 w-[92vw] max-w-lg shadow-2xl flex flex-col gap-4 mx-auto my-auto relative z-10 flex-shrink-0">
            <div className="flex items-center justify-between">
              <h3 className="font-title-md text-title-md text-on-surface font-bold">
                {t.commitments.modalAddGameyaTitle}
              </h3>
              <button
                onClick={() => setShowGameyaModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleCreateGameya} className="flex flex-col gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                  اسم الجمعية
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثلاً: جمعية الشغل، جمعية ماما"
                  value={gamName}
                  onChange={(e) => setGamName(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.shareAmountLabel}
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="2000"
                    value={gamShare}
                    onChange={(e) => {
                      setGamShare(e.target.value);
                      const s = parseFloat(e.target.value);
                      const m = parseFloat(gamMonths);
                      if (s > 0 && m > 0) setGamPayoutAmount(String(s * m));
                    }}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    عدد الشهور
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="10"
                    value={gamMonths}
                    onChange={(e) => {
                      setGamMonths(e.target.value);
                      const m = parseFloat(e.target.value);
                      const s = parseFloat(gamShare);
                      if (s > 0 && m > 0) setGamPayoutAmount(String(s * m));
                    }}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.payoutMonthLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    required
                    placeholder="5"
                    value={gamPayoutMonth}
                    onChange={(e) => setGamPayoutMonth(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-on-surface-variant mb-1">
                    {t.commitments.payoutAmountLabel}
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="20000"
                    value={gamPayoutAmount}
                    onChange={(e) => setGamPayoutAmount(e.target.value)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-xl px-3 py-2 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGameyaModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-outline-variant text-on-surface font-label-caps text-label-caps"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-primary text-on-primary font-label-caps text-label-caps font-bold hover:brightness-110"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
