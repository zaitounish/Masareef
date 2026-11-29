"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Language } from "@/lib/account-profile";
import { saveAppearance } from "@/lib/account-actions";
import { useSession } from "next-auth/react";

const Context = createContext<{
  language: Language;
  setLanguage: (lang: Language) => Promise<void>;
  dir: "rtl" | "ltr";
  isRTL: boolean;
} | null>(null);

export function I18nProvider({
  children,
  initialLanguage = "ar-eg",
}: {
  children: ReactNode;
  initialLanguage?: Language;
}) {
  const [language, set] = useState<Language>(initialLanguage);
  const session = useSession();
  const isRTL = language === "ar-eg";
  const dir = isRTL ? "rtl" : "ltr";
  const revision = useRef(0);
  useEffect(() => {
    document.documentElement.lang = isRTL ? "ar-EG" : "en";
    document.documentElement.dir = dir;
  }, [dir, isRTL]);
  async function setLanguage(next: Language) {
    if (next === language) return;
    const request = ++revision.current;
    set(next);
    try {
      await saveAppearance(
        { language: next },
        session.status === "loading"
          ? undefined
          : (session.data?.user?.id ?? null),
      );
    } catch (err) {
      if (revision.current === request) set(language);
      throw err;
    }
  }
  return (
    <Context.Provider value={{ language, setLanguage, dir, isRTL }}>
      {children}
    </Context.Provider>
  );
}

export function useTranslation() {
  const context = useContext(Context);
  if (!context) throw new Error("Missing language provider.");
  return context;
}
