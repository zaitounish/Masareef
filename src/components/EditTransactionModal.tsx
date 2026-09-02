"use client";

import React, { useState, useEffect } from "react";
import { useStore } from "@/lib/store";
import { Transaction, Category, DEFAULT_CATEGORIES } from "@/lib/types";

interface EditTransactionModalProps {
  transaction: Transaction;
  onClose: () => void;
}

export function EditTransactionModal({ transaction, onClose }: EditTransactionModalProps) {
  const { state, updateTransaction, deleteTransaction } = useStore();
  const [amount, setAmount] = useState(String(transaction.amount));
  const [description, setDescription] = useState(transaction.description);
  const [category, setCategory] = useState<Category>(transaction.category);
  const [date, setDate] = useState(transaction.date);
  const [saving, setSaving] = useState(false);

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const handleSave = async () => {
    const parsed = Number(amount);
    if (!parsed || parsed <= 0) return;
    setSaving(true);
    try {
      await updateTransaction(transaction.id, {
        amount: parsed,
        description: description.trim(),
        category,
        date,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete "${transaction.description}"?`)) return;
    await deleteTransaction(transaction.id);
    onClose();
  };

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
        aria-label="Edit transaction"
        className="relative w-full sm:w-[400px] max-h-[90vh] bg-surface rounded-t-2xl sm:rounded-2xl flex flex-col shadow-2xl border border-outline-variant/20 animate-in fade-in slide-in-from-bottom-4 duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-outline-variant px-lg py-4 bg-surface flex-shrink-0 sm:px-lg sm:py-4">
          <h3 className="font-title-md text-title-md text-on-surface">Edit Transaction</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition-colors"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-lg pb-safe">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-4">
              <div>
                <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                  AMOUNT ({state.currency})
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 font-mono-data text-mono-data text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </div>

              <div>
                <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                  DESCRIPTION
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What was this for?"
                  className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-4 py-3 text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </div>

              <div className="flex gap-4">
                <div className="flex-1">
                  <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                    DATE
                  </label>
                  <input
                    type="date"
                    value={date.split('T')[0]}
                    onChange={(e) => setDate(new Date(e.target.value + 'T12:00:00').toISOString())}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-3 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                  />
                </div>

                <div className="flex-1">
                  <label className="font-label-caps text-label-caps text-on-surface-variant mb-1 block">
                    CATEGORY
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Category)}
                    className="w-full bg-surface-container-high border border-outline-variant rounded-lg px-3 py-3 text-on-surface font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                  >
                    {(state.categories.length > 0
                      ? state.categories
                      : DEFAULT_CATEGORIES
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={handleDelete}
                  className="px-4 py-3 rounded-xl bg-error/10 text-error font-label-caps text-label-caps hover:bg-error/20 transition-all border border-error/20"
                >
                  Delete
                </button>
                <div className="flex-1" />
                <button
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-outline-variant text-on-surface font-label-caps text-label-caps hover:bg-surface-container-high transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving || !Number(amount) || !description.trim()}
                  className="px-6 py-3 rounded-xl bg-primary text-on-primary font-label-caps text-label-caps hover:brightness-110 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}