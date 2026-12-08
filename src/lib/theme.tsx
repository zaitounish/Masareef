"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { saveAppearance } from "@/lib/account-actions";
import { useSession } from "next-auth/react";
import type { Theme } from "@/lib/account-profile";

const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => Promise<void>;
  toggleTheme: () => Promise<void>;
} | null>(null);

export function ThemeProvider({
  children,
  initialTheme = "light",
}: {
  children: ReactNode;
  initialTheme?: Theme;
}) {
  const [theme, set] = useState<Theme>(initialTheme);
  const session = useSession();
  const revision = useRef(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    const color = theme === "dark" ? "#1B2327" : "#F7F4EB";
    const metas = Array.from(
      document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
    );
    if (metas.length > 0) {
      for (const meta of metas) {
        meta.content = color;
      }
    } else {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = color;
      document.head.appendChild(meta);
    }
  }, [theme]);
  async function setTheme(next: Theme) {
    if (next === theme) return;
    const request = ++revision.current;
    set(next);
    try {
      await saveAppearance(
        { theme: next },
        session.status === "loading"
          ? undefined
          : (session.data?.user?.id ?? null),
      );
    } catch (err) {
      if (revision.current === request) set(theme);
      throw err;
    }
  }
  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme: () => setTheme(theme === "light" ? "dark" : "light"),
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("Missing theme provider.");
  return context;
}
