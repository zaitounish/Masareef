"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import {
  Dialog,
  Icon,
  PageHeading,
  SectionHeading,
  categoryLabel,
} from "@/components/ui/Daftar";
import {
  LedgerForm,
  InputError,
  fieldText,
  useWords,
} from "@/components/LedgerForm";
import { LegacyRecovery } from "@/components/LegacyRecovery";
import { InstallPrompt } from "@/components/InstallPrompt";
import { archiveCategory, createCategory } from "@/lib/actions";
import {
  confirmLedgerCurrency,
  getAccountSettings,
  saveAccountSettings,
  setIntegrationKey,
  setAccountAvatar,
} from "@/lib/account-actions";
import { useTranslation } from "@/lib/i18n/context";
import { useTheme } from "@/lib/theme";
import { useStore } from "@/lib/store";
import "../account-plan.css";

type Settings = Awaited<ReturnType<typeof getAccountSettings>>;
type AccountPanel = "profile" | "photo" | "category" | "groq" | "gemini" | null;

export default function AccountPage() {
  const { data: session, update } = useSession();
  const {
    overview,
    userId,
    revision,
    mutate,
    loading,
    error: overviewError,
    refresh,
  } = useStore();
  const { language, setLanguage } = useTranslation();
  const { theme, setTheme } = useTheme();
  const w = useWords();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState<AccountPanel>(null);
  const [notice, setNotice] = useState("");
  const [changing, setChanging] = useState(false);
  const close = () => setPanel(null);

  useEffect(() => {
    let live = true;
    if (userId)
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
    } catch {}
    await signOut({ callbackUrl: "/auth/signin" });
  };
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
                  <button className="text-action" onClick={() => setPanel(p)}>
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
                {overview.categories.map((c) => (
                  <li className="account-line" key={c.id}>
                    <span className="category-name">
                      <span
                        className="category-dot"
                        style={{ background: c.color }}
                      />
                      {categoryLabel(c.name, language === "ar-eg")}
                      {c.archived && (
                        <span className="badge badge-muted">
                          {w("Archived", "في الأرشيف")}
                        </span>
                      )}
                    </span>
                    <button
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
                {[...new Set([settings.currency, "EGP", "USD", "EUR"])].map(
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
                autoComplete="off"
                type="password"
                name="key"
                dir="ltr"
                minLength={10}
                maxLength={1024}
                required
              />
            </label>
          </LedgerForm>
          {settings.integrations[panel] && (
            <button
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
        </Dialog>
      )}
      {panel === "category" && (
        <Dialog title={w("New category", "فئة جديدة")} onClose={close}>
          <LedgerForm
            label={w("Add category", "إضافة فئة")}
            onSaved={close}
            save={(data) =>
              mutate((ledger) =>
                createCategory(
                  {
                    name: fieldText(data, "name"),
                    color: fieldText(data, "color"),
                  },
                  ledger,
                ),
              )
            }
          >
            <label className="field">
              {w("Category name", "اسم الفئة")}
              <input name="name" maxLength={50} required />
            </label>
            <label className="field">
              {w("Color", "اللون")}
              <input name="color" type="color" defaultValue="#406884" />
            </label>
          </LedgerForm>
        </Dialog>
      )}
    </main>
  );
}
