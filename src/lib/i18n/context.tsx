"use client";

import React, { createContext, useContext, useEffect, useState, useMemo } from "react";
import { Language, TranslationDictionary } from "./types";
import { arEg } from "./ar-eg";
import { en } from "./en";

interface I18nContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationDictionary;
  dir: "rtl" | "ltr";
  isRTL: boolean;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const STORAGE_KEY = "masareef-lang";

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>("ar-eg");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Language | null;
      if (saved && (saved === "ar-eg" || saved === "en")) {
        setLanguageState(saved);
      }
    } catch {
      // ignore localStorage error
    }
  }, []);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  };

  const isRTL = language === "ar-eg";
  const dir: "rtl" | "ltr" = isRTL ? "rtl" : "ltr";

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("dir", dir);
      document.documentElement.setAttribute("lang", isRTL ? "ar-EG" : "en");
    }
  }, [dir, isRTL]);

  const t = useMemo(() => {
    return language === "ar-eg" ? arEg : en;
  }, [language]);

  return (
    <I18nContext.Provider value={{ language, setLanguage, t, dir, isRTL }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useTranslation() {
  const context = useContext(I18nContext);
  if (!context) {
    // Fallback if rendered outside provider
    return {
      t: arEg,
      language: "ar-eg" as Language,
      setLanguage: () => {},
      dir: "rtl" as const,
      isRTL: true,
    };
  }
  return context;
}
