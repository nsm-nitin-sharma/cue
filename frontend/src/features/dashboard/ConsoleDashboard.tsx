"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Volume2,
  ArrowRight,
  Mic,
  Check,
  X,
  MessageCircle,
  PackagePlus,
} from "lucide-react";
import { LivingAcousticOrb } from "@/features/voice/LivingAcousticOrb";
import { ReceiptSlipCard } from "@/features/voice/ReceiptSlipCard";
import { CueMascot } from "@/features/voice/CueMascot";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, getTodayIST } from "@/lib/format";
import { speakReply } from "@/lib/tts";
import { buildSupplierReorderWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import type { LanguageMode, Product } from "@/types/cue";

function StockMiniBars({ stock, threshold }: { stock: number; threshold: number }) {
  const maxRef = Math.max(10, threshold * 2);
  const filled = Math.max(0, Math.min(5, Math.round((stock / maxRef) * 5)));
  return (
    <div className="flex items-center gap-0.5 mt-1" aria-hidden="true">
      {Array.from({ length: 5 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-1 h-2.5 rounded-[1.5px] ${
            idx < filled ? "bg-[#181614]" : "bg-[#E6E1D6]"
          }`}
        />
      ))}
    </div>
  );
}

export function ConsoleDashboard() {
  const {
    store,
    mascot,
    todayStats,
    products,
    sales,
    customerPayments,
    customers,
    suppliers,
    activeConversation,
    activeDate,
    setActiveDate,
    selectClarificationCandidate,
    submitCommand,
    undoReceipt,
    language,
    setLanguage,
    ttsEnabled,
    pendingConfirmation,
    confirmPendingHighValue,
    cancelPendingHighValue,
    setScannerOpen,
  } = useCueWorkspace();

  const [snoozedIds, setSnoozedIds] = useState<string[]>([]);
  const [reorderTarget, setReorderTarget] = useState<{
    product: Product;
    qty: string;
    supplierId: string;
  } | null>(null);
  const [externalTypePrompt, setExternalTypePrompt] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const hasMountedRef = useRef(false);
  const prevDateRef = useRef<string>(activeDate);
  const prevCountRef = useRef<number>(activeConversation.entries.length);

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const count = activeConversation.entries.length;
    const isInitialOrDateSwitch =
      !hasMountedRef.current || prevDateRef.current !== activeDate || prevCountRef.current === 0;

    if (isInitialOrDateSwitch) {
      if (container) container.scrollTop = container.scrollHeight;
      hasMountedRef.current = true;
    } else if (count > prevCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }

    prevDateRef.current = activeDate;
    prevCountRef.current = count;
  }, [activeConversation.entries.length, activeDate]);

  useEffect(() => {
    if (!reorderTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setReorderTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reorderTarget]);

  const todayDate = getTodayIST();
  const isViewingToday = activeDate === todayDate;
  const entries = activeConversation.entries;

  const activeDaySales = useMemo(
    () => sales.filter((s) => s.transactionDate === activeDate && s.status === "active"),
    [activeDate, sales]
  );
  const activeDayPriorCollected = useMemo(
    () =>
      customerPayments
        .filter((p) => p.status === "active" && p.transactionDate === activeDate)
        .reduce((a, p) => a + (p.priorCollected || 0), 0),
    [activeDate, customerPayments]
  );
  const activeSalesTotal = useMemo(
    () => activeDaySales.reduce((a, s) => a + s.totalAmount, 0) + activeDayPriorCollected,
    [activeDayPriorCollected, activeDaySales]
  );
  const activeCollectedTotal = useMemo(
    () => activeDaySales.reduce((a, s) => a + s.paidAmount, 0) + activeDayPriorCollected,
    [activeDayPriorCollected, activeDaySales]
  );
  const activeCreditIssued = useMemo(
    () => Math.max(0, activeDaySales.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0)),
    [activeDaySales]
  );

  const lastSale = activeDaySales[0];
  const lastSaleItemName = lastSale?.items?.[0]?.productName ?? "Walk-in sale";

  const formattedSales = formatINR(activeSalesTotal);
  const [salesWhole, salesDec] = formattedSales.split(".");
  const collectedPct =
    activeSalesTotal > 0
      ? Math.min(100, Math.round((activeCollectedTotal / activeSalesTotal) * 100))
      : 100;
  const cardCreditAmount = isViewingToday ? todayStats.outstandingTotal : activeCreditIssued;

  const pendingCustomers = useMemo(
    () =>
      customers
        .filter((c) => !c.areaNote?.startsWith("[SUPPLIER]") && c.outstandingBalance > 0)
        .sort((a, b) => b.outstandingBalance - a.outstandingBalance),
    [customers]
  );

  const sortedLowStock = useMemo(
    () =>
      [...products]
        .filter((p) => p.stock <= p.lowStockThreshold)
        .sort((a, b) => a.stock - b.stock),
    [products]
  );
  const outOfStockCount = useMemo(
    () => sortedLowStock.filter((p) => p.stock <= 0).length,
    [sortedLowStock]
  );
  const runningLowCount = sortedLowStock.length - outOfStockCount;

  const approvalCandidates = useMemo(
    () => sortedLowStock.filter((p) => !snoozedIds.includes(p.id)),
    [snoozedIds, sortedLowStock]
  );
  const topApprovalProduct = approvalCandidates[0] ?? null;

  // Build concise recent command history from current conversation entries
  const recentCommands = useMemo(() => {
    const items: { id: string; query: string; meta: string }[] = [];
    for (let i = entries.length - 1; i >= 0 && items.length < 3; i -= 1) {
      const e = entries[i];
      if (e.role !== "user") continue;
      const nextAst = entries[i + 1]?.role === "assistant" ? entries[i + 1] : null;
      const metaLabel = nextAst?.receipt
        ? `${nextAst.receipt.kind === "query" ? "Summary" : "Saved"} · ${nextAst.receipt.status === "saved" ? "Verified" : nextAst.receipt.status}`
        : e.timestamp;
      items.push({ id: e.id, query: e.content, meta: `${metaLabel} · ${e.timestamp}` });
    }
    return items;
  }, [entries]);

  const openReorderDraft = (product: Product) => {
    const suggestedQty = Math.max(10, product.lowStockThreshold * 2);
    setReorderTarget({
      product,
      qty: String(suggestedQty),
      supplierId: suppliers[0]?.id ?? "",
    });
  };

  const selectedSupplier = suppliers.find((s) => s.id === reorderTarget?.supplierId);
  const reorderMsg = reorderTarget
    ? buildSupplierReorderWhatsAppMessage(store.name, [
        {
          name: reorderTarget.product.sizeLabel
            ? `${reorderTarget.product.name} (${reorderTarget.product.sizeLabel})`
            : reorderTarget.product.name,
          suggested_reorder_qty: Math.max(1, Number(reorderTarget.qty) || 10),
          unit: reorderTarget.product.baseUnit,
        },
      ])
    : "";

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3.5 px-4 sm:px-6 py-3.5 max-w-[1440px] w-full mx-auto overflow-y-auto lg:overflow-hidden">
      {/* Top 4-Card KPI Hero Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {/* Card 1: Dark Obsidian Sales Card */}
        <div className="rounded-2xl bg-[#181614] text-white p-4 shadow-[0_2px_6px_rgba(24,22,20,0.08)] flex flex-col justify-between min-h-[104px]">
          <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9C958B]">
            SALES · {activeDate === todayDate ? "TODAY" : activeConversation.label.toUpperCase()}
          </p>
          <div className="mt-1 flex items-baseline">
            <span className="text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none">
              {salesWhole}
            </span>
            {salesDec && (
              <span className="text-sm font-semibold text-[#9C958B] tabular-nums ml-0.5">
                .{salesDec}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#9C958B] mt-2 truncate">
            {activeDaySales.length} {activeDaySales.length === 1 ? "bill" : "bills"}
            {lastSale ? ` · last ${lastSaleItemName} ${formatINR(lastSale.totalAmount)}` : " · ready to record"}
          </p>
        </div>

        {/* Card 2: Collected */}
        <div className="rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[104px]">
          <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7D766D]">
            COLLECTED
          </p>
          <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#1F8248] tabular-nums leading-none mt-1">
            {formatINR(activeCollectedTotal)}
          </p>
          <div className="mt-2 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-[#EAE5D9] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1F8248] transition-all duration-500"
                style={{ width: `${collectedPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#7D766D] truncate">
              {collectedPct}% collected · cash + online
            </p>
          </div>
        </div>

        {/* Card 3: Credit Due */}
        <div className="rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[104px]">
          <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7D766D]">
            {isViewingToday ? "CREDIT DUE" : `CREDIT · ${activeConversation.label.toUpperCase()}`}
          </p>
          <p
            className={`text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none mt-1 ${
              cardCreditAmount > 0 ? "text-[#B47814]" : "text-[#181614]"
            }`}
          >
            {formatINR(cardCreditAmount)}
          </p>
          <p className="text-[11px] text-[#7D766D] mt-2 truncate">
            {isViewingToday
              ? `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  pendingCustomers.length === 0 ? "all settled" : `${pendingCustomers.length} pending`
                }`
              : `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  activeCreditIssued === 0 ? "all cash/online" : "day credit"
                }`}
          </p>
        </div>

        {/* Card 4: Low Stock */}
        <div className="rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[104px]">
          <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7D766D]">
            LOW STOCK
          </p>
          <p
            className={`text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none mt-1 ${
              sortedLowStock.length > 0 ? "text-[#C8372D]" : "text-[#1F8248]"
            }`}
          >
            {sortedLowStock.length === 0
              ? "All healthy"
              : `${sortedLowStock.length} ${sortedLowStock.length === 1 ? "item" : "items"}`}
          </p>
          <p className="text-[11px] text-[#7D766D] mt-2 truncate">
            {sortedLowStock.length === 0
              ? "No stock alerts right now"
              : `${outOfStockCount} out of stock · ${runningLowCount} running low`}
          </p>
        </div>
      </section>

      {/* Main Split Workspace: Center Cue Console + Right Operational Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_312px] xl:grid-cols-[minmax(0,1fr)_336px] gap-4 lg:flex-1 lg:min-h-0">
        {/* Left/Center Main Card: Cue Console */}
        <section className="h-[540px] sm:h-[580px] lg:h-auto lg:min-h-0 rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col overflow-hidden">
          {/* Console Header with AI Input/Output Language Toggle */}
          <div className="px-5 py-3 border-b border-[#EDE8DC] flex items-center justify-between gap-3 shrink-0 bg-[#FCFAF6]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#FDF1EC] border border-[#F5D4C6] overflow-hidden shrink-0">
                <CueMascot variant={mascot} mood="idle" />
              </div>
              <h1 className="text-[13px] font-semibold tracking-tight text-[#181614] truncate">
                Cue Console
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-[10px] font-mono uppercase tracking-wider text-[#9C958B]">
                VOICE LANG
              </span>
              <div
                className="flex items-center p-0.5 rounded-xl bg-[#F1EDE4] border border-[#E2DDD0]"
                title="AI voice recognition & reply language"
              >
                {(
                  [
                    { code: "hinglish", label: "Hinglish" },
                    { code: "hi", label: "हिंदी" },
                    { code: "en", label: "EN" },
                  ] as { code: LanguageMode; label: string }[]
                ).map((item) => {
                  const active = language === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => setLanguage(item.code)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                        active
                          ? "bg-white text-[#181614] shadow-xs font-semibold"
                          : "text-[#7D766D] hover:text-[#181614]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Scrollable Console Thread + Floating Translucent Orb Dock */}
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <div
              ref={scrollContainerRef}
              className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-44 space-y-4 bg-[#FAF8F3]/40"
            >
            {activeDate !== todayDate && todayDate && (
              <div className="px-4 py-2.5 rounded-xl bg-white border border-[#E6E1D6] flex items-center justify-between">
                <p className="text-xs text-[#5C564E]">
                  Viewing archive:{" "}
                  <span className="font-semibold text-[#181614]">{activeConversation.label}</span>{" "}
                  <span className="font-mono text-[#9C958B]">({activeConversation.date})</span>
                </p>
                <button
                  type="button"
                  onClick={() => setActiveDate(todayDate)}
                  className="text-xs font-medium text-[#C84723] hover:underline"
                >
                  Return to Today
                </button>
              </div>
            )}

            {entries.length <= 2 && activeDate === todayDate && (
              <div className="p-4 rounded-xl bg-white border border-[#E6E1D6] space-y-2.5">
                <p className="text-xs font-medium text-[#181614]">
                  Speak or type a command — Cue updates inventory, bills, and credit live.
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    "2 Maggi sold",
                    "How much sold today?",
                    "Who has pending credit?",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => submitCommand(sample)}
                      className="px-3 py-1 rounded-full text-xs bg-[#FAF8F3] border border-[#E2DDD0] hover:border-[#C84723]/50 hover:bg-[#FDF1EC] text-[#181614] transition-colors"
                    >
                      &ldquo;{sample}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            )}

            {entries.map((entry, idx) => {
              const isLatest = idx === entries.length - 1;
              if (entry.role === "user") {
                return (
                  <div key={entry.id} className="flex flex-col items-end animate-slip-in">
                    <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#E9BD5A] text-[#181614] px-4 py-2 shadow-[0_1px_1px_rgba(24,22,20,0.06)]">
                      <p className="text-sm font-medium leading-snug">{entry.content}</p>
                    </div>
                    <span className="text-[10px] font-mono text-[#9C958B] mt-1 pr-1">
                      {entry.timestamp}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={entry.id}
                  className={`animate-slip-in ${isLatest ? "opacity-100" : "opacity-95"}`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 w-7 h-7 shrink-0 rounded-lg bg-[#FDF1EC] border border-[#F5D4C6] overflow-hidden">
                      <CueMascot variant={mascot} mood="idle" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm text-[#181614] leading-relaxed">{entry.content}</p>
                        <button
                          type="button"
                          onClick={() => speakReply(entry.content, language, true || ttsEnabled)}
                          className="p-1 rounded-md text-[#9C958B] hover:text-[#C84723] hover:bg-white transition-colors shrink-0"
                          title="Replay spoken response"
                          aria-label="Replay spoken response"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {entry.clarification?.candidates && entry.clarification.candidates.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {entry.clarification.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => selectClarificationCandidate(cand)}
                              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#D6D0C3] text-[#181614] hover:border-[#C84723] hover:bg-[#FDF1EC] transition-all"
                            >
                              <span>{cand.label}</span>
                              {cand.meta && (
                                <span className="text-[11px] font-mono text-[#7D766D]">
                                  {cand.meta}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}

                      {entry.clarification?.kind === "memory_boundary" && (
                        <div className="mt-2.5">
                          <Link
                            href="/reports"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#D6D0C3] text-[#181614] hover:border-[#181614] transition-colors"
                          >
                            Open Ledger Archive
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      )}

                      {(entry.receipts && entry.receipts.length > 0
                        ? entry.receipts
                        : entry.receipt
                          ? [entry.receipt]
                          : []
                      ).map((slip) => (
                        <ReceiptSlipCard
                          key={slip.id}
                          receipt={slip}
                          onUndo={undoReceipt}
                          storeName={store.name}
                          storeCity={store.city}
                          variant="console"
                        />
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
            </div>

            {/* Translucent Blurred Floating Voice Dock inside Console */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
              <div className="pointer-events-auto">
                <LivingAcousticOrb
                  variant="console"
                  externalTypePrompt={externalTypePrompt}
                  onClearExternalTypePrompt={() => setExternalTypePrompt(null)}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Right Sidebar Operational Rail */}
        <aside className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto no-scrollbar pb-2">
          {/* 1. Needs Your Approval Card */}
          {pendingConfirmation ? (
            <div className="rounded-2xl bg-[#FEFBF2] border border-[#F0DCA2] p-4 space-y-3 shadow-[0_1px_2px_rgba(24,22,20,0.03)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#181614]">Needs your approval</span>
                <span className="w-5 h-5 rounded-full bg-[#EAB308] text-[#181614] text-[10px] font-bold inline-flex items-center justify-center">
                  1
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FDF1EC] border border-[#F5D4C6] overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="thinking" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#181614]">{pendingConfirmation.title}</p>
                  <p className="text-[11px] text-[#5C564E] mt-0.5 leading-relaxed">
                    {pendingConfirmation.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={confirmPendingHighValue}
                  className="px-3 py-1.5 rounded-lg bg-[#181614] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  Approve &amp; save
                </button>
                <button
                  type="button"
                  onClick={cancelPendingHighValue}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#E2DDD0] text-xs font-medium text-[#5C564E] hover:text-[#181614]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : topApprovalProduct ? (
            <div className="rounded-2xl bg-[#FEFBF2] border border-[#F0DCA2] p-4 space-y-3 shadow-[0_1px_2px_rgba(24,22,20,0.03)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#181614]">Needs your approval</span>
                <span className="w-5 h-5 rounded-full bg-[#EAB308] text-[#181614] text-[10px] font-bold inline-flex items-center justify-center">
                  {approvalCandidates.length}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FDF1EC] border border-[#F5D4C6] overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="idle" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#181614]">
                    {topApprovalProduct.name} {topApprovalProduct.stock <= 0 ? "is out of stock" : "is running low"}
                  </p>
                  <p className="text-[11px] text-[#5C564E] mt-0.5 leading-relaxed">
                    Cue prepared a reorder message for your supplier.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openReorderDraft(topApprovalProduct)}
                  className="px-3 py-1.5 rounded-lg bg-[#181614] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  Review &amp; send
                </button>
                <button
                  type="button"
                  onClick={() => setSnoozedIds((prev) => [...prev, topApprovalProduct.id])}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#E2DDD0] text-xs font-medium text-[#5C564E] hover:text-[#181614]"
                >
                  Later
                </button>
              </div>
            </div>
          ) : null}

          {/* 2. Stock Alerts Card */}
          <div className="rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#181614]">Stock alerts</span>
              <Link
                href="/inventory"
                className="text-[11px] font-medium text-[#C84723] hover:underline"
              >
                All stock →
              </Link>
            </div>
            {sortedLowStock.length === 0 ? (
              <p className="text-xs text-[#7D766D] py-1">All inventory levels are healthy.</p>
            ) : (
              <div className="space-y-2.5">
                {sortedLowStock.slice(0, 3).map((item) => {
                  const isOut = item.stock <= 0;
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#181614] truncate">
                          {item.name}
                          {item.sizeLabel ? ` · ${item.sizeLabel}` : ""}
                        </p>
                        {isOut ? (
                          <p className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[#C8372D] mt-0.5">
                            OUT OF STOCK
                          </p>
                        ) : (
                          <StockMiniBars stock={item.stock} threshold={item.lowStockThreshold} />
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-base font-bold tabular-nums ${
                            isOut ? "text-[#C8372D]" : "text-[#181614]"
                          }`}
                        >
                          {item.stock}
                        </span>
                        <button
                          type="button"
                          onClick={() => openReorderDraft(item)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                            isOut
                              ? "bg-[#181614] text-white hover:opacity-90"
                              : "bg-white border border-[#E2DDD0] text-[#181614] hover:border-[#181614]"
                          }`}
                        >
                          Order
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Chat History Card */}
          <div className="rounded-2xl bg-[#FCFAF6] border border-[#E6E1D6] p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#181614]">Chat history</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                className="text-[11px] font-medium text-[#C84723] hover:underline"
              >
                View all →
              </button>
            </div>
            {recentCommands.length === 0 ? (
              <p className="text-xs text-[#7D766D] py-1">No commands recorded today yet.</p>
            ) : (
              <div className="space-y-2.5">
                {recentCommands.map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                    className="w-full flex items-center gap-2.5 text-left group"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#FDF1EC] text-[#C84723] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Mic className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#181614] truncate">{cmd.query}</p>
                      <p className="text-[10px] text-[#7D766D] truncate">{cmd.meta}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. Bottom Credit Status Card */}
          <div
            className={`rounded-2xl border p-3.5 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(24,22,20,0.03)] ${
              todayStats.outstandingTotal > 0
                ? "bg-[#FEFBF2] border-[#F0DCA2]"
                : "bg-[#EEF7F2] border-[#CFE5D8]"
            }`}
          >
            <Link href="/customers" className="flex items-center gap-2.5 min-w-0 flex-1">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  todayStats.outstandingTotal > 0
                    ? "bg-[#EAB308]/20 text-[#9A6B16]"
                    : "bg-[#1F8248] text-white"
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#181614] truncate">
                  {todayStats.outstandingTotal > 0
                    ? `Credit due: ${formatINR(todayStats.outstandingTotal)}`
                    : "Credit: All settled"}
                </p>
                <p className="text-[11px] text-[#5C564E] truncate">
                  {todayStats.outstandingTotal > 0
                    ? `${pendingCustomers.length} customer balance${pendingCustomers.length === 1 ? "" : "s"} pending`
                    : "All balances are settled."}
                </p>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setExternalTypePrompt("Credit sale for ")}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2DDD0] text-[11px] font-medium text-[#181614] hover:border-[#181614] transition-colors shrink-0"
            >
              + Credit
            </button>
          </div>
        </aside>
      </div>

      {/* Supplier Reorder Review & WhatsApp Modal */}
      {reorderTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Supplier Reorder Draft"
          onClick={() => setReorderTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#FCFAF6] border border-[#D6D0C3] shadow-2xl p-5 space-y-4 animate-panel-expand"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#C84723]">
                  Supplier Reorder Draft
                </p>
                <h3 className="text-sm font-semibold text-[#181614] mt-0.5">
                  {reorderTarget.product.name}
                  {reorderTarget.product.sizeLabel ? ` (${reorderTarget.product.sizeLabel})` : ""}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReorderTarget(null)}
                className="p-1.5 rounded-lg text-[#7D766D] hover:text-[#181614]"
                aria-label="Close reorder modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-[#7D766D] mb-1">
                  Order Qty ({reorderTarget.product.baseUnit})
                </label>
                <input
                  type="number"
                  min={1}
                  value={reorderTarget.qty}
                  onChange={(e) =>
                    setReorderTarget((prev) => (prev ? { ...prev, qty: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-[#E2DDD0]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-[#7D766D] mb-1">
                  Supplier
                </label>
                <select
                  value={reorderTarget.supplierId}
                  onChange={(e) =>
                    setReorderTarget((prev) =>
                      prev ? { ...prev, supplierId: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-[#E2DDD0]"
                >
                  <option value="">Share manually (no phone)</option>
                  {suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white border border-[#E6E1D6] text-xs text-[#5C564E] whitespace-pre-line font-mono">
              {reorderMsg}
            </div>

            <div className="flex items-center gap-2">
              <a
                href={buildWhatsAppUrl(selectedSupplier?.phone, reorderMsg)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setReorderTarget(null)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1F8248] text-white text-xs font-medium hover:opacity-90 transition-opacity"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Send via WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  setReorderTarget(null);
                  setScannerOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#181614] text-white text-xs font-medium hover:opacity-90 transition-opacity"
                title="Scan barcode or supplier bill to receive stock"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                Receive Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
