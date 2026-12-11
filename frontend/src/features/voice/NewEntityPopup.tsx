"use client";

import React, { useEffect, useState } from "react";
import { PackagePlus, Check, X, Mic, Loader2 } from "lucide-react";
import { AppleButton, AppleSheetModal } from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import type { BaseUnit, NewProductDraft } from "@/types/cue";

export function NewEntityPopup({
  draft,
  onChange,
  onConfirm,
  onCancel,
}: {
  draft: NewProductDraft | null;
  onChange: (next: NewProductDraft) => void;
  onConfirm: (draft: NewProductDraft) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [cachedDraft, setCachedDraft] = useState<NewProductDraft | null>(draft);

  useEffect(() => {
    if (draft) {
      setCachedDraft(draft);
    }
    setSubmitting(false);
  }, [draft]);

  const active = draft ?? cachedDraft;
  if (!active) return null;

  const handleConfirm = async () => {
    if (submitting || !draft) return;
    triggerHaptic("success");
    setSubmitting(true);
    try {
      await onConfirm(draft);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppleSheetModal
      open={Boolean(draft)}
      onClose={onCancel}
      variant="adaptive"
      maxWidthClass="max-w-md"
      ariaLabel="Add new product"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[0.6875rem] bg-vermilion-soft text-vermilion flex items-center justify-center border border-vermilion/20 shrink-0">
              <PackagePlus className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[0.6875rem] font-mono uppercase tracking-[0.06em] text-vermilion leading-tight">
                Unlisted SKU Detected
              </p>
              <h3 className="type-title-3 text-ink mt-0.5">
                Kya naya product add karun?
              </h3>
            </div>
          </div>
          <AppleButton
            variant="ghost"
            size="icon"
            hitPadding
            onClick={onCancel}
            aria-label="Cancel new product"
          >
            <X className="w-4 h-4" />
          </AppleButton>
        </div>

        <p className="mt-2.5 type-footnote text-ink-secondary leading-relaxed">
          &ldquo;{active.name}&rdquo; catalog mein nahi mila. Verify details and say{" "}
          <span className="font-medium text-ink">&ldquo;Yes / Haan add kar do&rdquo;</span> or click Confirm.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-[0.75rem] font-medium text-ink-secondary mb-1">
              Product Name
            </label>
            <input
              type="text"
              value={active.name}
              onChange={(e) => draft && onChange({ ...draft, name: e.target.value })}
              className="w-full px-3 py-2 text-[0.9375rem] rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[0.75rem] font-medium text-ink-secondary mb-1">
                Opening Qty
              </label>
              <input
                type="number"
                min={0}
                value={active.quantity}
                onChange={(e) => draft && onChange({ ...draft, quantity: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 text-[0.9375rem] font-mono tabular-nums rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              />
            </div>
            <div>
              <label className="block text-[0.75rem] font-medium text-ink-secondary mb-1">
                Base Unit
              </label>
              <select
                value={active.baseUnit}
                onChange={(e) => draft && onChange({ ...draft, baseUnit: e.target.value as BaseUnit })}
                className="w-full px-3 py-2 text-[0.9375rem] rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              >
                <option value="piece">Piece / Bottle</option>
                <option value="packet">Packet</option>
                <option value="kg">Kilogram (kg)</option>
                <option value="litre">Litre (L)</option>
                <option value="box">Box / Peti</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[0.75rem] font-medium text-ink-secondary mb-1">
                Purchase Rate (₹)
              </label>
              <input
                type="number"
                min={0}
                value={active.costPrice}
                onChange={(e) => draft && onChange({ ...draft, costPrice: e.target.value })}
                className="w-full px-3 py-2 text-[0.9375rem] font-mono tabular-nums rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              />
            </div>
            <div>
              <label className="block text-[0.75rem] font-medium text-ink-secondary mb-1">
                Selling Price (₹)
              </label>
              <input
                type="number"
                min={0}
                value={active.sellingPrice}
                onChange={(e) => draft && onChange({ ...draft, sellingPrice: e.target.value })}
                className="w-full px-3 py-2 text-[0.9375rem] font-mono tabular-nums rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
            <Mic className="w-3.5 h-3.5 text-vermilion" />
            Say &ldquo;Yes&rdquo; or confirm
          </span>
          <div className="flex items-center gap-2">
            <AppleButton variant="secondary" size="md" disabled={submitting} onClick={onCancel}>
              Cancel
            </AppleButton>
            <AppleButton variant="primary" size="md" disabled={submitting} onClick={handleConfirm}>
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Adding...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Confirm &amp; Add
                </>
              )}
            </AppleButton>
          </div>
        </div>
      </div>
    </AppleSheetModal>
  );
}
