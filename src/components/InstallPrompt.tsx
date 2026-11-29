"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "@/lib/i18n/context";
import { Icon } from "@/components/ui/Daftar";

interface PromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}
type State = {
  phase: "checking" | "installed" | "ready" | "ios" | "generic";
  prompt?: PromptEvent;
};
const initial: State = { phase: "checking" };
let state = initial;
let mounts = 0;
const listeners = new Set<() => void>();
function update(next: State) {
  state = next;
  listeners.forEach((fn) => fn());
}
function onPrompt(event: Event) {
  event.preventDefault();
  update({ phase: "ready", prompt: event as PromptEvent });
}
function onInstalled() {
  update({ phase: "installed" });
}
function browserState(): State {
  const nav = navigator as Navigator & { standalone?: boolean };
  if (matchMedia("(display-mode: standalone)").matches || nav.standalone)
    return { phase: "installed" };
  const ios =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return { phase: ios ? "ios" : "generic" };
}
function listen() {
  if (++mounts === 1) {
    if (state.phase === "checking") update(browserState());
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
  }
  return () => {
    if (--mounts === 0) {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    }
  };
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  const release = listen();
  return () => {
    listeners.delete(fn);
    release();
  };
}
export function InstallObserver() {
  useEffect(listen, []);
  return null;
}

export function InstallPrompt() {
  const { isRTL } = useTranslation();
  const { phase, prompt: event } = useSyncExternalStore(
    subscribe,
    () => state,
    () => initial,
  );
  if (phase === "checking" || phase === "installed") return null;
  async function install() {
    if (!event) return;
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;
      update(outcome === "accepted" ? { phase: "installed" } : browserState());
    } catch {
      update(browserState());
    }
  }
  return (
    <section className="section">
      <h2>{isRTL ? "تثبيت مصاريف" : "Install Masareef"}</h2>
      {phase === "ready" ? (
        <button type="button" className="btn" onClick={install}>
          <Icon name="download" size={17} />
          {isRTL ? "تثبيت التطبيق" : "Install app"}
        </button>
      ) : (
        <p className="section-note">
          {phase === "ios"
            ? isRTL
              ? "من زر المشاركة في Safari اختار إضافة إلى الشاشة الرئيسية."
              : "In Safari, tap Share, then Add to Home Screen."
            : isRTL
              ? "من قائمة المتصفح اختار تثبيت التطبيق أو إضافة للشاشة الرئيسية."
              : "Choose Install app or Add to Home Screen in your browser menu."}
        </p>
      )}
    </section>
  );
}
