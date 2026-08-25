"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession, signIn } from "next-auth/react";
import { useTheme } from "@/lib/theme";
import { useState } from "react";
import { ProfileModal } from "./ProfileModal";

export function Navigation() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { data: session, status } = useSession();
  const [showProfile, setShowProfile] = useState(false);

  const navItems = [
    { href: "/", label: "Dashboard", icon: "dashboard" },
    { href: "/add", label: "Add", icon: "mic_none" },
    { href: "/history", label: "History", icon: "history" },
    { href: "/settings", label: "Settings", icon: "settings" },
  ];

  return (
    <>
      {/* Mobile-Style TopAppBar */}
      <header className="flex justify-between items-center px-container-padding h-16 w-full bg-surface/60 dark:bg-surface/60 backdrop-blur-xl top-0 sticky z-50">
        <div className="flex items-center gap-2">
          {status === "authenticated" ? (
            <button
              onClick={() => setShowProfile(true)}
              className="w-8 h-8 rounded-full overflow-hidden border border-outline-variant/30 bg-surface-variant flex-shrink-0 flex items-center justify-center hover:opacity-80 transition-opacity"
              title="Profile"
            >
              {session.user?.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={session.user.image} alt="avatar" className="w-full h-full object-cover" />
              ) : (
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]">person</span>
              )}
            </button>
          ) : (
            <button
              onClick={() => void signIn()}
              className="w-8 h-8 rounded-full overflow-hidden border border-outline-variant/30 bg-surface-variant flex-shrink-0 flex items-center justify-center hover:opacity-80 transition-opacity"
              title="Sign in"
            >
              <span className="material-symbols-outlined text-on-surface-variant text-[20px]">person</span>
            </button>
          )}
        </div>
        <Link href="/">
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile font-bold text-primary dark:text-primary-fixed-dim">
            Masareef
          </h1>
        </Link>
        <button
          onClick={() => {
            if (status !== "authenticated") {
              void signIn();
            }
          }}
          className="hover:opacity-80 transition-opacity flex items-center justify-center w-8 h-8 rounded-full text-on-surface-variant"
        >
          <span className="material-symbols-outlined">account_balance_wallet</span>
        </button>
      </header>

      <ProfileModal isOpen={showProfile} onClose={() => setShowProfile(false)} />

      {/* Desktop Sidebar Navigation - Hidden on Mobile */}
      <aside className="hidden md:fixed md:left-0 md:top-16 md:h-[calc(100dvh-4rem)] md:w-64 md:bg-surface/60 md:backdrop-blur-xl md:border-r md:border-outline-variant/30 md:z-40 md:flex md:flex-col md:px-4 md:py-6 md:gap-2">
        <nav className="flex flex-col gap-1 flex-1">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 ${
                  isActive
                    ? "bg-secondary-container dark:bg-secondary text-on-secondary-container dark:text-on-secondary"
                    : "text-on-surface-variant hover:bg-surface-variant/20"
                }`}
              >
                <span
                  className="material-symbols-outlined text-[24px]"
                  style={{ fontVariationSettings: isActive ? "'FILL' 1" : "'FILL' 0" }}
                >
                  {item.icon}
                </span>
                <span className="font-label-caps text-label-caps">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>
        {/* Theme Toggle in Sidebar */}
        <div className="border-t border-outline-variant/30 pt-4 mt-auto">
          <button
            onClick={toggleTheme}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-on-surface-variant hover:bg-surface-variant/20 transition-all duration-150"
          >
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-[24px]">
                {theme === "light" ? "light_mode" : "dark_mode"}
              </span>
              <span className="font-label-caps text-label-caps">
                {theme === "light" ? "Light Mode" : "Dark Mode"}
              </span>
            </div>
            <span className="material-symbols-outlined text-[20px] text-on-surface-variant/60">
              {theme === "light" ? "toggle_on" : "toggle_off"}
            </span>
          </button>
        </div>
      </aside>

      {/* Mobile-Style BottomNavBar - Hidden on Desktop */}
      <nav className="fixed bottom-0 w-full md:hidden z-50 flex justify-around items-center px-4 pb-6 pt-2 bg-surface/80 dark:bg-surface/80 backdrop-blur-xl shadow-[0px_-10px_25px_-5px_rgba(0,0,0,0.3)]">
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center px-4 py-1 rounded-xl transition-all duration-150 group ${
                isActive
                  ? "bg-secondary-container dark:bg-secondary text-on-secondary-container dark:text-on-secondary scale-90"
                  : "text-on-surface-variant hover:bg-surface-variant/20 scale-100"
              }`}
            >
              <span
                className="material-symbols-outlined text-[24px]"
                style={{ fontVariationSettings: isActive ? "'FILL' 1" : "'FILL' 0" }}
              >
                {item.icon}
              </span>
              <span className="font-label-caps text-label-caps mt-1">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
