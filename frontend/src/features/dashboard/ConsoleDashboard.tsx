"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Volume2,
  ArrowRight,
  Mic,
  Check,
  X,
  Minus,
  Plus,
} from "lucide-react";
import { LivingAcousticOrb } from "@/features/voice/LivingAcousticOrb";
import { ReceiptSlipCard } from "@/features/voice/ReceiptSlipCard";
import { CueMascot } from "@/features/voice/CueMascot";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, getTodayIST } from "@/lib/format";
import { speakReply } from "@/lib/tts";
import { buildSupplierReorderWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import { triggerHaptic } from "@/lib/applePhysics";
import {
  AppleButton,
  AppleSegmentedControl,
  AppleSheetModal,
} from "@/components/ui/LedgerPrimitives";
import type { LanguageMode, Product } from "@/types/cue";

function StockMiniBars({ stock, threshold }: { stock: number; threshold: number }) {
  const maxRef = Math.max(10, threshold * 2);
  const filled = stock <= 0 ? 0 : Math.max(1, Math.min(5, Math.round((stock / maxRef) * 5)));
  return (
    <div className="flex items-center gap-[3px] mt-1" aria-hidden="true">
      {Array.from({ length: 5 }).map((_, idx) => (
        <span
          key={idx}
          className={`w-1.5 h-2.5 rounded-[1.5px] ${
            idx < filled ? "bg-[#EA580C]" : "bg-[#E5E5EA]"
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
  } = useCueWorkspace();

  const [snoozedIds, setSnoozedIds] = useState<string[]>([]);
  const [reorderTarget, setReorderTarget] = useState<{
    product: Product;
    qty: number;
    supplierId: string;
    message: string;
    messageEdited: boolean;
  } | null>(null);
  const [reorderAnchor, setReorderAnchor] = useState<HTMLElement | null>(null);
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

  const recentCommands = useMemo(() => {
    const items: { id: string; query: string; meta: string }[] = [];
    for (let i = entries.length - 1; i >= 0 && items.length < 3; i -= 1) {
      const e = entries[i];
      if (e.role !== "user") continue;
      const nextAst = entries[i + 1]?.role === "assistant" ? entries[i + 1] : null;
      const metaLabel = nextAst?.receipt
        ? `${nextAst.receipt.kind === "query" ? "Summary" : "Saved"} · ${
            nextAst.receipt.status === "saved" ? "Verified" : nextAst.receipt.status
          }`
        : "Heard";
      items.push({ id: e.id, query: e.content, meta: `${metaLabel} · ${e.timestamp}` });
    }
    return items;
  }, [entries]);

  const buildReorderMessage = useCallback(
    (product: Product, qty: number) =>
      buildSupplierReorderWhatsAppMessage(store.name, [
        {
          name: product.sizeLabel ? `${product.name} (${product.sizeLabel})` : product.name,
          suggested_reorder_qty: Math.max(1, qty),
          unit: product.baseUnit,
        },
      ]),
    [store.name]
  );

  const openReorderDraft = useCallback(
    (product: Product, anchorEl?: HTMLElement | null) => {
      const suggestedQty = Math.max(10, product.lowStockThreshold * 2);
      setReorderAnchor(anchorEl ?? null);
      setReorderTarget({
        product,
        qty: suggestedQty,
        supplierId: suppliers[0]?.id ?? "",
        message: buildReorderMessage(product, suggestedQty),
        messageEdited: false,
      });
    },
    [buildReorderMessage, suppliers]
  );

  useEffect(() => {
    const onOpenReorder = (ev: Event) => {
      const detail = (ev as CustomEvent<{ productId?: string; product?: Product } | undefined>).detail;
      const targetProduct =
        detail?.product ??
        (detail?.productId ? products.find((p) => p.id === detail.productId) : undefined) ??
        topApprovalProduct ??
        sortedLowStock[0];
      if (targetProduct) {
        openReorderDraft(targetProduct, null);
      }
    };
    window.addEventListener("cue:open-reorder", onOpenReorder);
    return () => window.removeEventListener("cue:open-reorder", onOpenReorder);
  }, [openReorderDraft, products, sortedLowStock, topApprovalProduct]);

  const selectedSupplier = suppliers.find((s) => s.id === reorderTarget?.supplierId);
  const reorderQueue = useMemo(() => {
    if (!reorderTarget) return approvalCandidates;
    const inApproval = approvalCandidates.some((p) => p.id === reorderTarget.product.id);
    if (inApproval) return approvalCandidates;
    const inLow = sortedLowStock.some((p) => p.id === reorderTarget.product.id);
    return inLow ? sortedLowStock : [reorderTarget.product, ...approvalCandidates];
  }, [approvalCandidates, reorderTarget, sortedLowStock]);

  const reorderIndex = reorderTarget
    ? Math.max(0, reorderQueue.findIndex((p) => p.id === reorderTarget.product.id))
    : 0;
  const reorderTotal = Math.max(1, reorderQueue.length);
  const nextReorderProduct =
    reorderQueue.length > 1 ? reorderQueue[(reorderIndex + 1) % reorderQueue.length] : null;

  const updateReorderQty = (nextQty: number) => {
    const clamped = Math.max(1, Math.round(nextQty));
    setReorderTarget((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        qty: clamped,
        message: prev.messageEdited ? prev.message : buildReorderMessage(prev.product, clamped),
      };
    });
  };

  const dateChipLabel = activeDate === todayDate ? "Today" : activeConversation.label;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3.5 px-3 sm:px-6 py-3.5 max-w-[1440px] w-full mx-auto overflow-y-auto lg:overflow-hidden bg-[#F5F5F7]">
      {/* Top 4-Card KPI Hero Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {/* Card 1: Sales */}
        <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
          <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">
            Sales · {dateChipLabel}
          </p>
          <div className="mt-1 flex items-baseline">
            <span className="text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight text-[#1D1D1F] type-metric">
              {salesWhole}
            </span>
            {salesDec && (
              <span className="text-sm font-semibold text-[#86868B] tabular-nums ml-0.5">
                .{salesDec}
              </span>
            )}
          </div>
          <p className="type-footnote text-[#6E6E73] mt-2 truncate">
            {activeDaySales.length} {activeDaySales.length === 1 ? "bill" : "bills"}
            {lastSale
              ? ` · last ${lastSaleItemName} ${formatINR(lastSale.totalAmount)}`
              : " · ready to record"}
          </p>
        </div>

        {/* Card 2: Collected */}
        <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
          <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">
            Collected
          </p>
          <p className="text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight text-[#1C8742] type-metric mt-1">
            {formatINR(activeCollectedTotal)}
          </p>
          <div className="mt-2 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-[#E5E5EA] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1C8742] transition-all duration-500"
                style={{ width: `${collectedPct}%` }}
              />
            </div>
            <p className="type-footnote text-[#6E6E73] truncate">
              {collectedPct}% collected · cash + online
            </p>
          </div>
        </div>

        {/* Card 3: Credit */}
        <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
          <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">
            Credit · {dateChipLabel}
          </p>
          <p
            className={`text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric mt-1 ${
              cardCreditAmount > 0 ? "text-[#B25E09]" : "text-[#1D1D1F]"
            }`}
          >
            {formatINR(cardCreditAmount)}
          </p>
          <p className="type-footnote text-[#6E6E73] mt-2 truncate">
            {isViewingToday
              ? `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  pendingCustomers.length === 0 ? "all cash/online" : `${pendingCustomers.length} pending`
                }`
              : `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  activeCreditIssued === 0 ? "all cash/online" : "day credit"
                }`}
          </p>
        </div>

        {/* Card 4: Low stock */}
        <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
          <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">
            Low stock
          </p>
          <p
            className={`text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric mt-1 ${
              sortedLowStock.length > 0 ? "text-[#C2410C]" : "text-[#1C8742]"
            }`}
          >
            {sortedLowStock.length === 0
              ? "All healthy"
              : `${sortedLowStock.length} ${sortedLowStock.length === 1 ? "item" : "items"}`}
          </p>
          <p className="type-footnote text-[#6E6E73] mt-2 truncate">
            {sortedLowStock.length === 0
              ? "No stock alerts right now"
              : `${outOfStockCount} out of stock · ${runningLowCount} running low`}
          </p>
        </div>
      </section>

      {/* Main Split Workspace: Center Cue Console + Right Operational Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_344px] gap-4 lg:flex-1 lg:min-h-0">
        {/* Left/Center Main Card: Cue Console */}
        <div className="relative rounded-[1.25rem] bg-white border border-black/[0.06] shadow-[0_1px_3px_rgba(29,29,31,0.04),0_8px_24px_rgba(29,29,31,0.04)] min-h-[420px] sm:min-h-[460px] lg:min-h-0 flex-1 flex flex-col overflow-hidden">
          {/* Translucent Blurred Top Bar fading softly into the scrolling chat thread underneath */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-white/82"
              style={{
                backdropFilter: "blur(20px) saturate(180%)",
                WebkitBackdropFilter: "blur(20px) saturate(180%)",
                maskImage: "linear-gradient(to bottom, black 0%, black 66%, transparent 100%)",
                WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 66%, transparent 100%)",
              }}
            />
            <div className="pointer-events-auto relative px-4 sm:px-5 pt-3 pb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-[0.55rem] bg-gradient-to-br from-[#FFF3E6] to-[#FFE2C6] border border-[#F97316]/25 overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="idle" />
                </div>
                <h1 className="type-headline font-semibold text-[#1D1D1F] truncate">Cue Console</h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline text-[11px] font-medium text-[#86868B]">
                  Voice language
                </span>
                <AppleSegmentedControl<LanguageMode>
                  size="sm"
                  ariaLabel="AI voice recognition and reply language"
                  value={language}
                  onChange={setLanguage}
                  options={[
                    { value: "hinglish", label: "Hinglish" },
                    { value: "hi", label: "हिंदी" },
                    { value: "en", label: "EN" },
                  ]}
                />
              </div>
            </div>
          </div>

          {/* Scrollable Console Thread (scrolls underneath both top header and bottom frosted orb dock) */}
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <div
              ref={scrollContainerRef}
              className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 pt-20 pb-56 sm:pb-48 space-y-4"
            >
              {activeDate !== todayDate && todayDate && (
                <div className="px-4 py-2.5 rounded-[0.875rem] bg-[#F5F5F7] border border-black/[0.06] flex items-center justify-between gap-2">
                  <p className="type-footnote text-[#6E6E73]">
                    Viewing archive:{" "}
                    <span className="font-semibold text-[#1D1D1F]">{activeConversation.label}</span>{" "}
                    <span className="font-mono text-[#86868B]">({activeConversation.date})</span>
                  </p>
                  <AppleButton
                    variant="tinted"
                    size="sm"
                    onClick={() => {
                      triggerHaptic("selection");
                      setActiveDate(todayDate);
                    }}
                  >
                    Return to Today
                  </AppleButton>
                </div>
              )}

              {entries.length <= 2 && activeDate === todayDate && (
                <div className="p-4 rounded-[1rem] bg-[#F9F9FB] border border-black/[0.06] space-y-2.5">
                  <p className="type-footnote font-medium text-[#1D1D1F]">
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
                        onClick={() => {
                          triggerHaptic("light");
                          submitCommand(sample);
                        }}
                        className="apple-pressable apple-focus-ring min-h-[2rem] px-3 py-1.5 rounded-full type-footnote bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/[0.06] text-[#1D1D1F] transition-colors"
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
                      <div className="max-w-[85%] sm:max-w-[78%] rounded-[1.25rem] rounded-br-[0.375rem] bg-[#0071E3] text-white px-4 py-2 shadow-[0_1px_3px_rgba(0,113,227,0.22)]">
                        <p className="type-callout font-medium leading-snug">{entry.content}</p>
                      </div>
                      <span className="type-caption font-mono text-[#86868B] mt-1 pr-1">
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
                      <div className="mt-0.5 w-7 h-7 shrink-0 rounded-[0.55rem] bg-gradient-to-br from-[#FFF3E6] to-[#FFE2C6] border border-[#F97316]/20 overflow-hidden">
                        <CueMascot variant={mascot} mood="idle" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className="type-callout text-[#1D1D1F] leading-relaxed">{entry.content}</p>
                          <button
                            type="button"
                            onClick={() => speakReply(entry.content, language, true || ttsEnabled)}
                            className="apple-pressable apple-hit-target apple-focus-ring p-1.5 rounded-[0.5rem] text-[#86868B] hover:text-[#0071E3] hover:bg-[#F2F2F7] shrink-0"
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
                                onClick={() => {
                                  triggerHaptic("selection");
                                  selectClarificationCandidate(cand);
                                }}
                                className="apple-pressable apple-focus-ring inline-flex items-center gap-2 min-h-[2.25rem] px-3.5 py-1.5 rounded-full type-footnote font-medium bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/[0.06] text-[#1D1D1F]"
                              >
                                <span>{cand.label}</span>
                                {cand.meta && (
                                  <span className="type-caption font-mono text-[#6E6E73]">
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
                              className="apple-pressable apple-focus-ring inline-flex items-center gap-1.5 min-h-[2.25rem] px-3.5 py-1.5 rounded-full type-footnote font-medium bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/[0.06] text-[#1D1D1F]"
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
        </div>

        {/* Right Sidebar Operational Rail (1-col mobile, 2-col tablet, 1-col rail on desktop) */}
        <aside className="grid grid-cols-1 md:grid-cols-2 lg:flex lg:flex-col gap-3 lg:min-h-0 lg:overflow-y-auto no-scrollbar pb-2">
          {/* 1. Needs you Card (with stacked card edges peeking underneath) */}
          {pendingConfirmation ? (
            <div className="rounded-[1rem] border border-[#F59E0B]/30 bg-[#FFF6EB] shadow-[0_1px_2px_rgba(29,29,31,0.04)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="type-footnote font-semibold text-[#1D1D1F]">Needs you</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FFE8D1] text-[#C2410C]">
                  1 of 1
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-[0.55rem] bg-gradient-to-br from-[#FFF3E6] to-[#FFE2C6] border border-[#F97316]/25 overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="thinking" />
                </div>
                <div className="min-w-0">
                  <p className="type-footnote font-semibold text-[#1D1D1F]">{pendingConfirmation.title}</p>
                  <p className="type-caption text-[#6E6E73] mt-0.5 leading-relaxed">
                    {pendingConfirmation.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("success");
                    confirmPendingHighValue();
                  }}
                  className="apple-pressable apple-focus-ring px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white text-[12px] font-medium"
                >
                  Approve &amp; save
                </button>
                <button
                  type="button"
                  onClick={cancelPendingHighValue}
                  className="apple-pressable apple-focus-ring px-3.5 py-1.5 rounded-full bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] text-[12px] font-medium"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : topApprovalProduct ? (
            <div className={`relative ${approvalCandidates.length > 1 ? "mb-2" : ""}`}>
              {approvalCandidates.length > 2 && (
                <div
                  aria-hidden="true"
                  className="absolute -bottom-2.5 inset-x-4 h-3 rounded-b-[1rem] bg-[#FFE7CC] border border-t-0 border-[#F59E0B]/20"
                />
              )}
              {approvalCandidates.length > 1 && (
                <div
                  aria-hidden="true"
                  className="absolute -bottom-1.5 inset-x-2 h-3 rounded-b-[1rem] bg-[#FFF0DD] border border-t-0 border-[#F59E0B]/25"
                />
              )}
              <div className="relative rounded-[1rem] border border-[#F59E0B]/30 bg-[#FFF6EB] shadow-[0_1px_2px_rgba(29,29,31,0.04)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="type-footnote font-semibold text-[#1D1D1F]">Needs you</span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFE8D1] text-[#C2410C] tabular-nums">
                    1 of {approvalCandidates.length}
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-[0.55rem] bg-gradient-to-br from-[#FFF3E6] to-[#FFE2C6] border border-[#F97316]/25 overflow-hidden shrink-0">
                    <CueMascot variant={mascot} mood="idle" />
                  </div>
                  <div className="min-w-0">
                    <p className="type-footnote font-semibold text-[#1D1D1F]">
                      {topApprovalProduct.name}{" "}
                      {topApprovalProduct.stock <= 0 ? "is out of stock" : "is running low"}
                    </p>
                    <p className="type-caption text-[#6E6E73] mt-0.5 leading-relaxed">
                      Cue prepared a reorder message for your supplier.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => openReorderDraft(topApprovalProduct, e.currentTarget)}
                    className="apple-pressable apple-focus-ring px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white text-[12px] font-medium shadow-sm"
                  >
                    Review &amp; send
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setSnoozedIds((prev) => [...prev, topApprovalProduct.id]);
                    }}
                    className="apple-pressable apple-focus-ring px-3.5 py-1.5 rounded-full bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] text-[12px] font-medium"
                  >
                    Later
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* 2. Stock alerts Card */}
          <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-footnote font-semibold text-[#1D1D1F]">Stock alerts</span>
              <Link
                href="/inventory"
                className="type-caption font-medium text-[#0071E3] hover:underline apple-hit-target"
              >
                All stock
              </Link>
            </div>
            {sortedLowStock.length === 0 ? (
              <p className="type-footnote text-[#86868B] py-1">All inventory levels are healthy.</p>
            ) : (
              <div className="space-y-3">
                {sortedLowStock.slice(0, 3).map((item) => {
                  const isOut = item.stock <= 0;
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="type-footnote font-medium text-[#1D1D1F] truncate">
                          {item.name}
                          {item.sizeLabel ? ` · ${item.sizeLabel}` : ""}
                        </p>
                        <p
                          className={`text-[10px] font-mono font-semibold uppercase tracking-[0.05em] mt-0.5 ${
                            isOut ? "text-[#C2410C]" : "text-[#86868B]"
                          }`}
                        >
                          {isOut ? "OUT OF STOCK" : `Low · min ${item.lowStockThreshold}`}
                        </p>
                        <StockMiniBars stock={item.stock} threshold={item.lowStockThreshold} />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-base font-bold type-metric tabular-nums ${
                            isOut ? "text-[#C2410C]" : "text-[#1D1D1F]"
                          }`}
                        >
                          {item.stock}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => openReorderDraft(item, e.currentTarget)}
                          className={`apple-pressable apple-focus-ring px-3 py-1 rounded-full text-[12px] font-medium transition-colors ${
                            isOut
                              ? "bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90"
                              : "bg-[#F2F2F7] text-[#1D1D1F] hover:bg-[#E5E5EA]"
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

          {/* 3. Chat history Card */}
          <div className="rounded-[1rem] bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(29,29,31,0.04),0_6px_18px_rgba(29,29,31,0.04)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-footnote font-semibold text-[#1D1D1F]">Chat history</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                className="type-caption font-medium text-[#0071E3] hover:underline apple-pressable apple-hit-target"
              >
                View all
              </button>
            </div>
            {recentCommands.length === 0 ? (
              <p className="type-footnote text-[#86868B] py-1">No commands recorded today yet.</p>
            ) : (
              <div className="space-y-2">
                {recentCommands.map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                    className="w-full min-h-[2.5rem] flex items-center gap-2.5 text-left group apple-pressable rounded-[0.625rem] p-1 -mx-1 hover:bg-[#F5F5F7]"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#EBF4FF] text-[#0071E3] flex items-center justify-center shrink-0">
                      <Mic className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="type-footnote font-medium text-[#1D1D1F] truncate">{cmd.query}</p>
                      <p className="type-caption text-[#86868B] truncate">{cmd.meta}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. Bottom Credit Status Card */}
          <div
            className={`rounded-[1rem] border p-3.5 flex items-center justify-between gap-2.5 ${
              todayStats.outstandingTotal > 0
                ? "border-[#F59E0B]/30 bg-[#FFF6EB]"
                : "border-[#1C8742]/20 bg-[#ECFDF3]"
            }`}
          >
            <Link href="/customers" className="flex items-center gap-2.5 min-w-0 flex-1 apple-pressable">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  todayStats.outstandingTotal > 0
                    ? "bg-[#F59E0B]/20 text-[#B25E09]"
                    : "bg-[#1C8742] text-white"
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              </span>
              <div className="min-w-0">
                <p className="type-footnote font-semibold text-[#1D1D1F] truncate">
                  {todayStats.outstandingTotal > 0
                    ? `Credit due: ${formatINR(todayStats.outstandingTotal)}`
                    : "Credit: all settled"}
                </p>
                <p className="type-caption text-[#6E6E73] truncate">
                  {todayStats.outstandingTotal > 0
                    ? `${pendingCustomers.length} customer balance${
                        pendingCustomers.length === 1 ? "" : "s"
                      } pending`
                    : "All balances are settled"}
                </p>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setExternalTypePrompt("Credit sale for ");
              }}
              className="apple-pressable apple-focus-ring px-3 py-1 rounded-full bg-white border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] text-[12px] font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] shrink-0"
            >
              + Credit
            </button>
          </div>
        </aside>
      </div>

      {/* Unified Reorder Sheet (Page 2) */}
      <AppleSheetModal
        open={Boolean(reorderTarget)}
        onClose={() => setReorderTarget(null)}
        anchorEl={reorderAnchor}
        variant="adaptive"
        maxWidthClass="max-w-md"
        ariaLabel="Reorder"
      >
        {reorderTarget && (
          <div className="p-5 sm:p-6 space-y-4 bg-white">
            {/* Sheet Header: Reorder + 1 of N badge + Close */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="type-title-3 font-semibold text-[#1D1D1F]">Reorder</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFE8D1] text-[#C2410C] tabular-nums">
                    {reorderIndex + 1} of {reorderTotal}
                  </span>
                </div>
                <p className="type-subheadline font-medium text-[#1D1D1F] mt-1 truncate">
                  {reorderTarget.product.name}
                  {reorderTarget.product.sizeLabel ? ` (${reorderTarget.product.sizeLabel})` : ""}
                </p>
                <p className="type-caption text-[#6E6E73] mt-0.5">
                  {reorderTarget.product.stock <= 0
                    ? "Out of stock"
                    : `${reorderTarget.product.stock} ${reorderTarget.product.baseUnit} left`}{" "}
                  · min {reorderTarget.product.lowStockThreshold} {reorderTarget.product.baseUnit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReorderTarget(null)}
                aria-label="Close reorder modal"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] flex items-center justify-center apple-pressable apple-focus-ring shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quantity - N + Stepper & Supplier */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#6E6E73] mb-1.5">
                  Quantity ({reorderTarget.product.baseUnit})
                </label>
                <div className="inline-flex items-center rounded-full bg-[#F5F5F7] border border-black/[0.06] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      updateReorderQty(reorderTarget.qty - 1);
                    }}
                    aria-label="Decrease quantity"
                    className="w-8 h-8 rounded-full bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex items-center justify-center text-[#1D1D1F] hover:bg-[#EFEFF4] apple-pressable"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    value={reorderTarget.qty}
                    onChange={(e) => updateReorderQty(Number(e.target.value) || 1)}
                    aria-label="Reorder quantity"
                    className="w-14 text-center bg-transparent type-subheadline font-mono font-semibold text-[#1D1D1F] tabular-nums focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      updateReorderQty(reorderTarget.qty + 1);
                    }}
                    aria-label="Increase quantity"
                    className="w-8 h-8 rounded-full bg-white border border-black/[0.06] shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex items-center justify-center text-[#1D1D1F] hover:bg-[#EFEFF4] apple-pressable"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-w-[150px]">
                <label className="block text-[11px] font-medium text-[#6E6E73] mb-1.5">
                  Supplier
                </label>
                <select
                  value={reorderTarget.supplierId}
                  onChange={(e) =>
                    setReorderTarget((prev) =>
                      prev ? { ...prev, supplierId: e.target.value } : null
                    )
                  }
                  className="w-full h-10 px-3 type-footnote rounded-[0.75rem] bg-[#F5F5F7] border border-black/[0.06] text-[#1D1D1F] focus:outline-none focus:border-[#0071E3]"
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

            {/* Editable Message for your supplier */}
            <div>
              <label
                htmlFor="reorder-supplier-message"
                className="block text-[11px] font-medium text-[#6E6E73] mb-1.5"
              >
                Message for your supplier
              </label>
              <textarea
                id="reorder-supplier-message"
                rows={4}
                value={reorderTarget.message}
                onChange={(e) =>
                  setReorderTarget((prev) =>
                    prev ? { ...prev, message: e.target.value, messageEdited: true } : null
                  )
                }
                className="w-full p-3.5 rounded-[0.875rem] bg-[#F5F5F7] border border-black/[0.06] type-footnote text-[#1D1D1F] leading-relaxed focus:outline-none focus:bg-white focus:border-[#0071E3] resize-none"
              />
            </div>

            {/* Primary Actions: Dark Send pill + Not now */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("success");
                  const url = buildWhatsAppUrl(selectedSupplier?.phone, reorderTarget.message);
                  window.open(url, "_blank", "noopener,noreferrer");
                  const sentId = reorderTarget.product.id;
                  setSnoozedIds((prev) => (prev.includes(sentId) ? prev : [...prev, sentId]));
                  const remaining = reorderQueue.filter((p) => p.id !== sentId);
                  if (remaining.length > 0) {
                    openReorderDraft(remaining[0], reorderAnchor);
                  } else {
                    setReorderTarget(null);
                  }
                }}
                className="flex-1 min-h-[2.75rem] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white type-subheadline font-medium apple-pressable apple-focus-ring shadow-sm"
              >
                Send
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setReorderTarget(null);
                }}
                className="min-h-[2.75rem] px-5 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#1D1D1F] type-subheadline font-medium apple-pressable apple-focus-ring"
              >
                Not now
              </button>
            </div>

            {/* Next in queue ... Review next */}
            {nextReorderProduct && (
              <div className="pt-3 border-t border-black/[0.06] flex items-center justify-between gap-2">
                <p className="type-caption text-[#6E6E73] truncate">
                  Next in queue ·{" "}
                  <span className="font-medium text-[#1D1D1F]">{nextReorderProduct.name}</span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("selection");
                    openReorderDraft(nextReorderProduct, reorderAnchor);
                  }}
                  className="type-caption font-medium text-[#0071E3] hover:underline shrink-0 apple-pressable"
                >
                  Review next →
                </button>
              </div>
            )}
          </div>
        )}
      </AppleSheetModal>
    </div>
  );
}
