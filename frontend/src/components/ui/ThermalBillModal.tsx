"use client";

import React, { useEffect, useState } from "react";
import { Printer, MessageCircle, X } from "lucide-react";
import { formatINR } from "@/lib/format";
import { buildSaleBillWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import { AppleButton, AppleSheetModal } from "@/components/ui/LedgerPrimitives";
import type { Sale, StoreProfile } from "@/types/cue";

export function ThermalBillModal({
  sale,
  store,
  onClose,
  anchorEl,
  anchorRect,
}: {
  sale: Sale | null;
  store: StoreProfile;
  onClose: () => void;
  anchorEl?: HTMLElement | null;
  anchorRect?: DOMRect | null;
}) {
  const [cachedSale, setCachedSale] = useState<Sale | null>(sale);

  useEffect(() => {
    if (sale) {
      setCachedSale(sale);
    }
  }, [sale]);

  const activeSale = sale ?? cachedSale;
  if (!activeSale) return null;

  const due = Math.max(
    0,
    Number((activeSale.totalAmount - activeSale.paidAmount).toFixed(2))
  );
  const waUrl = buildWhatsAppUrl(
    undefined,
    buildSaleBillWhatsAppMessage(activeSale, store.name)
  );

  return (
    <AppleSheetModal
      open={Boolean(sale)}
      onClose={onClose}
      anchorEl={anchorEl}
      anchorRect={anchorRect}
      variant="adaptive"
      maxWidthClass="max-w-sm"
      ariaLabel="80mm Thermal / PDF Receipt"
    >
      <div className="px-4 py-3 border-b border-rule flex items-center justify-between apple-material-chrome no-print">
        <span className="text-[0.6875rem] font-mono uppercase tracking-[0.06em] text-ink-secondary apple-vibrancy-muted">
          80mm Thermal / PDF Receipt
        </span>
        <AppleButton
          variant="ghost"
          size="icon"
          hitPadding
          onClick={onClose}
          aria-label="Close thermal receipt"
        >
          <X className="w-4 h-4" />
        </AppleButton>
      </div>

      <div className="p-5 bg-white text-black font-mono text-[0.75rem] leading-[1.4] cue-printable-receipt">
        <div className="text-center border-b border-dashed border-gray-400 pb-3 mb-3">
          <p className="text-[0.875rem] font-bold uppercase tracking-[0.03em]">
            {store.name}
          </p>
          {store.city && <p className="text-[0.6875rem] text-gray-600">{store.city}</p>}
          <p className="text-[0.625rem] text-gray-500 mt-1">
            Bill #{activeSale.operationId.slice(-8).toUpperCase()} ·{" "}
            {activeSale.transactionDate}
          </p>
        </div>

        <div className="flex justify-between text-[0.6875rem] mb-2">
          <span>Customer:</span>
          <span className="font-semibold">{activeSale.customerName}</span>
        </div>

        <div className="border-t border-b border-dashed border-gray-400 py-2 my-2 space-y-1.5">
          <div className="flex justify-between text-[0.625rem] font-bold uppercase text-gray-600">
            <span>Item</span>
            <span>Amount</span>
          </div>
          {activeSale.items.map((it, idx) => (
            <div key={`${it.productId}-${idx}`} className="flex justify-between gap-2">
              <span className="truncate">
                {it.productName} × {it.quantity} {it.unit}
              </span>
              <span className="shrink-0 tabular-nums">{formatINR(it.lineTotal)}</span>
            </div>
          ))}
        </div>

        <div className="space-y-1 pt-1">
          <div className="flex justify-between font-bold text-[0.875rem]">
            <span>TOTAL</span>
            <span className="tabular-nums">{formatINR(activeSale.totalAmount)}</span>
          </div>
          <div className="flex justify-between text-[0.6875rem]">
            <span>Paid ({activeSale.paymentStatus.toUpperCase()}):</span>
            <span className="tabular-nums">{formatINR(activeSale.paidAmount)}</span>
          </div>
          {due > 0 && (
            <div className="flex justify-between text-[0.6875rem] font-semibold">
              <span>Balance Due (Khata):</span>
              <span className="tabular-nums">{formatINR(due)}</span>
            </div>
          )}
        </div>

        <p className="text-center text-[0.625rem] text-gray-500 border-t border-dashed border-gray-400 mt-4 pt-2">
          Powered by Cue Voice Business OS · Thank you!
        </p>
      </div>

      <div className="px-4 py-3 border-t border-rule apple-material-chrome flex items-center gap-2.5 no-print">
        <AppleButton
          variant="primary"
          size="md"
          onClick={() => window.print()}
          className="flex-1"
        >
          <Printer className="w-3.5 h-3.5" />
          Print / Save PDF
        </AppleButton>
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[2.375rem] px-3 py-2 rounded-[0.75rem] bg-sage text-white text-[0.8125rem] font-medium hover:opacity-92 apple-pressable apple-focus-ring"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          WhatsApp Bill
        </a>
      </div>
    </AppleSheetModal>
  );
}
