"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import {
  Dialog,
  Icon,
  Money,
  PageHeading,
  SectionHeading,
  categoryLabel,
} from "@/components/ui/Daftar";
import { useToast } from "@/components/ui/Toast";
import {
  AmountField,
  LedgerForm,
  InputError,
  fieldText,
  useWords,
} from "@/components/LedgerForm";
import { LegacyRecovery } from "@/components/LegacyRecovery";
import { InstallPrompt } from "@/components/InstallPrompt";
import {
  archiveCategory,
  createCategory,
  hardDeleteCategory,
  mergeCategories,
  reorderCategories,
  updateCategory,
} from "@/lib/actions";
import { createWallet, deleteWallet, updateWallet } from "@/lib/wallets";
import { cairoDate } from "@/lib/finance";
import {
  confirmLedgerCurrency,
  deleteUserAccount,
  getAccountSettings,
  resetLedgerData,
  saveAccountSettings,
  setIntegrationKey,
  setAccountAvatar,
  updateReminderPreference,
} from "@/lib/account-actions";
import { clearUserOfflineCache } from "@/lib/offline-cache";
import { useTranslation } from "@/lib/i18n/context";
import { localizeError } from "@/lib/i18n/error-messages";
import { useTheme } from "@/lib/theme";
import { useStore } from "@/lib/store";
import type { CategoryRecord, WalletRecord, WalletType } from "@/lib/types";
import "../account-plan.css";

type Settings = Awaited<ReturnType<typeof getAccountSettings>>;
type AccountPanel =
  | "profile"
  | "photo"
  | "category"
  | "editCategory"
  | "wallet"
  | "groq"
  | "gemini"
  | "resetLedger"
  | "deleteAccount"
  | null;

const CURRENCY_OPTIONS = ["EGP", "USD", "EUR", "SAR", "AED", "KWD", "GBP"];

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function AccountPage() {
  const { data: session, update } = useSession();
  const {
    overview,
    userId,
    revision,
    discreetMode,
    setDiscreetMode,
    mutate,
    loading,
    error: overviewError,
    refresh,
  } = useStore();
  const { language, isRTL: ar, setLanguage } = useTranslation();
  const { showToast } = useToast();
  const { theme, setTheme } = useTheme();
  const w = useWords();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState<AccountPanel>(null);
  const [editingCategory, setEditingCategory] = useState<CategoryRecord | null>(
    null,
  );
  const [editingWallet, setEditingWallet] = useState<WalletRecord | null>(null);
  const [walletTypeForm, setWalletTypeForm] = useState<WalletType>("cash");
  const [walletDefaultForm, setWalletDefaultForm] = useState(false);
  const [pushStatus, setPushStatus] = useState<{
    configured: boolean;
    publicKey: string | null;
    subscribed: boolean;
  } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [catError, setCatError] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [dangerInput, setDangerInput] = useState("");
  const [dangerBusy, setDangerBusy] = useState(false);
  const [dangerError, setDangerError] = useState("");
  const keyInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  const [changing, setChanging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const close = () => {
    setPanel(null);
    setEditingCategory(null);
    setEditingWallet(null);
    setMergeTargetId("");
    setCatError("");
    setKeyInput("");
    setTestResult(null);
    setDangerInput("");
    setDangerError("");
  };

  useEffect(() => {
    let live = true;
    if (userId) {
      getAccountSettings(userId)
        .then((value) => {
          if (live) {
            setSettings(value);
            setFailed(false);
          }
        })
        .catch(() => {
          if (live) setFailed(true);
        });
      fetch("/api/push/subscribe", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (live && data && typeof data.configured === "boolean") {
            setPushStatus(data);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [userId, attempt, revision]);

  const change = useCallback(
    async (fn: () => Promise<unknown>) => {
      if (changing) return;
      setChanging(true);
      setNotice("");
      try {
        await fn();
      } catch {
        setNotice(
          w(
            "The change could not be saved. Please retry.",
            "مقدرناش نحفظ التغيير. جرّب تاني.",
          ),
        );
      } finally {
        setChanging(false);
      }
    },
    [changing, w],
  );
  const signout = async () => {
    try {
      sessionStorage.removeItem("masareef:tab-owner");
      sessionStorage.removeItem("masareef-signin-pending");
      localStorage.removeItem("masareef:last-owner");
      if (userId) await clearUserOfflineCache(userId).catch(() => undefined);
      if (typeof caches !== "undefined") {
        await caches.delete("masareef-pages-v1").catch(() => undefined);
      }
    } catch {}
    await signOut({ callbackUrl: "/auth/signin" });
  };
  const exportCsv = async () => {
    if (exporting || !userId) return;
    setExporting(true);
    setNotice("");
    try {
      const response = await fetch(
        "/api/transactions/export?" +
          new URLSearchParams({ language, ownerId: userId }),
        { cache: "no-store" },
      );
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("csv")
      )
        throw new Error("Export failed");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Masareef_" + cairoDate() + ".csv";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setNotice(
        w(
          "Could not export your ledger. Try again.",
          "مقدرناش نصدّر الدفتر. جرّب تاني.",
        ),
      );
    } finally {
      setExporting(false);
    }
  };
  const downloadBackup = async () => {
    if (backingUp || !userId) return;
    setBackingUp(true);
    setNotice("");
    try {
      const response = await fetch("/api/account/backup", { cache: "no-store" });
      if (!response.ok) throw new Error("Backup failed");
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Masareef-backup_" + cairoDate() + ".json";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setNotice(
        w(
          "Could not download backup. Try again.",
          "مقدرناش نحمّل النسخة الاحتياطية. جرّب تاني.",
        ),
      );
    } finally {
      setBackingUp(false);
    }
  };
  const testIntegrationKey = async (provider: "groq" | "gemini") => {
    if (testingKey) return;
    const candidate = keyInputRef.current?.value.trim() || keyInput.trim();
    if (!candidate && !settings?.integrations[provider]) {
      setTestResult({
        ok: false,
        text: w(
          "Enter an API key of at least 10 characters first.",
          "اكتب مفتاح API من ١٠ حروف على الأقل الأول.",
        ),
      });
      return;
    }
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(candidate.length >= 10 ? { key: candidate } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
      };
      if (json.ok) {
        setTestResult({
          ok: true,
          text: w("Key is valid and ready to use.", "المفتاح شغّال وجاهز للاستخدام."),
        });
      } else if (json.code === "invalid_key") {
        setTestResult({
          ok: false,
          text: w(
            "This key was rejected by the provider (401/403).",
            "الخدمة رفضت المفتاح ده (401/403).",
          ),
        });
      } else {
        setTestResult({
          ok: false,
          text: w(
            "Could not verify the key right now.",
            "مقدرناش نتحقق من المفتاح دلوقتي.",
          ),
        });
      }
    } catch {
      setTestResult({
        ok: false,
        text: w(
          "Network error while testing the key.",
          "حصلت مشكلة في الاتصال وقت اختبار المفتاح.",
        ),
      });
    } finally {
      setTestingKey(false);
    }
  };
  const moveCategory = async (index: number, delta: -1 | 1) => {
    if (!overview) return;
    const list = [...overview.categories];
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= list.length) return;
    const [moved] = list.splice(index, 1);
    list.splice(targetIndex, 0, moved);
    await change(() =>
      mutate((ledger) =>
        reorderCategories(
          list.map((c) => c.id),
          ledger,
        ),
      ),
    );
  };
  const walletTypeLabel = (type: WalletType) => {
    switch (type) {
      case "cash":
        return w("Cash", "كاش");
      case "bank":
        return w("Bank", "بنك");
      case "credit_card":
        return w("Credit card", "كارت ائتمان");
      case "instapay":
        return w("InstaPay", "إنستاباي");
      case "vodafone_cash":
        return w("Vodafone Cash", "فودافون كاش");
    }
  };
  const toggleWebPush = async (enable: boolean) => {
    if (pushBusy || !pushStatus?.configured || !pushStatus.publicKey) return;
    setPushBusy(true);
    setNotice("");
    try {
      if (enable) {
        if (
          typeof window === "undefined" ||
          !("serviceWorker" in navigator) ||
          !("PushManager" in window) ||
          !("Notification" in window)
        ) {
          throw new Error(
            w(
              "Push notifications are not supported in this browser.",
              "الإشعارات الفورية مش مدعومة في المتصفح ده.",
            ),
          );
        }
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          throw new Error(
            w(
              "Notification permission was not granted.",
              "ما تمش السماح بالإشعارات.",
            ),
          );
        }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushStatus.publicKey),
        });
        const res = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
        if (!res.ok) throw new Error("Subscribe failed");
        await mutate((ledger) =>
          updateReminderPreference({ pushEnabled: true }, ledger),
        );
        setPushStatus((prev) => (prev ? { ...prev, subscribed: true } : prev));
        showToast({
          message: w("Push notifications enabled.", "تم تفعيل إشعارات المتصفح."),
        });
      } else {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready.catch(() => null);
          const sub = await reg?.pushManager.getSubscription().catch(() => null);
          if (sub) await sub.unsubscribe().catch(() => undefined);
        }
        await fetch("/api/push/subscribe", { method: "DELETE" });
        await mutate((ledger) =>
          updateReminderPreference({ pushEnabled: false }, ledger),
        );
        setPushStatus((prev) => (prev ? { ...prev, subscribed: false } : prev));
        showToast({
          message: w("Push notifications disabled.", "تم إيقاف إشعارات المتصفح."),
        });
      }
    } catch (err) {
      setNotice(
        localizeError(
          err,
          ar,
          w("Could not update push subscription.", "مقدرناش نحدّث إعداد الإشعارات."),
        ),
      );
    } finally {
      setPushBusy(false);
    }
  };
  const remPref = overview?.reminderPreference ?? {
    inAppEnabled: true,
    pushEnabled: false,
    emailDigestEnabled: false,
    daysBefore: 3,
    dailyBudgetAlert: true,
  };
  const wallets = overview?.wallets ?? [];
  const saveProfile = async (value: FormData) => {
    const name = fieldText(value, "name");
    const currency = fieldText(value, "currency");
    const result = await mutate((ledger) =>
      saveAccountSettings(
        {
          name: name || null,
          ...(currency && currency !== settings?.currency ? { currency } : {}),
        },
        ledger,
      ),
    );
    setSettings(result);
    await update();
  };
  const activeCategoryCount = overview
    ? overview.categories.filter((c) => !c.archived).length
    : 0;
  return (
    <main className="page account-page">
      <PageHeading
        title={w("Account", "الحساب")}
        detail={session?.user?.email ?? undefined}
      />
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {settings?.currencyNeedsReview && (
        <section id="currency" className="notice" aria-live="polite">
          <p>
            {w(
              "Your old ledger could change currency labels. Confirm that these historical amounts were recorded in",
              "الدفتر القديم كان بيسمح بتغيير اسم العملة. أكّد إن المبالغ القديمة متسجلة بعملة",
            )}{" "}
            <bdi>{settings.currency}</bdi>.
          </p>
          <div className="row">
            <button
              className="text-action"
              disabled={changing}
              onClick={() =>
                change(async () =>
                  setSettings(
                    await mutate((ledger) =>
                      confirmLedgerCurrency(settings.currency, ledger),
                    ),
                  ),
                )
              }
            >
              {w("Confirm ledger currency", "أكّد عملة الدفتر")}
            </button>
            <a
              className="text-action"
              href={
                "/api/transactions/export?ownerId=" +
                encodeURIComponent(userId ?? "")
              }
              download
            >
              {w("Export for review", "تنزيل للمراجعة")}
            </a>
          </div>
        </section>
      )}
      {failed && (
        <p role="status" className="notice">
          {w("Your account could not be loaded.", "مقدرناش نحمّل حسابك.")}{" "}
          <button
            className="text-action"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {w("Retry", "حاول تاني")}
          </button>
        </p>
      )}
      <div className="account-columns">
        <div>
          <section
            id={settings?.currencyNeedsReview ? undefined : "currency"}
            className="section"
          >
            <SectionHeading title={w("Profile", "الملف الشخصي")} />
            {settings ? (
              <div className="account-line">
                <div className="profile-line">
                  <button
                    className="profile-stamp"
                    aria-label={w("Change photo", "تغيير الصورة")}
                    onClick={() => setPanel("photo")}
                  >
                    {settings.image ? (
                      <Image
                        unoptimized
                        alt=""
                        width={48}
                        height={48}
                        src={settings.image}
                      />
                    ) : (
                      <Icon name="user" size={25} />
                    )}
                  </button>
                  <div>
                    <strong>{settings.name || session?.user?.email}</strong>
                    <small>
                      {settings.currency} ·{" "}
                      {w("Ledger currency", "عملة الدفتر")}
                    </small>
                  </div>
                </div>
                <button
                  className="text-action"
                  onClick={() => setPanel("profile")}
                >
                  {w("Edit", "تعديل")}
                </button>
              </div>
            ) : (
              !failed && (
                <p className="muted">
                  {w("Loading profile…", "بنحمّل الملف…")}
                </p>
              )
            )}
          </section>
          <section className="section">
            <SectionHeading
              title={w("Language and appearance", "اللغة والمظهر")}
            />
            <div className="account-line">
              <strong>{w("Language", "اللغة")}</strong>
              <div
                className="mode-tabs"
                role="group"
                aria-label={w("Language", "اللغة")}
              >
                <button
                  disabled={changing}
                  aria-pressed={language === "ar-eg"}
                  onClick={() => change(async () => setLanguage("ar-eg"))}
                  lang="ar-EG"
                >
                  عربي
                </button>
                <button
                  disabled={changing}
                  aria-pressed={language === "en"}
                  onClick={() => change(async () => setLanguage("en"))}
                  lang="en"
                >
                  English
                </button>
              </div>
            </div>
            <div className="account-line">
              <strong>{w("Appearance", "المظهر")}</strong>
              <div
                className="mode-tabs"
                role="group"
                aria-label={w("Appearance", "المظهر")}
              >
                <button
                  disabled={changing}
                  aria-pressed={theme === "light"}
                  onClick={() => change(async () => setTheme("light"))}
                >
                  <Icon name="sun" size={16} />
                  {w("Paper", "ورق")}
                </button>
                <button
                  disabled={changing}
                  aria-pressed={theme === "dark"}
                  onClick={() => change(async () => setTheme("dark"))}
                >
                  <Icon name="moon" size={16} />
                  {w("Dark", "ليلي")}
                </button>
              </div>
            </div>
            <div className="account-line">
              <div>
                <strong>{w("Discreet mode", "وضع الخصوصية")}</strong>
                <small>
                  {w(
                    "Mask amounts until you tap to peek",
                    "إخفاء المبالغ لحد ما تضغط عليها",
                  )}
                </small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={discreetMode}
                className={"pill-btn" + (discreetMode ? " active" : "")}
                disabled={changing}
                onClick={() => change(() => setDiscreetMode(!discreetMode))}
              >
                <Icon name={discreetMode ? "eyeOff" : "eye"} size={16} />
                {discreetMode ? w("Hidden", "مخفي") : w("Visible", "ظاهر")}
              </button>
            </div>
          </section>
          <section className="section" id="voice">
            <SectionHeading
              title={w("Voice providers", "خدمات التسجيل الصوتي")}
            />
            <p className="section-note">
              {w(
                "Voice notes work automatically using Masareef's built-in service. Connecting your own key is optional for higher limits.",
                "التسجيل الصوتي شغّال تلقائياً بالخدمة المدمجة في مصاريف. ربط مفتاحك الشخصي اختياري لو حابب حدود استخدام أكبر.",
              )}
            </p>
            {settings &&
              (["groq", "gemini"] as const).map((p) => (
                <div className="account-line" key={p}>
                  <div>
                    <strong dir="ltr">
                      {p === "groq" ? "Groq" : "Gemini"}
                    </strong>
                    <small>
                      <span
                        className={
                          "badge " +
                          (settings.integrations[p]
                            ? "badge-good"
                            : "badge-muted")
                        }
                      >
                        {settings.integrations[p]
                          ? w("Connected", "متصل")
                          : w("No key saved", "مفيش مفتاح محفوظ")}
                      </span>
                    </small>
                  </div>
                  <button
                    className="text-action"
                    onClick={() => {
                      setKeyInput("");
                      setTestResult(null);
                      setPanel(p);
                    }}
                  >
                    {settings.integrations[p]
                      ? w("Manage key", "إدارة المفتاح")
                      : w("Connect", "ربط")}
                  </button>
                </div>
              ))}
          </section>
          <section className="section">
            <SectionHeading title={w("Bank messages", "رسائل البنك")} />
            <div className="account-line">
              <span>{w("Connected phones", "الموبايلات المربوطة")}</span>
              <Link href="/pending#devices" className="text-action">
                {w("Manage phones", "إدارة الموبايلات")}
              </Link>
            </div>
          </section>
          <section className="section" id="wallets">
            <SectionHeading
              title={w("Wallets", "المحافظ والحسابات")}
              action={
                overview && (
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => {
                      setEditingWallet(null);
                      setWalletTypeForm("cash");
                      setWalletDefaultForm(wallets.length === 0);
                      setPanel("wallet");
                    }}
                  >
                    {w("Add wallet", "إضافة محفظة")}
                  </button>
                )
              }
            />
            {wallets.length === 0 ? (
              <p className="muted">
                {w(
                  "Optionally track balances across cash, bank accounts, cards, InstaPay, or Vodafone Cash.",
                  "تقدر تتابع رصيد الكاش أو البنك أو الكروت أو إنستاباي أو فودافون كاش (اختياري).",
                )}
              </p>
            ) : (
              <ul className="account-list">
                {wallets.map((wl) => (
                  <li className="account-line" key={wl.id}>
                    <div>
                      <strong className="row" style={{ gap: "0.4rem" }}>
                        <bdi>{wl.name}</bdi>
                        <span className="badge badge-muted">
                          {walletTypeLabel(wl.type)}
                        </span>
                        {wl.isDefault && (
                          <span className="badge badge-accent">
                            {w("Default", "أساسية")}
                          </span>
                        )}
                      </strong>
                      <small>
                        <Money
                          amount={wl.balance}
                          currency={overview?.currency || "EGP"}
                        />
                        {wl.type === "credit_card" &&
                          wl.statementBalance !== null && (
                            <>
                              {" "}
                              · {w("Statement", "كشف الحساب")}{" "}
                              <Money
                                amount={wl.statementBalance}
                                currency={overview?.currency || "EGP"}
                              />
                            </>
                          )}
                      </small>
                    </div>
                    <div className="row" style={{ gap: "0.35rem" }}>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => {
                          setEditingWallet(wl);
                          setWalletTypeForm(wl.type);
                          setWalletDefaultForm(wl.isDefault);
                          setPanel("wallet");
                        }}
                      >
                        {w("Edit", "تعديل")}
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={changing}
                        onClick={() =>
                          change(() =>
                            mutate((ledger) => deleteWallet(wl.id, ledger)),
                          )
                        }
                      >
                        {w("Archive", "أرشفة")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="section" id="reminders">
            <SectionHeading title={w("Reminders", "التذكيرات والتنبيهات")} />
            <div className="reminder-row">
              <div>
                <strong>{w("In-app reminders", "تنبيهات جوه التطبيق")}</strong>
                <small>
                  {w(
                    "Show upcoming bills and budget cap alerts on Today",
                    "اعرض الفواتير القريبة وتنبيهات الميزانية في صفحة النهارده",
                  )}
                </small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={remPref.inAppEnabled}
                className={"pill-btn" + (remPref.inAppEnabled ? " active" : "")}
                disabled={changing || !overview}
                onClick={() =>
                  change(() =>
                    mutate((ledger) =>
                      updateReminderPreference(
                        { inAppEnabled: !remPref.inAppEnabled },
                        ledger,
                      ),
                    ),
                  )
                }
              >
                {remPref.inAppEnabled ? w("On", "شغّال") : w("Off", "متوقف")}
              </button>
            </div>
            <div className="reminder-row">
              <div>
                <strong>{w("Daily budget alerts", "تنبيه حد الفئات")}</strong>
                <small>
                  {w(
                    "Alert when a category reaches 80% of its monthly cap",
                    "نبّهني لما فئة توصل ٨٠٪ من حدها الشهري",
                  )}
                </small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={remPref.dailyBudgetAlert}
                className={
                  "pill-btn" + (remPref.dailyBudgetAlert ? " active" : "")
                }
                disabled={changing || !overview}
                onClick={() =>
                  change(() =>
                    mutate((ledger) =>
                      updateReminderPreference(
                        { dailyBudgetAlert: !remPref.dailyBudgetAlert },
                        ledger,
                      ),
                    ),
                  )
                }
              >
                {remPref.dailyBudgetAlert ? w("On", "شغّال") : w("Off", "متوقف")}
              </button>
            </div>
            <div className="reminder-row">
              <div>
                <strong>{w("Email digest", "ملخص بالإيميل")}</strong>
                <small>
                  {w(
                    "Send a daily email when bills are due or caps are near",
                    "ابعت ملخص يومي بالإيميل لما يكون فيه فواتير أو تنبيهات",
                  )}
                </small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={remPref.emailDigestEnabled}
                className={
                  "pill-btn" + (remPref.emailDigestEnabled ? " active" : "")
                }
                disabled={changing || !overview}
                onClick={() =>
                  change(() =>
                    mutate((ledger) =>
                      updateReminderPreference(
                        { emailDigestEnabled: !remPref.emailDigestEnabled },
                        ledger,
                      ),
                    ),
                  )
                }
              >
                {remPref.emailDigestEnabled
                  ? w("On", "شغّال")
                  : w("Off", "متوقف")}
              </button>
            </div>
            <div className="reminder-row">
              <label htmlFor="reminder-days-before">
                <strong>{w("Remind before due date", "التنبيه قبل الميعاد بـ")}</strong>
              </label>
              <select
                id="reminder-days-before"
                value={String(remPref.daysBefore)}
                disabled={changing || !overview}
                style={{ width: "auto", minWidth: "7rem" }}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  void change(() =>
                    mutate((ledger) =>
                      updateReminderPreference({ daysBefore: days }, ledger),
                    ),
                  );
                }}
              >
                {[1, 3, 7].map((d) => (
                  <option key={d} value={d}>
                    {w(
                      `${d} day${d > 1 ? "s" : ""}`,
                      `${new Intl.NumberFormat("ar-EG").format(d)} ${d === 1 ? "يوم" : "أيام"}`,
                    )}
                  </option>
                ))}
              </select>
            </div>
            {pushStatus?.configured && (
              <div className="reminder-row">
                <div>
                  <strong>{w("Web Push notifications", "إشعارات المتصفح")}</strong>
                  <small>
                    {w(
                      "Receive browser notifications for upcoming bills",
                      "استقبل إشعارات على جهازك للالتزامات الجاية",
                    )}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={remPref.pushEnabled && pushStatus.subscribed}
                  className={
                    "pill-btn" +
                    (remPref.pushEnabled && pushStatus.subscribed
                      ? " active"
                      : "")
                  }
                  disabled={pushBusy || !overview}
                  onClick={() =>
                    void toggleWebPush(
                      !(remPref.pushEnabled && pushStatus.subscribed),
                    )
                  }
                >
                  {pushBusy
                    ? w("Updating…", "بنحدّث…")
                    : remPref.pushEnabled && pushStatus.subscribed
                      ? w("Subscribed", "مفعّل")
                      : w("Enable push", "تفعيل")}
                </button>
              </div>
            )}
          </section>
          <section className="section">
            <SectionHeading title={w("Data & backup", "البيانات والنسخ الاحتياطي")} />
            <div className="account-line">
              <span>
                {w(
                  "Download all your transactions as CSV",
                  "نزّل كل معاملاتك في ملف CSV",
                )}
              </span>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={exporting || !userId}
                onClick={exportCsv}
              >
                <Icon name="download" size={16} />
                {exporting
                  ? w("Exporting…", "بنصدّر…")
                  : w("Export ledger CSV", "تصدير الدفتر CSV")}
              </button>
            </div>
            <div className="account-line">
              <span>
                {w(
                  "Download complete JSON backup (cycles, goals, commitments & rules)",
                  "نزّل نسخة احتياطية كاملة JSON (الفترات، الأهداف، الالتزامات والقواعد)",
                )}
              </span>
              <button
                type="button"
                className="btn btn-subtle"
                disabled={backingUp || !userId}
                onClick={() => void downloadBackup()}
              >
                <Icon name="download" size={16} />
                {backingUp
                  ? w("Preparing…", "بنجهّز…")
                  : w("JSON backup", "نسخة JSON")}
              </button>
            </div>
          </section>
        </div>
        <div>
          <section className="section">
            <SectionHeading
              title={w("Categories", "الفئات")}
              action={
                overview && (
                  <button
                    className="text-action"
                    onClick={() => setPanel("category")}
                  >
                    {w("Add category", "إضافة فئة")}
                  </button>
                )
              }
            />
            {overview ? (
              <ul className="account-list">
                {overview.categories.map((c, index) => (
                  <li className="cat-manage-row" key={c.id}>
                    <span className="category-name">
                      <span
                        className="category-dot"
                        style={{ background: c.color }}
                      />
                      {categoryLabel(c.name, language === "ar-eg")}
                      {c.monthlyLimit && c.monthlyLimit > 0 && (
                        <span className="badge badge-muted">
                          {w("Cap:", "الحد:")}{" "}
                          <Money
                            amount={c.monthlyLimit}
                            currency={overview.currency}
                          />
                        </span>
                      )}
                      {c.archived && (
                        <span className="badge badge-muted">
                          {w("Archived", "في الأرشيف")}
                        </span>
                      )}
                    </span>
                    <div className="row" style={{ gap: "0.35rem" }}>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={w(`Move ${c.name} up`, `نقل ${c.name} لفوق`)}
                        disabled={changing || index === 0}
                        onClick={() => void moveCategory(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={w(`Move ${c.name} down`, `نقل ${c.name} لتحت`)}
                        disabled={
                          changing || index === overview.categories.length - 1
                        }
                        onClick={() => void moveCategory(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={changing}
                        onClick={() => {
                          setEditingCategory(c);
                          const other = overview.categories.find(
                            (o) => o.id !== c.id && !o.archived,
                          );
                          setMergeTargetId(other?.id ?? "");
                          setCatError("");
                          setPanel("editCategory");
                        }}
                      >
                        {w("Edit", "تعديل")}
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        disabled={
                          changing || (!c.archived && activeCategoryCount <= 1)
                        }
                        onClick={() =>
                          change(() =>
                            mutate((ledger) =>
                              archiveCategory(c.id, !c.archived, ledger),
                            ),
                          )
                        }
                      >
                        {c.archived
                          ? w("Restore", "استرجاع")
                          : w("Archive", "أرشفة")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                {loading
                  ? w("Loading categories…", "بنحمّل الفئات…")
                  : w(
                      "Categories could not be loaded.",
                      "مقدرناش نحمّل الفئات.",
                    )}{" "}
                {overviewError && (
                  <button className="text-action" onClick={refresh}>
                    {w("Retry", "حاول تاني")}
                  </button>
                )}
              </p>
            )}
          </section>
          {userId && <LegacyRecovery userId={userId} />}
          <InstallPrompt />
          <section className="section" id="danger">
            <SectionHeading title={w("Danger zone", "منطقة الخطر")} />
            <div className="account-line">
              <div>
                <strong>{w("Reset ledger data", "مسح بيانات الدفتر")}</strong>
                <small>
                  {w(
                    "Deletes all transactions, budgets, goals, and commitments while keeping your account.",
                    "يمسح كل المعاملات والميزانيات والأهداف والالتزامات مع الإبقاء على الحساب.",
                  )}
                </small>
              </div>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setDangerInput("");
                  setDangerError("");
                  setPanel("resetLedger");
                }}
              >
                {w("Reset ledger", "مسح الدفتر")}
              </button>
            </div>
            <div className="account-line">
              <div>
                <strong>{w("Delete account", "حذف الحساب نهائياً")}</strong>
                <small>
                  {w(
                    "Permanently deletes your account and all data.",
                    "يمسح حسابك وكل بياناتك بشكل نهائي.",
                  )}
                </small>
              </div>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setDangerInput("");
                  setDangerError("");
                  setPanel("deleteAccount");
                }}
              >
                {w("Delete account", "حذف الحساب")}
              </button>
            </div>
          </section>
          <button className="btn signout-btn" onClick={signout}>
            <Icon name="logout" />
            {w("Sign out", "تسجيل الخروج")}
          </button>
        </div>
      </div>
      {panel === "profile" && settings && (
        <Dialog title={w("Edit profile", "تعديل الملف الشخصي")} onClose={close}>
          <LedgerForm
            save={saveProfile}
            onSaved={close}
            label={w("Save profile", "احفظ التعديلات")}
          >
            <label className="field">
              {w("Name (optional)", "الاسم (اختياري)")}
              <input
                name="name"
                maxLength={100}
                defaultValue={settings.name ?? ""}
                autoComplete="name"
              />
            </label>
            <label className="field">
              {w("Ledger currency", "عملة الدفتر")}
              <select
                name="currency"
                defaultValue={settings.currency}
                disabled={!overview || overview.currencyLocked}
              >
                {[...new Set([settings.currency, ...CURRENCY_OPTIONS])].map(
                  (c) => (
                    <option key={c}>{c}</option>
                  ),
                )}
              </select>
            </label>
            {overview?.currencyLocked && (
              <p className="muted">
                {w(
                  "This currency is fixed because your ledger already contains financial records.",
                  "عملة الدفتر ثابتة لأن عندك سجلات مالية بالفعل.",
                )}
              </p>
            )}
          </LedgerForm>
        </Dialog>
      )}
      {panel === "photo" && settings && (
        <Dialog title={w("Profile photo", "صورة الحساب")} onClose={close}>
          <LedgerForm
            label={w("Save photo", "احفظ الصورة")}
            onSaved={close}
            save={async (values) => {
              const file = values.get("avatar");
              if (
                !(file instanceof File) ||
                file.size === 0 ||
                file.size > 2 * 1024 * 1024 ||
                !["image/jpeg", "image/png", "image/webp"].includes(file.type)
              )
                throw new InputError(
                  w(
                    "Choose a JPEG, PNG or WebP under 2 MB.",
                    "اختار صورة JPEG أو PNG أو WebP أصغر من ٢ ميجا.",
                  ),
                );
              const image = await mutate((ledger) =>
                setAccountAvatar(values, ledger),
              );
              setSettings({ ...settings, image });
              await update();
            }}
          >
            <label className="field">
              {w("Photo, up to 2 MB", "صورة بحد أقصى ٢ ميجا")}
              <input
                type="file"
                name="avatar"
                accept="image/jpeg,image/png,image/webp"
                required
              />
            </label>
          </LedgerForm>
          {settings.image && (
            <button
              className="text-action"
              disabled={changing}
              onClick={() =>
                change(async () => {
                  setSettings(
                    await mutate((ledger) =>
                      saveAccountSettings({ image: null }, ledger),
                    ),
                  );
                  await update();
                  close();
                })
              }
            >
              {w("Remove photo", "إزالة الصورة")}
            </button>
          )}
        </Dialog>
      )}
      {(panel === "groq" || panel === "gemini") && settings && (
        <Dialog title={panel === "groq" ? "Groq" : "Gemini"} onClose={close}>
          <div className="stack">
            <LedgerForm
              label={w("Save key", "احفظ المفتاح")}
              onSaved={close}
              save={async (data) => {
                const key = fieldText(data, "key");
                if (key.length < 10)
                  throw new InputError(
                    w(
                      "Enter a valid API key of at least 10 characters.",
                      "اكتب مفتاح API صحيح لا يقل عن ١٠ حروف.",
                    ),
                  );
                const integrations = await mutate((ledger) =>
                  setIntegrationKey(panel, key, ledger),
                );
                setSettings({ ...settings, integrations });
              }}
            >
              <label className="field">
                {w("New API key", "مفتاح API الجديد")}
                <input
                  ref={keyInputRef}
                  autoComplete="off"
                  type="password"
                  name="key"
                  dir="ltr"
                  minLength={10}
                  maxLength={1024}
                  value={keyInput}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    setTestResult(null);
                  }}
                  required
                />
              </label>
            </LedgerForm>
            <div className="row">
              <button
                type="button"
                className="btn btn-subtle"
                disabled={testingKey}
                onClick={() => void testIntegrationKey(panel)}
              >
                {testingKey
                  ? w("Testing…", "بنختبر…")
                  : w("Test key", "اختبار المفتاح")}
              </button>
              {settings.integrations[panel] && (
                <button
                  type="button"
                  className="text-action"
                  disabled={changing}
                  onClick={() =>
                    change(async () => {
                      const integrations = await mutate((ledger) =>
                        setIntegrationKey(panel, null, ledger),
                      );
                      setSettings({ ...settings, integrations });
                      close();
                    })
                  }
                >
                  {w("Disconnect provider", "فصل الخدمة")}
                </button>
              )}
            </div>
            {testResult && (
              <p
                className={testResult.ok ? "notice" : "error-message"}
                role="status"
              >
                {testResult.text}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {panel === "category" && (
        <Dialog title={w("New category", "فئة جديدة")} onClose={close}>
          <LedgerForm
            label={w("Add category", "إضافة فئة")}
            onSaved={close}
            save={(data) => {
              const rawLimit = fieldText(data, "monthlyLimit");
              return mutate((ledger) =>
                createCategory(
                  {
                    name: fieldText(data, "name"),
                    color: fieldText(data, "color"),
                    monthlyLimit: rawLimit ? Number(rawLimit) : null,
                  },
                  ledger,
                ),
              );
            }}
          >
            <label className="field">
              {w("Category name", "اسم الفئة")}
              <input name="name" maxLength={50} required />
            </label>
            <label className="field">
              {w("Color", "اللون")}
              <input name="color" type="color" defaultValue="#406884" />
            </label>
            <label className="field">
              {w("Monthly spending cap (optional)", "الحد الشهري للصرف (اختياري)")}
              <input
                name="monthlyLimit"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
              />
            </label>
          </LedgerForm>
        </Dialog>
      )}
      {panel === "editCategory" && editingCategory && overview && (
        <Dialog
          title={w("Edit category", "تعديل الفئة")}
          onClose={close}
        >
          <div className="stack">
            <LedgerForm
              label={w("Save category", "احفظ الفئة")}
              onSaved={close}
              save={(data) => {
                const rawLimit = fieldText(data, "monthlyLimit");
                return mutate((ledger) =>
                  updateCategory(
                    editingCategory.id,
                    {
                      color: fieldText(data, "color"),
                      monthlyLimit: rawLimit ? Number(rawLimit) : null,
                      ...(!editingCategory.isDefault
                        ? { name: fieldText(data, "name") }
                        : {}),
                    },
                    ledger,
                  ),
                );
              }}
            >
              {!editingCategory.isDefault ? (
                <label className="field">
                  {w("Category name", "اسم الفئة")}
                  <input
                    name="name"
                    maxLength={50}
                    defaultValue={editingCategory.name}
                    required
                  />
                </label>
              ) : (
                <p className="muted">
                  {w(
                    `Built-in category: ${editingCategory.name}`,
                    `فئة أساسية: ${categoryLabel(editingCategory.name, true)}`,
                  )}
                </p>
              )}
              <label className="field">
                {w("Color", "اللون")}
                <input
                  name="color"
                  type="color"
                  defaultValue={editingCategory.color}
                />
              </label>
              <label className="field">
                {w("Monthly spending cap (optional)", "الحد الشهري للصرف (اختياري)")}
                <input
                  name="monthlyLimit"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  defaultValue={editingCategory.monthlyLimit ?? ""}
                />
              </label>
            </LedgerForm>
            {overview.categories.some(
              (o) => o.id !== editingCategory.id && !o.archived,
            ) && (
              <div className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: "0.9rem" }}>
                <label className="field">
                  {w("Merge into another category", "دمج في فئة تانية")}
                  <select
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                  >
                    {overview.categories
                      .filter((o) => o.id !== editingCategory.id && !o.archived)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {categoryLabel(o.name, ar)}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn-subtle"
                  disabled={changing || !mergeTargetId}
                  onClick={async () => {
                    setCatError("");
                    try {
                      await mutate((ledger) =>
                        mergeCategories(
                          editingCategory.id,
                          mergeTargetId,
                          ledger,
                        ),
                      );
                      showToast({
                        message: w("Categories merged.", "تم دمج الفئات."),
                      });
                      close();
                    } catch (err) {
                      setCatError(localizeError(err, ar));
                    }
                  }}
                >
                  {w("Merge category", "دمج الفئة")}
                </button>
              </div>
            )}
            {!editingCategory.isDefault && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={changing}
                onClick={async () => {
                  setCatError("");
                  try {
                    await mutate((ledger) =>
                      hardDeleteCategory(editingCategory.id, ledger),
                    );
                    showToast({
                      message: w("Category deleted.", "تم حذف الفئة."),
                    });
                    close();
                  } catch (err) {
                    setCatError(localizeError(err, ar));
                  }
                }}
              >
                <Icon name="trash" size={16} />
                {w("Delete unused category", "حذف الفئة (لو فاضية)")}
              </button>
            )}
            {catError && (
              <p className="error-message" role="alert">
                {catError}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {panel === "wallet" && (
        <Dialog
          title={
            editingWallet
              ? w("Edit wallet", "تعديل المحفظة")
              : w("New wallet", "محفظة جديدة")
          }
          onClose={close}
        >
          <LedgerForm
            label={
              editingWallet
                ? w("Save wallet", "احفظ المحفظة")
                : w("Add wallet", "إضافة محفظة")
            }
            onSaved={close}
            save={(data, key) => {
              const name = fieldText(data, "name");
              const balanceRaw = fieldText(data, "balance");
              const balance = balanceRaw ? Number(balanceRaw) : 0;
              const creditLimitRaw = fieldText(data, "creditLimit");
              const statementRaw = fieldText(data, "statementBalance");
              const dueDayRaw = fieldText(data, "dueDay");
              const payload = {
                name,
                type: walletTypeForm,
                balance,
                isDefault: walletDefaultForm,
                ...(walletTypeForm === "credit_card"
                  ? {
                      creditLimit: creditLimitRaw
                        ? Number(creditLimitRaw)
                        : null,
                      statementBalance: statementRaw
                        ? Number(statementRaw)
                        : null,
                      dueDay: dueDayRaw ? Number(dueDayRaw) : null,
                    }
                  : { creditLimit: null, statementBalance: null, dueDay: null }),
              };
              return mutate((ledger) =>
                editingWallet
                  ? updateWallet(editingWallet.id, payload, ledger)
                  : createWallet(payload, key, ledger),
              );
            }}
          >
            <label className="field">
              {w("Wallet name", "اسم المحفظة")}
              <input
                name="name"
                maxLength={80}
                defaultValue={editingWallet?.name ?? ""}
                required
              />
            </label>
            <label className="field">
              {w("Type", "النوع")}
              <select
                value={walletTypeForm}
                onChange={(e) => setWalletTypeForm(e.target.value as WalletType)}
              >
                <option value="cash">{walletTypeLabel("cash")}</option>
                <option value="bank">{walletTypeLabel("bank")}</option>
                <option value="credit_card">
                  {walletTypeLabel("credit_card")}
                </option>
                <option value="instapay">{walletTypeLabel("instapay")}</option>
                <option value="vodafone_cash">
                  {walletTypeLabel("vodafone_cash")}
                </option>
              </select>
            </label>
            <AmountField
              name="balance"
              label={w("Current balance", "الرصيد الحالي")}
              value={editingWallet?.balance ?? 0}
              allowZero
              required={false}
            />
            {walletTypeForm === "credit_card" && (
              <>
                <AmountField
                  name="creditLimit"
                  label={w("Credit limit (optional)", "الحد الائتماني (اختياري)")}
                  value={editingWallet?.creditLimit ?? undefined}
                  required={false}
                />
                <AmountField
                  name="statementBalance"
                  label={w("Statement balance (optional)", "مبلغ كشف الحساب (اختياري)")}
                  value={editingWallet?.statementBalance ?? undefined}
                  allowZero
                  required={false}
                />
                <label className="field">
                  {w("Due day of month (1-31, optional)", "يوم السداد في الشهر (اختياري)")}
                  <input
                    name="dueDay"
                    type="number"
                    min="1"
                    max="31"
                    defaultValue={editingWallet?.dueDay ?? ""}
                  />
                </label>
              </>
            )}
            <label className="check-field">
              <input
                type="checkbox"
                checked={walletDefaultForm}
                onChange={(e) => setWalletDefaultForm(e.target.checked)}
              />
              <span>{w("Use as default wallet", "اجعلها المحفظة الأساسية")}</span>
            </label>
          </LedgerForm>
        </Dialog>
      )}
      {panel === "resetLedger" && (
        <Dialog
          title={w("Reset ledger data?", "مسح كل بيانات الدفتر؟")}
          onClose={() => {
            if (!dangerBusy) close();
          }}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (dangerBusy) return;
              setDangerBusy(true);
              setDangerError("");
              try {
                await mutate((ledger) => resetLedgerData(dangerInput, ledger));
                showToast({
                  message: w("Ledger data reset.", "تم مسح بيانات الدفتر."),
                });
                close();
              } catch (err) {
                setDangerError(localizeError(err, ar));
              } finally {
                setDangerBusy(false);
              }
            }}
          >
            <p className="muted">
              {w(
                'Type "RESET" to permanently clear all your transactions, budgets, goals, commitments, and bank alerts.',
                'اكتب "RESET" أو "إعادة ضبط" لتأكيد مسح كل المعاملات والميزانيات والأهداف والالتزامات.',
              )}
            </p>
            <label className="field">
              {w("Confirmation", "التأكيد")}
              <input
                value={dangerInput}
                onChange={(e) => setDangerInput(e.target.value)}
                placeholder="RESET"
                required
              />
            </label>
            {dangerError && (
              <p className="error-message" role="alert">
                {dangerError}
              </p>
            )}
            <div className="row space-between">
              <button
                type="button"
                className="btn btn-subtle"
                disabled={dangerBusy}
                onClick={close}
              >
                {w("Cancel", "إلغاء")}
              </button>
              <button
                type="submit"
                className="btn btn-danger"
                disabled={dangerBusy}
              >
                {dangerBusy
                  ? w("Resetting…", "بنمسح…")
                  : w("Reset ledger data", "مسح بيانات الدفتر")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {panel === "deleteAccount" && (
        <Dialog
          title={w("Delete account permanently?", "حذف الحساب نهائياً؟")}
          onClose={() => {
            if (!dangerBusy) close();
          }}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (dangerBusy) return;
              setDangerBusy(true);
              setDangerError("");
              try {
                await deleteUserAccount(dangerInput);
                try {
                  sessionStorage.removeItem("masareef:tab-owner");
                  sessionStorage.removeItem("masareef-signin-pending");
                  localStorage.removeItem("masareef:last-owner");
                  if (userId) {
                    await clearUserOfflineCache(userId).catch(() => undefined);
                  }
                  if (typeof caches !== "undefined") {
                    await caches
                      .delete("masareef-pages-v1")
                      .catch(() => undefined);
                  }
                } catch {}
                await signOut({ callbackUrl: "/auth/signin" });
              } catch (err) {
                setDangerError(localizeError(err, ar));
                setDangerBusy(false);
              }
            }}
          >
            <p className="muted">
              {w(
                `Type your email (${session?.user?.email ?? ""}) to permanently delete your account.`,
                `اكتب بريدك الإلكتروني (${session?.user?.email ?? ""}) لتأكيد حذف الحساب نهائياً.`,
              )}
            </p>
            <label className="field">
              {w("Account email", "البريد الإلكتروني")}
              <input
                type="email"
                dir="ltr"
                value={dangerInput}
                onChange={(e) => setDangerInput(e.target.value)}
                placeholder={session?.user?.email ?? ""}
                required
              />
            </label>
            {dangerError && (
              <p className="error-message" role="alert">
                {dangerError}
              </p>
            )}
            <div className="row space-between">
              <button
                type="button"
                className="btn btn-subtle"
                disabled={dangerBusy}
                onClick={close}
              >
                {w("Cancel", "إلغاء")}
              </button>
              <button
                type="submit"
                className="btn btn-danger"
                disabled={dangerBusy}
              >
                {dangerBusy
                  ? w("Deleting…", "بنحذف…")
                  : w("Delete account", "حذف الحساب")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </main>
  );
}
