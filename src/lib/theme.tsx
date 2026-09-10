"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");
  const [mounted, setMounted] = useState(false);
  const isMountedRef = React.useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    setMounted(true);
    try {
      const saved = localStorage.getItem("theme") as Theme | null;
      if (saved) {
        setThemeState(saved);
        document.documentElement.setAttribute("data-theme", saved);
        if (saved === "dark") {
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
      } else {
        setThemeState("dark");
        document.documentElement.setAttribute("data-theme", "dark");
        document.documentElement.classList.add("dark");
      }
    } catch {
      // ignore localStorage quota/access error
    }
  }, []);

  useEffect(() => {
    if (!isMountedRef.current) return;
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // ignore localStorage quota error
    }
    // Asynchronously sync theme preference to DB for logged in user
    import("@/lib/actions")
      .then((mod) => mod.updateUserPreferences({ theme }))
      .catch(() => {});
  }, [theme]);

  const toggleTheme = () => {
    setThemeState((prev) => (prev === "light" ? "dark" : "light"));
  };

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
  };

  if (!mounted) {
    return <>{children}</>;
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    // During SSR/prerender (before ThemeProvider mounts), return safe defaults.
    // This prevents the "must be used within ThemeProvider" error during build.
    return { theme: "dark" as Theme, toggleTheme: () => {}, setTheme: () => {} };
  }
  return context;
}