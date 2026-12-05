"use client";

import React from "react";
import { Printer, MessageCircle, X } from "lucide-react";
import { formatINR } from "@/lib/format";
import { buildSaleBillWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import type { Sale, StoreProfile } from "@/types/cue";

export function ThermalBillModal({
  sale,
  store,
  onClose,
}: {
  sale: Sale | null;
  store: StoreProfile;
  onClose: () => void;
}) {
  if (!sale) return null;

  const due = Math.max(0, Number((sale.totalAmount - sale.paidAmount).toFixed(2)));
  const waUrl = buildWhatsAppUrl(undefined, buildSaleBillWhatsAppMessage(sale, store.name));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm bg-paper-elevated border border-rule-strong rounded-2xl shadow-dock overflow-hidden">
        <div className="px-4 py-3 border-b border-rule flex items-center justify-between no-print">
          <span className="text-xs font-mono uppercase tracking-wider text-ink-secondary">
            80mm Thermal / PDF Receipt
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper-subtle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 bg-white text-black font-mono text-xs cue-printable-receipt">
          <div className="text-center border-b border-dashed border-gray-400 pb-3 mb-3">
            <p className="text-sm font-bold uppercase tracking-wide">{store.name}</p>
            {store.city && <p className="text-[11px] text-gray-600">{store.city}</p>}
            <p className="text-[10px] text-gray-500 mt-1">
              Bill #{sale.operationId.slice(-8).toUpperCase()} · {sale.transactionDate}
            </p>
          </div>

          <div className="flex justify-between text-[11px] mb-2">
            <span>Customer:</span>
            <span className="font-semibold">{sale.customerName}</span>
          </div>

          <div className="border-t border-b border-dashed border-gray-400 py-2 my-2 space-y-1.5">
            <div className="flex justify-between text-[10px] font-bold uppercase text-gray-600">
              <span>Item</span>
              <span>Amount</span>
            </div>
            {sale.items.map((it, idx) => (
              <div key={`${it.productId}-${idx}`} className="flex justify-between gap-2">
                <span className="truncate">
                  {it.productName} × {it.quantity} {it.unit}
                </span>
                <span className="shrink-0 tabular-nums">{formatINR(it.lineTotal)}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1 pt-1">
            <div className="flex justify-between font-bold text-sm">
              <span>TOTAL</span>
              <span className="tabular-nums">{formatINR(sale.totalAmount)}</span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span>Paid ({sale.paymentStatus.toUpperCase()}):</span>
              <span className="tabular-nums">{formatINR(sale.paidAmount)}</span>
            </div>
            {due > 0 && (
              <div className="flex justify-between text-[11px] font-semibold">
                <span>Balance Due (Khata):</span>
                <span className="tabular-nums">{formatINR(due)}</span>
              </div>
            )}
          </div>

          <p className="text-center text-[10px] text-gray-500 border-t border-dashed border-gray-400 mt-4 pt-2">
            Powered by Cue Voice Business OS · Thank you!
          </p>
        </div>

        <div className="px-4 py-3 border-t border-rule bg-paper-subtle flex items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-ink text-paper text-xs font-medium hover:bg-ink/90 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sage text-white text-xs font-medium hover:opacity-90 transition-opacity"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp Bill
          </a>
        </div>
      </div>
    </div>
  );
}
