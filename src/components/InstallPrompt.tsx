"use client";

import React, { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface InstallState {
  phase: "checking" | "installed" | "ios" | "ready" | "generic";
  event: BeforeInstallPromptEvent | null;
}

const CHECKING: InstallState = { phase: "checking", event: null };

let state: InstallState = CHECKING;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function detectStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    nav.standalone === true
  );
}

function onBeforeInstallPrompt(e: Event) {
  e.preventDefault();
  state = { phase: "ready", event: e as BeforeInstallPromptEvent };
  emit();
}

function onInstalled() {
  state = { phase: "installed", event: null };
  emit();
}

function subscribe(callback: () => void) {
  if (listeners.size === 0) {
    if (detectStandalone()) {
      state = { phase: "installed", event: null };
    } else {
      const ua = navigator.userAgent.toLowerCase();
      const isIOS =
        /iphone|ipad|ipod/.test(ua) ||
        (ua.includes("macintosh") && navigator.maxTouchPoints > 1);
      state = { phase: isIOS ? "ios" : "generic", event: null };
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
  }
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
    if (listeners.size === 0) {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      state = CHECKING;
    }
  };
}

function getSnapshot(): InstallState {
  return state;
}

function getServerSnapshot(): InstallState {
  return CHECKING;
}

export function InstallPrompt() {
  const { phase, event } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (phase === "checking" || phase === "installed") return null;

  const handleInstall = () => {
    if (!event) return;
    void event.prompt().then(async () => {
      const { outcome } = await event.userChoice;
      if (outcome === "accepted") onInstalled();
    });
  };

  return (
    <div className="glass-card rounded-xl p-lg flex flex-col gap-4">
      <h3 className="font-title-md text-title-md text-on-surface">Install App</h3>
      <p className="font-body-sm text-body-sm text-on-surface-variant">
        Add Masareef to your home screen for a fullscreen, app-like experience.
      </p>

      {phase === "ready" && (
        <button
          onClick={handleInstall}
          className="w-full py-3 rounded-xl bg-primary text-on-primary font-bold shadow-[0px_10px_25px_-5px_rgba(192,193,255,0.5)] hover:brightness-110 transition-all font-label-caps text-label-caps flex items-center justify-center gap-2"
        >
          <span className="material-symbols-outlined text-[20px]">install_mobile</span>
          Install Masareef
        </button>
      )}

      {phase === "ios" && (
        <ol className="font-body-sm text-body-sm text-on-surface-variant flex flex-col gap-2 list-decimal pl-5">
          <li className="flex items-center gap-1">
            Tap the Share button{" "}
            <span className="material-symbols-outlined text-[18px] text-on-surface">ios_share</span>{" "}
            in Safari
          </li>
          <li>Scroll down and tap “Add to Home Screen”</li>
          <li>Tap “Add”</li>
        </ol>
      )}

      {phase === "generic" && (
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Open your browser’s menu and choose “Install app” or “Add to Home screen”.
        </p>
      )}
    </div>
  );
}
