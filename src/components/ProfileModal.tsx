"use client";

import React, { useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { useStore } from "@/lib/store";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ProfileModal({ isOpen, onClose }: ProfileModalProps) {
  const { data: session } = useSession();
  const { state, setCurrency, updateUserDisplayName } = useStore();
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    session?.user?.image || null
  );
  const [displayName, setDisplayName] = useState(session?.user?.name || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setError("Image must be smaller than 2MB");
      return;
    }

    if (!file.type.startsWith("image/")) {
      setError("File must be an image");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setAvatarPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async () => {
    if (!displayName.trim()) {
      setError("Display name cannot be empty");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateUserDisplayName(displayName.trim());
      onClose();
    } catch {
      setError("Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = () => {
    onClose();
    void signOut({ callbackUrl: "/" });
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Profile"
        className="relative w-full sm:w-[400px] max-h-[90vh] bg-surface rounded-t-2xl sm:rounded-2xl flex flex-col shadow-2xl border border-outline-variant/20 animate-in fade-in slide-in-from-bottom-4 duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-outline-variant px-lg py-4 bg-surface flex-shrink-0 sm:px-lg sm:py-4">
          <h3 className="font-title-md text-title-md text-on-surface">Profile</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition-colors"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-lg pb-safe">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-5">
              <div className="relative w-24 h-24 self-center mb-2">
                {avatarPreview ? (
                  <img
                    src={avatarPreview}
                    alt="Avatar preview"
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[48px] text-primary">person</span>
                  </div>
                )}
                <label className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shadow-lg cursor-pointer hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[20px]">camera_alt</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>

              <div className="w-full">
                <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                  DISPLAY NAME
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                  placeholder="Your name"
                />
              </div>

              <div className="w-full">
                <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                  EMAIL
                </label>
                <input
                  type="email"
                  value={session?.user?.email || ""}
                  readOnly
                  className="w-full bg-surface-container-high/50 border border-outline-variant rounded-lg px-4 py-3 text-on-surface-variant font-body-sm text-body-sm focus:outline-none cursor-not-allowed"
                />
              </div>

              <div className="w-full">
                <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                  CURRENCY
                </label>
                <select
                  value={state.currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                >
                  <option value="EGP">EGP (Egyptian Pound)</option>
                  <option value="USD">USD (US Dollar)</option>
                  <option value="EUR">EUR (Euro)</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="bg-error/10 text-error px-4 py-3 rounded-lg text-sm font-medium">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-4 border-t border-outline-variant">
              <button
                onClick={handleSignOut}
                className="w-full py-3 rounded-xl bg-error/10 text-error font-label-caps text-label-caps hover:bg-error/20 transition-all border border-error/20"
              >
                <span className="material-symbols-outlined text-[18px] inline-block align-middle mr-2">logout</span>
                Sign Out
              </button>
            </div>

            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="flex-1 py-3 rounded-xl border border-outline-variant text-on-surface font-label-caps text-label-caps hover:bg-surface-container-high transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveProfile}
                disabled={saving || !displayName.trim()}
                className="flex-1 py-3 rounded-xl bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}