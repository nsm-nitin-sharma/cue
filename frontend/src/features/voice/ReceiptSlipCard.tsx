"use client";

import React, { useState } from "react";
import { RotateCcw, ShieldCheck, ShieldAlert, Clock, History, FileDown, CheckCircle2 } from "lucide-react";
import { formatINR, formatShortOp } from "@/lib/format";
import { exportReceiptSlipAsPdf } from "@/lib/pdfBill";
import { StatusPill } from "@/components/ui/LedgerPrimitives";
import type { ReceiptSlip } from "@/types/cue";

function parseShelfDelta(value: string): { before: number; after: number; text: string } | null {
  const m = value.match(/(-?\d+(?:\.\d+)?)\s*(?:→|->)\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const before = Number(m[1]);
  const after = Number(m[2]);
  return { before, after, text: `${m[1]}→${m[2]}` };
}

function ShelfMeter({ after }: { after: number }) {
  const filled = Math.max(0, Math.min(10, Math.round(after)));
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {Array.from({ length: 10 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-[5px] h-2.5 rounded-[2px] ${
            idx < filled ? "bg-[#181614]" : "bg-[#E6E1D6]"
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
          <div className="rounded-xl bg-white border border-[#E6E1D6] px-4 py-3 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {cells.map((cell, idx) => (
                <div key={idx} className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C958B] truncate">
                    {cell.label}
                  </p>
                  <p
                    className={`text-sm font-semibold tabular-nums mt-0.5 truncate ${
                      /collected|revenue|paid/i.test(cell.label) ? "text-[#1F8248]" : "text-[#181614]"
                    }`}
                  >
                    {cell.value}
                  </p>
                </div>
              ))}
              {receipt.amountINR !== undefined && cells.length < 4 && (
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C958B]">NET</p>
                  <p className="text-sm font-semibold tabular-nums text-[#181614] mt-0.5">
                    {formatINR(receipt.amountINR)}
                  </p>
                </div>
              )}
            </div>
            {receipt.kind !== "blocked" && (
              <button
                type="button"
                onClick={() => exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2DDD0] bg-white hover:border-[#181614] text-xs font-medium text-[#181614] transition-colors shrink-0"
                title="Print / Save Summary PDF"
              >
                <FileDown className="w-3.5 h-3.5 text-[#7D766D]" />
                PDF
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] font-mono text-[#9C958B] px-1">
            {formatShortOp(receipt.operationId)} · read-only summary
          </p>
        </div>
      );
    }

    return (
      <div className="mt-2.5 max-w-2xl rounded-xl bg-white border border-[#E6E1D6] shadow-[0_1px_2px_rgba(24,22,20,0.04)] overflow-hidden animate-slip-in">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#F1EDE4] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {receipt.status === "blocked" ? (
              <ShieldAlert className="w-4 h-4 text-[#C8372D] shrink-0" />
            ) : receipt.status === "pending_sync" ? (
              <Clock className="w-4 h-4 text-[#B47814] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#1F8248] shrink-0" />
            )}
            <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
              <h4 className="text-[13px] font-semibold text-[#181614] tracking-tight truncate">
                {receipt.title}
              </h4>
              <span className="text-[11px] text-[#7D766D] truncate">{receipt.subtitle}</span>
            </div>
          </div>

          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase tracking-wider ${
              receipt.status === "blocked"
                ? "bg-[#FDF2F2] text-[#C8372D]"
                : receipt.status === "pending_sync" || receipt.status === "corrected"
                  ? "bg-[#FEFBF2] text-[#B47814]"
                  : receipt.status === "undone"
                    ? "bg-[#F1EDE4] text-[#7D766D]"
                    : "bg-[#EBF7F0] text-[#1F8248]"
            }`}
          >
            {statusLabel}
          </span>
        </div>

        {/* 4-column Ledger Metric Row */}
        {cells.length > 0 && (
          <div className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
            {cells.map((cell, idx) => (
              <div key={idx} className="min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C958B] truncate">
                  {cell.label}
                </p>
                {cell.shelfAfter !== undefined ? (
                  <div className="mt-1 flex items-center gap-1.5">
                    <ShelfMeter after={cell.shelfAfter} />
                    <span className="text-[11px] font-mono font-medium text-[#5C564E] tabular-nums">
                      {cell.value}
                    </span>
                  </div>
                ) : (
                  <p className="text-[13px] font-semibold text-[#181614] tabular-nums mt-0.5 truncate">
                    {cell.value}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#FAF8F3] border-t border-[#F1EDE4] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 font-mono text-[#7D766D]">
            <span>{formatShortOp(receipt.operationId)}</span>
            <span>·</span>
            <span>{receipt.transactionDate}</span>
          </div>

          <div className="flex items-center gap-2">
            {receipt.amountINR !== undefined && (
              <span className="text-[15px] font-bold tabular-nums text-[#181614] mr-1">
                {formatINR(receipt.amountINR)}
              </span>
            )}
            {receipt.kind !== "blocked" && (
              <button
                type="button"
                onClick={() => exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2DDD0] bg-white hover:border-[#181614] text-[#181614] font-medium transition-colors"
                title="Print / Save Bill as PDF"
              >
                <FileDown className="w-3 h-3 text-[#7D766D]" />
                PDF
              </button>
            )}
            {receipt.auditTrail && receipt.auditTrail.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAudit((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-transparent hover:border-[#E2DDD0] hover:bg-white text-[#5C564E] transition-colors"
              >
                <History className="w-3 h-3" />
                Audit ({receipt.auditTrail.length})
              </button>
            )}
            {receipt.reversible && receipt.status === "saved" && (
              <button
                type="button"
                onClick={() => onUndo(receipt.operationId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2DDD0] bg-white hover:border-[#181614] text-[#181614] font-medium transition-colors"
              >
                <RotateCcw className="w-3 h-3 text-[#7D766D]" />
                Reverse
              </button>
            )}
          </div>
        </div>

        {showAudit && receipt.auditTrail && (
          <div className="px-4 py-2 border-t border-[#F1EDE4] bg-white space-y-1 text-[11px] text-[#5C564E]">
            {receipt.auditTrail.map((a, i) => (
              <div key={i} className="flex items-center justify-between font-mono">
                <span>
                  [{a.timestamp}] {a.action}
                </span>
                <span className="text-[#9C958B]">{a.summary}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="receipt-slip rounded-xl p-4 pl-5 mt-3 max-w-2xl animate-slip-in"
      style={{ "--slip-accent": accentHex } as React.CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {receipt.status === "blocked" ? (
              <ShieldAlert className="w-3.5 h-3.5 text-crimson shrink-0" />
            ) : receipt.status === "pending_sync" ? (
              <Clock className="w-3.5 h-3.5 text-ochre shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-sage shrink-0" />
            )}
            <h4 className="text-[13px] font-semibold text-ink tracking-tight">
              {receipt.title}
            </h4>
          </div>
          <p className="text-[11px] text-ink-muted mt-0.5">{receipt.subtitle}</p>
        </div>

        <StatusPill tone={pillTone}>{statusLabel}</StatusPill>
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
              <div key={idx} className="flex items-center justify-between text-xs gap-4">
                <span className="text-ink-secondary">{line.label}</span>
                <span className={`font-mono tabular-nums ${valTone}`}>{line.value}</span>
              </div>
            );
          })}
        </div>
      )}

      {receipt.amountINR !== undefined && (
        <div className="mt-2.5 pt-2.5 border-t border-rule flex items-baseline justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
            Net Amount
          </span>
          <span className="text-base font-mono font-semibold tabular-nums text-ink">
            {formatINR(receipt.amountINR)}
          </span>
        </div>
      )}

      <div className="mt-3 pt-2 border-t border-rule/60 flex items-center justify-between text-[11px] text-ink-muted">
        <div className="flex items-center gap-2 font-mono">
          <span>{formatShortOp(receipt.operationId)}</span>
          <span>·</span>
          <span>{receipt.transactionDate}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {receipt.kind !== "blocked" && (
            <button
              type="button"
              onClick={() => exportReceiptSlipAsPdf(receipt, { name: storeName, city: storeCity })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rule hover:border-rule-strong hover:bg-paper-subtle text-ink-secondary hover:text-ink transition-colors"
              title="Print / Save Bill as PDF"
            >
              <FileDown className="w-3 h-3" />
              PDF
            </button>
          )}
          {receipt.auditTrail && receipt.auditTrail.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAudit((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-paper-subtle text-ink-secondary transition-colors"
            >
              <History className="w-3 h-3" />
              Audit ({receipt.auditTrail.length})
            </button>
          )}
          {receipt.reversible && receipt.status === "saved" && (
            <button
              type="button"
              onClick={() => onUndo(receipt.operationId)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rule hover:border-rule-strong hover:bg-paper-subtle text-ink-secondary hover:text-ink transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reverse
            </button>
          )}
        </div>
      </div>

      {showAudit && receipt.auditTrail && (
        <div className="mt-2 pt-2 border-t border-rule space-y-1 text-[11px] text-ink-secondary">
          {receipt.auditTrail.map((a, i) => (
            <div key={i} className="flex items-center justify-between font-mono">
              <span>
                [{a.timestamp}] {a.action}
              </span>
              <span className="text-ink-muted">{a.summary}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
