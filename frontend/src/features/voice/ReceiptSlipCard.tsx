"use client";

import React, { useState } from "react";
import { RotateCcw, ShieldCheck, ShieldAlert, Clock, History, FileDown, Check } from "lucide-react";
import { formatINR, formatShortOp } from "@/lib/format";
import { exportReceiptSlipAsPdf } from "@/lib/pdfBill";
import { triggerHaptic } from "@/lib/applePhysics";
import { StatusPill } from "@/components/ui/LedgerPrimitives";
import type { ReceiptSlip } from "@/types/cue";

function parseShelfDelta(value: string): { before: number; after: number; text: string } | null {
  const m = value.match(/(-?\d+(?:\.\d+)?)\s*(?:→|->)\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const before = Number(m[1]);
  const after = Number(m[2]);
  return { before, after, text: `${m[1]} → ${m[2]}` };
}

function ShelfMeter({ after }: { after: number }) {
  const filled = Math.max(0, Math.min(10, Math.round(after)));
  return (
    <span className="inline-flex items-center gap-[3px]" aria-hidden="true">
      {Array.from({ length: 10 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-[5px] h-3 rounded-[1.5px] transition-colors ${
            idx < filled ? "bg-[#1D1D1F]" : "bg-[#E5E5EA]"
          }`}
        />
      ))}
    </span>
  );
}

export function ReceiptSlipCard({
  receipt,
  onUndo,
  storeName,
  storeCity,
  variant = "default",
}: {
  receipt: ReceiptSlip;
  onUndo: (operationId: string) => void;
  storeName?: string;
  storeCity?: string;
  variant?: "default" | "console";
}) {
  const [showAudit, setShowAudit] = useState(false);

  const accentHex =
    receipt.status === "blocked" || receipt.kind === "damage" || receipt.kind === "expiry"
      ? "#B91C1C"
      : receipt.status === "pending_sync" || receipt.status === "corrected"
        ? "#B45309"
        : receipt.status === "undone"
          ? "#667085"
          : "#15803D";

  const pillTone =
    receipt.status === "blocked"
      ? "crimson"
      : receipt.status === "pending_sync" || receipt.status === "corrected"
        ? "ochre"
        : receipt.status === "undone"
          ? "neutral"
          : "sage";

  const statusLabel =
    receipt.status === "pending_sync"
      ? "Pending Sync"
      : receipt.status === "corrected"
        ? "Corrected"
        : receipt.status === "undone"
          ? "Reversed"
          : receipt.status === "blocked"
            ? "Blocked"
            : "Verified";

  if (variant === "console") {
    const isReadOnlyQuery = receipt.kind === "query" || (!receipt.reversible && receipt.kind !== "sale" && receipt.kind !== "receive");

    // Extract structured metric cells for sale/receive slips (QTY, RATE, PAYMENT, SHELF)
    const hasExplicitPaymentLine = receipt.lines.some((l) => /payment|paid via/i.test(l.label));
    const normalizeMetricLabel = (rawLabel: string): string => {
      if (/paid collected/i.test(rawLabel)) return "COLLECTED";
      if (/udhaar remaining/i.test(rawLabel)) return "CREDIT DUE";
      if (/total bills/i.test(rawLabel)) return "TOTAL BILLS";
      if (/total revenue/i.test(rawLabel)) return "TOTAL REVENUE";
      return rawLabel.toUpperCase();
    };
    const cells: { label: string; value: string; shelfAfter?: number }[] = [];
    for (const line of receipt.lines) {
      const qtyRateMatch = line.value.match(/^([+-]?[\d.,]+\s+\w+)\s*@\s*(₹[\d,]+(?:\.\d+)?)$/);
      if (qtyRateMatch) {
        cells.push({ label: "QTY", value: qtyRateMatch[1] });
        cells.push({ label: "RATE", value: qtyRateMatch[2] });
        if (receipt.kind === "sale" && !hasExplicitPaymentLine) {
          const isCredit =
            /udhaar|credit/i.test(receipt.title) || /udhaar|credit/i.test(receipt.subtitle);
          cells.push({ label: "PAYMENT", value: isCredit ? "Credit" : "Cash" });
        }
        continue;
      }
      if (/stock level/i.test(line.label)) {
        const shelf = parseShelfDelta(line.value);
        if (shelf) {
          cells.push({ label: "SHELF", value: shelf.text, shelfAfter: shelf.after });
          continue;
        }
      }
      cells.push({ label: normalizeMetricLabel(line.label), value: line.value });
    }

    if (isReadOnlyQuery) {
      return (
        <div className="mt-2.5 max-w-2xl animate-slip-in">
          <div className="rounded-[1rem] apple-material-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
            <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {cells.map((cell, idx) => (
                <div key={idx} className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted truncate">
                    {cell.label}
                  </p>
                  <p
                    className={`type-callout font-semibold tabular-nums mt-0.5 truncate ${
                      /collected|revenue|paid/i.test(cell.label) ? "text-sage" : "text-ink"
                    }`}
                  >
                    {cell.value}
                  </p>
                </div>
              ))}
              {receipt.amountINR !== undefined && cells.length < 4 && (
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">NET</p>
                  <p className="type-callout font-semibold type-metric text-ink mt-0.5">
                    {formatINR(receipt.amountINR)}
                  </p>
                </div>
              )}
            </div>
            {receipt.kind !== "blocked" && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[0.625rem] apple-material-pill apple-pressable apple-hit-target apple-focus-ring text-xs font-medium text-ink shrink-0"
                title="Print / Save Summary PDF"
              >
                <FileDown className="w-3.5 h-3.5 text-ink-secondary" />
                PDF
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] font-mono text-ink-muted px-1">
            {formatShortOp(receipt.operationId)} · read-only summary
          </p>
        </div>
      );
    }

    return (
      <div className="mt-2.5 max-w-2xl rounded-[1rem] bg-white border border-black/[0.07] shadow-[0_2px_10px_rgba(29,29,31,0.05)] overflow-hidden animate-slip-in">
        {/* Header */}
        <div className="px-4 py-3 border-b border-black/[0.05] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {receipt.status === "blocked" ? (
              <span className="w-5 h-5 rounded-full bg-crimson-soft text-crimson flex items-center justify-center shrink-0">
                <ShieldAlert className="w-3 h-3" />
              </span>
            ) : receipt.status === "pending_sync" ? (
              <span className="w-5 h-5 rounded-full bg-ochre-soft text-ochre flex items-center justify-center shrink-0">
                <Clock className="w-3 h-3" />
              </span>
            ) : (
              <span className="w-5 h-5 rounded-full bg-[#E8F8EE] text-[#1C8742] flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 stroke-[2.75]" />
              </span>
            )}
            <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
              <h4 className="type-subheadline font-semibold text-[#1D1D1F] tracking-tight truncate">
                {receipt.title}
              </h4>
              {receipt.subtitle && (
                <span className="text-[12px] text-[#6E6E73] truncate">· {receipt.subtitle}</span>
              )}
            </div>
          </div>

          <StatusPill tone={pillTone} className="rounded-full px-2.5 py-0.5">
            {statusLabel}
          </StatusPill>
        </div>

        {/* 3-col Ledger Metric Grid (Qty, Rate, Shelf with 10 solid vertical blocks) */}
        {cells.length > 0 && (
          <div
            className={`px-4 py-3.5 grid gap-4 items-end ${
              cells.length <= 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"
            }`}
          >
            {cells.map((cell, idx) => (
              <div key={idx} className="min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-[0.06em] text-[#86868B] truncate">
                  {cell.label}
                </p>
                {cell.shelfAfter !== undefined ? (
                  <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                    <ShelfMeter after={cell.shelfAfter} />
                    <span className="text-[11px] font-mono font-medium text-[#6E6E73] tabular-nums">
                      {cell.value}
                    </span>
                  </div>
                ) : (
                  <p className="type-subheadline font-semibold text-[#1D1D1F] tabular-nums mt-1 truncate">
                    {cell.value}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#F9F9FB] border-t border-black/[0.05] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 font-mono text-[#86868B]">
            <span>{formatShortOp(receipt.operationId)}</span>
            <span>·</span>
            <span>{receipt.transactionDate}</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {receipt.amountINR !== undefined && (
              <span className="text-[15px] font-mono font-bold type-metric text-[#1D1D1F] mr-1">
                {formatINR(receipt.amountINR)}
              </span>
            )}
            {receipt.kind !== "blocked" && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity });
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-[#F5F5F7] apple-pressable apple-hit-target apple-focus-ring text-[#1D1D1F] font-medium"
                title="Print / Save Bill as PDF"
              >
                <FileDown className="w-3 h-3 text-[#6E6E73]" />
                PDF
              </button>
            )}
            {receipt.auditTrail && receipt.auditTrail.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  setShowAudit((v) => !v);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-black/[0.04] text-[#6E6E73] apple-pressable apple-hit-target apple-focus-ring transition-colors"
              >
                <History className="w-3 h-3" />
                Audit ({receipt.auditTrail.length})
              </button>
            )}
            {receipt.reversible && receipt.status === "saved" && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("medium");
                  onUndo(receipt.operationId);
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-[#F5F5F7] apple-pressable apple-hit-target apple-focus-ring text-[#1D1D1F] font-medium"
              >
                <RotateCcw className="w-3 h-3 text-[#6E6E73]" />
                Reverse
              </button>
            )}
          </div>
        </div>

        {showAudit && receipt.auditTrail && (
          <div className="px-4 py-2 border-t border-black/[0.05] bg-[#F5F5F7]/70 space-y-1 text-[11px] text-[#6E6E73]">
            {receipt.auditTrail.map((a, i) => (
              <div key={i} className="flex items-center justify-between gap-2 font-mono">
                <span className="truncate">
                  [{a.timestamp}] {a.action}
                </span>
                <span className="text-[#86868B] truncate">{a.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="receipt-slip apple-material-card rounded-[1rem] p-4 pl-5 mt-3 max-w-2xl animate-slip-in"
      style={{ "--slip-accent": accentHex } as React.CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {receipt.status === "blocked" ? (
              <ShieldAlert className="w-3.5 h-3.5 text-crimson shrink-0" />
            ) : receipt.status === "pending_sync" ? (
              <Clock className="w-3.5 h-3.5 text-ochre shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-sage shrink-0" />
            )}
            <h4 className="type-subheadline font-semibold text-ink tracking-tight truncate">
              {receipt.title}
            </h4>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5 truncate">{receipt.subtitle}</p>
        </div>

        <StatusPill tone={pillTone} className="shrink-0">
          {statusLabel}
        </StatusPill>
      </div>

      {receipt.lines.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-rule space-y-1.5">
          {receipt.lines.map((line, idx) => {
            const valTone =
              line.tone === "sage"
                ? "text-sage font-medium"
                : line.tone === "crimson"
                  ? "text-crimson font-medium"
                  : line.tone === "ochre"
                    ? "text-ochre font-medium"
                    : "text-ink";
            return (
              <div key={idx} className="flex items-center justify-between text-xs gap-3">
                <span className="text-ink-secondary truncate">{line.label}</span>
                <span className={`font-mono tabular-nums shrink-0 ${valTone}`}>{line.value}</span>
              </div>
            );
          })}
        </div>
      )}

      {receipt.amountINR !== undefined && (
        <div className="mt-2.5 pt-2.5 border-t border-rule flex items-baseline justify-between gap-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
            Net Amount
          </span>
          <span className="text-base font-mono font-semibold type-metric text-ink">
            {formatINR(receipt.amountINR)}
          </span>
        </div>
      )}

      <div className="mt-3 pt-2 border-t border-rule/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <div className="flex items-center gap-2 font-mono">
          <span>{formatShortOp(receipt.operationId)}</span>
          <span>·</span>
          <span>{receipt.transactionDate}</span>
        </div>

        <div className="flex items-center gap-2">
          {receipt.kind !== "blocked" && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[0.5rem] apple-material-pill apple-pressable apple-hit-target apple-focus-ring text-ink font-medium"
              title="Print / Save Bill as PDF"
            >
              <FileDown className="w-3 h-3 text-ink-secondary" />
              PDF
            </button>
          )}
          {receipt.auditTrail && receipt.auditTrail.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                setShowAudit((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[0.5rem] hover:bg-paper-subtle text-ink-secondary apple-pressable apple-hit-target apple-focus-ring transition-colors"
            >
              <History className="w-3 h-3" />
              Audit ({receipt.auditTrail.length})
            </button>
          )}
          {receipt.reversible && receipt.status === "saved" && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("medium");
                onUndo(receipt.operationId);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[0.5rem] apple-material-pill apple-pressable apple-hit-target apple-focus-ring text-ink font-medium"
            >
              <RotateCcw className="w-3 h-3 text-ink-secondary" />
              Reverse
            </button>
          )}
        </div>
      </div>

      {showAudit && receipt.auditTrail && (
        <div className="mt-2 pt-2 border-t border-rule space-y-1 text-[11px] text-ink-secondary">
          {receipt.auditTrail.map((a, i) => (
            <div key={i} className="flex items-center justify-between gap-2 font-mono">
              <span className="truncate">
                [{a.timestamp}] {a.action}
              </span>
              <span className="text-ink-muted truncate">{a.summary}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
