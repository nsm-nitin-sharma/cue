"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { triggerHaptic } from "@/lib/applePhysics";
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleSegmentedControl,
  AppleSheetModal,
} from "@/components/ui/LedgerPrimitives";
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
            idx < filled ? "bg-ink" : "bg-paper-wash"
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
        : e.timestamp;
      items.push({ id: e.id, query: e.content, meta: `${metaLabel} · ${e.timestamp}` });
    }
    return items;
  }, [entries]);

  const openReorderDraft = (product: Product, anchorEl?: HTMLElement | null) => {
    const suggestedQty = Math.max(10, product.lowStockThreshold * 2);
    setReorderAnchor(anchorEl ?? null);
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
    <div className="flex-1 min-h-0 flex flex-col gap-3.5 px-3 sm:px-6 py-3.5 max-w-[1440px] w-full mx-auto overflow-y-auto lg:overflow-hidden">
      {/* Top 4-Card KPI Hero Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {/* Card 1: High-Contrast Sales Hero Card */}
        <div className="rounded-[1rem] bg-ink text-paper-elevated p-4 shadow-[var(--apple-shadow-card)] border border-ink/10 flex flex-col justify-between min-h-[104px]">
          <p className="type-caption font-mono uppercase tracking-[0.08em] text-paper-elevated/70">
            SALES · {activeDate === todayDate ? "TODAY" : activeConversation.label.toUpperCase()}
          </p>
          <div className="mt-1 flex items-baseline">
            <span className="text-[1.625rem] sm:text-[1.75rem] font-bold type-metric">
              {salesWhole}
            </span>
            {salesDec && (
              <span className="text-sm font-semibold text-paper-elevated/70 tabular-nums ml-0.5">
                .{salesDec}
              </span>
            )}
          </div>
          <p className="type-footnote text-paper-elevated/75 mt-2 truncate">
            {activeDaySales.length} {activeDaySales.length === 1 ? "bill" : "bills"}
            {lastSale
              ? ` · last ${lastSaleItemName} ${formatINR(lastSale.totalAmount)}`
              : " · ready to record"}
          </p>
        </div>

        {/* Card 2: Collected */}
        <AppleCard variant="elevated" padding="none" className="p-4 flex flex-col justify-between min-h-[104px]">
          <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
            COLLECTED
          </p>
          <p className="text-[1.625rem] sm:text-[1.75rem] font-bold text-sage type-metric mt-1">
            {formatINR(activeCollectedTotal)}
          </p>
          <div className="mt-2 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-paper-wash overflow-hidden">
              <div
                className="h-full rounded-full bg-sage transition-all duration-500"
                style={{ width: `${collectedPct}%` }}
              />
            </div>
            <p className="type-footnote text-ink-secondary truncate">
              {collectedPct}% collected · cash + online
            </p>
          </div>
        </AppleCard>

        {/* Card 3: Credit Due */}
        <AppleCard variant="elevated" padding="none" className="p-4 flex flex-col justify-between min-h-[104px]">
          <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
            {isViewingToday ? "CREDIT DUE" : `CREDIT · ${activeConversation.label.toUpperCase()}`}
          </p>
          <p
            className={`text-[1.625rem] sm:text-[1.75rem] font-bold type-metric mt-1 ${
              cardCreditAmount > 0 ? "text-ochre" : "text-ink"
            }`}
          >
            {formatINR(cardCreditAmount)}
          </p>
          <p className="type-footnote text-ink-secondary mt-2 truncate">
            {isViewingToday
              ? `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  pendingCustomers.length === 0 ? "all settled" : `${pendingCustomers.length} pending`
                }`
              : `Total due ${formatINR(todayStats.outstandingTotal)} · ${
                  activeCreditIssued === 0 ? "all cash/online" : "day credit"
                }`}
          </p>
        </AppleCard>

        {/* Card 4: Low Stock */}
        <AppleCard variant="elevated" padding="none" className="p-4 flex flex-col justify-between min-h-[104px]">
          <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
            LOW STOCK
          </p>
          <p
            className={`text-[1.625rem] sm:text-[1.75rem] font-bold type-metric mt-1 ${
              sortedLowStock.length > 0 ? "text-crimson" : "text-sage"
            }`}
          >
            {sortedLowStock.length === 0
              ? "All healthy"
              : `${sortedLowStock.length} ${sortedLowStock.length === 1 ? "item" : "items"}`}
          </p>
          <p className="type-footnote text-ink-secondary mt-2 truncate">
            {sortedLowStock.length === 0
              ? "No stock alerts right now"
              : `${outOfStockCount} out of stock · ${runningLowCount} running low`}
          </p>
        </AppleCard>
      </section>

      {/* Main Split Workspace: Center Cue Console + Right Operational Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_344px] gap-4 lg:flex-1 lg:min-h-0">
        {/* Left/Center Main Card: Cue Console */}
        <AppleCard
          variant="elevated"
          padding="none"
          className="min-h-[420px] sm:min-h-[460px] lg:min-h-0 flex-1 flex flex-col overflow-hidden"
        >
          {/* Translucent Console Header with AI Input/Output Language Toggle */}
          <div className="px-4 sm:px-5 py-2.5 apple-material-chrome border-b flex items-center justify-between gap-3 shrink-0 z-10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-[0.5rem] bg-vermilion-soft border border-vermilion/20 overflow-hidden shrink-0">
                <CueMascot variant={mascot} mood="idle" />
              </div>
              <h1 className="type-headline text-ink truncate">Cue Console</h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                VOICE LANG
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

          {/* Scrollable Console Thread + Floating Translucent Orb Dock */}
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <div
              ref={scrollContainerRef}
              className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 pt-4 pb-44 space-y-4 apple-scroll-fade-y"
            >
              {activeDate !== todayDate && todayDate && (
                <div className="px-4 py-2.5 rounded-[0.875rem] bg-paper-subtle/80 border border-rule flex items-center justify-between gap-2">
                  <p className="type-footnote text-ink-secondary">
                    Viewing archive:{" "}
                    <span className="font-semibold text-ink">{activeConversation.label}</span>{" "}
                    <span className="font-mono text-ink-muted">({activeConversation.date})</span>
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
                <div className="p-4 rounded-[0.875rem] bg-paper/80 border border-rule space-y-2.5">
                  <p className="type-footnote font-medium text-ink">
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
                        className="apple-pressable apple-focus-ring min-h-[2rem] px-3 py-1.5 rounded-full type-footnote bg-paper-elevated border border-rule hover:border-vermilion/50 hover:bg-vermilion-soft/60 text-ink transition-colors"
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
                      <div className="max-w-[85%] sm:max-w-[80%] rounded-[1.125rem] rounded-tr-sm bg-vermilion text-white px-4 py-2 shadow-sm">
                        <p className="type-callout font-medium leading-snug">{entry.content}</p>
                      </div>
                      <span className="type-caption font-mono text-ink-muted mt-1 pr-1">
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
                      <div className="mt-0.5 w-7 h-7 shrink-0 rounded-[0.5rem] bg-vermilion-soft border border-vermilion/20 overflow-hidden">
                        <CueMascot variant={mascot} mood="idle" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className="type-callout text-ink leading-relaxed">{entry.content}</p>
                          <button
                            type="button"
                            onClick={() => speakReply(entry.content, language, true || ttsEnabled)}
                            className="apple-pressable apple-hit-target apple-focus-ring p-1.5 rounded-[0.5rem] text-ink-muted hover:text-vermilion hover:bg-paper-subtle shrink-0"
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
                                className="apple-pressable apple-focus-ring inline-flex items-center gap-2 min-h-[2.25rem] px-3 py-1.5 rounded-full type-footnote font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-vermilion hover:bg-vermilion-soft/50"
                              >
                                <span>{cand.label}</span>
                                {cand.meta && (
                                  <span className="type-caption font-mono text-ink-muted">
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
                              className="apple-pressable apple-focus-ring inline-flex items-center gap-1.5 min-h-[2.25rem] px-3 py-1.5 rounded-full type-footnote font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-ink"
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
        </AppleCard>

        {/* Right Sidebar Operational Rail (1-col mobile, 2-col tablet, 1-col rail on desktop) */}
        <aside className="grid grid-cols-1 md:grid-cols-2 lg:flex lg:flex-col gap-3 lg:min-h-0 lg:overflow-y-auto no-scrollbar pb-2">
          {/* 1. Needs Your Approval Card */}
          {pendingConfirmation ? (
            <AppleCard
              variant="elevated"
              padding="none"
              className="p-4 space-y-3 border-ochre/35 bg-ochre-soft/45"
            >
              <div className="flex items-center justify-between">
                <span className="type-footnote font-semibold text-ink">Needs your approval</span>
                <AppleBadge tone="ochre" size="sm">
                  1
                </AppleBadge>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-[0.5rem] bg-vermilion-soft border border-vermilion/20 overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="thinking" />
                </div>
                <div className="min-w-0">
                  <p className="type-footnote font-semibold text-ink">{pendingConfirmation.title}</p>
                  <p className="type-caption text-ink-secondary mt-0.5 leading-relaxed">
                    {pendingConfirmation.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <AppleButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    triggerHaptic("success");
                    confirmPendingHighValue();
                  }}
                >
                  Approve &amp; save
                </AppleButton>
                <AppleButton variant="secondary" size="sm" onClick={cancelPendingHighValue}>
                  Dismiss
                </AppleButton>
              </div>
            </AppleCard>
          ) : topApprovalProduct ? (
            <AppleCard
              variant="elevated"
              padding="none"
              className="p-4 space-y-3 border-ochre/35 bg-ochre-soft/45"
            >
              <div className="flex items-center justify-between">
                <span className="type-footnote font-semibold text-ink">Needs your approval</span>
                <AppleBadge tone="ochre" size="sm">
                  {approvalCandidates.length}
                </AppleBadge>
              </div>
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-[0.5rem] bg-vermilion-soft border border-vermilion/20 overflow-hidden shrink-0">
                  <CueMascot variant={mascot} mood="idle" />
                </div>
                <div className="min-w-0">
                  <p className="type-footnote font-semibold text-ink">
                    {topApprovalProduct.name}{" "}
                    {topApprovalProduct.stock <= 0 ? "is out of stock" : "is running low"}
                  </p>
                  <p className="type-caption text-ink-secondary mt-0.5 leading-relaxed">
                    Cue prepared a reorder message for your supplier.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <AppleButton
                  variant="primary"
                  size="sm"
                  onClick={(e) => openReorderDraft(topApprovalProduct, e.currentTarget)}
                >
                  Review &amp; send
                </AppleButton>
                <AppleButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setSnoozedIds((prev) => [...prev, topApprovalProduct.id])}
                >
                  Later
                </AppleButton>
              </div>
            </AppleCard>
          ) : null}

          {/* 2. Stock Alerts Card */}
          <AppleCard variant="elevated" padding="none" className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-footnote font-semibold text-ink">Stock alerts</span>
              <Link
                href="/inventory"
                className="type-caption font-medium text-vermilion hover:underline apple-hit-target"
              >
                All stock →
              </Link>
            </div>
            {sortedLowStock.length === 0 ? (
              <p className="type-footnote text-ink-muted py-1">All inventory levels are healthy.</p>
            ) : (
              <div className="space-y-2.5">
                {sortedLowStock.slice(0, 3).map((item) => {
                  const isOut = item.stock <= 0;
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="type-footnote font-medium text-ink truncate">
                          {item.name}
                          {item.sizeLabel ? ` · ${item.sizeLabel}` : ""}
                        </p>
                        {isOut ? (
                          <p className="type-caption font-mono font-semibold uppercase tracking-[0.06em] text-crimson mt-0.5">
                            OUT OF STOCK
                          </p>
                        ) : (
                          <StockMiniBars stock={item.stock} threshold={item.lowStockThreshold} />
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-base font-bold type-metric ${
                            isOut ? "text-crimson" : "text-ink"
                          }`}
                        >
                          {item.stock}
                        </span>
                        <AppleButton
                          variant={isOut ? "primary" : "secondary"}
                          size="sm"
                          onClick={(e) => openReorderDraft(item, e.currentTarget)}
                        >
                          Order
                        </AppleButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </AppleCard>

          {/* 3. Chat History Card */}
          <AppleCard variant="elevated" padding="none" className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-footnote font-semibold text-ink">Chat history</span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                className="type-caption font-medium text-vermilion hover:underline apple-pressable apple-hit-target"
              >
                View all →
              </button>
            </div>
            {recentCommands.length === 0 ? (
              <p className="type-footnote text-ink-muted py-1">No commands recorded today yet.</p>
            ) : (
              <div className="space-y-2">
                {recentCommands.map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("cue:open-history"))}
                    className="w-full min-h-[2.5rem] flex items-center gap-2.5 text-left group apple-pressable rounded-[0.625rem] p-1 -mx-1 hover:bg-paper-subtle/60"
                  >
                    <span className="w-7 h-7 rounded-full bg-vermilion-soft text-vermilion flex items-center justify-center shrink-0">
                      <Mic className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="type-footnote font-medium text-ink truncate">{cmd.query}</p>
                      <p className="type-caption text-ink-muted truncate">{cmd.meta}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </AppleCard>

          {/* 4. Bottom Credit Status Card */}
          <AppleCard
            variant="elevated"
            padding="none"
            className={`p-3.5 flex items-center justify-between gap-2.5 ${
              todayStats.outstandingTotal > 0
                ? "border-ochre/35 bg-ochre-soft/45"
                : "border-sage/35 bg-sage-soft/55"
            }`}
          >
            <Link href="/customers" className="flex items-center gap-2.5 min-w-0 flex-1 apple-pressable">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  todayStats.outstandingTotal > 0
                    ? "bg-ochre/20 text-ochre"
                    : "bg-sage text-white"
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              </span>
              <div className="min-w-0">
                <p className="type-footnote font-semibold text-ink truncate">
                  {todayStats.outstandingTotal > 0
                    ? `Credit due: ${formatINR(todayStats.outstandingTotal)}`
                    : "Credit: All settled"}
                </p>
                <p className="type-caption text-ink-secondary truncate">
                  {todayStats.outstandingTotal > 0
                    ? `${pendingCustomers.length} customer balance${
                        pendingCustomers.length === 1 ? "" : "s"
                      } pending`
                    : "All balances are settled."}
                </p>
              </div>
            </Link>
            <AppleButton
              variant="secondary"
              size="sm"
              onClick={() => {
                triggerHaptic("light");
                setExternalTypePrompt("Credit sale for ");
              }}
              className="shrink-0"
            >
              + Credit
            </AppleButton>
          </AppleCard>
        </aside>
      </div>

      {/* Supplier Reorder Review & WhatsApp Modal — Upgraded to AppleSheetModal */}
      <AppleSheetModal
        open={Boolean(reorderTarget)}
        onClose={() => setReorderTarget(null)}
        anchorEl={reorderAnchor}
        variant="adaptive"
        maxWidthClass="max-w-md"
        ariaLabel="Supplier Reorder Draft"
      >
        {reorderTarget && (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="type-caption font-mono uppercase tracking-[0.06em] text-vermilion">
                  Supplier Reorder Draft
                </p>
                <h3 className="type-title-3 text-ink mt-0.5">
                  {reorderTarget.product.name}
                  {reorderTarget.product.sizeLabel ? ` (${reorderTarget.product.sizeLabel})` : ""}
                </h3>
              </div>
              <AppleButton
                variant="ghost"
                size="icon"
                hitPadding
                onClick={() => setReorderTarget(null)}
                aria-label="Close reorder modal"
              >
                <X className="w-4 h-4" />
              </AppleButton>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block type-caption font-mono uppercase tracking-[0.06em] text-ink-muted mb-1">
                  Order Qty ({reorderTarget.product.baseUnit})
                </label>
                <input
                  type="number"
                  min={1}
                  value={reorderTarget.qty}
                  onChange={(e) =>
                    setReorderTarget((prev) => (prev ? { ...prev, qty: e.target.value } : null))
                  }
                  className="w-full min-h-[2.5rem] px-3 py-2 type-subheadline font-mono rounded-[0.75rem] bg-paper-elevated border border-rule-strong text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
                />
              </div>
              <div>
                <label className="block type-caption font-mono uppercase tracking-[0.06em] text-ink-muted mb-1">
                  Supplier
                </label>
                <select
                  value={reorderTarget.supplierId}
                  onChange={(e) =>
                    setReorderTarget((prev) =>
                      prev ? { ...prev, supplierId: e.target.value } : null
                    )
                  }
                  className="w-full min-h-[2.5rem] px-3 py-2 type-subheadline rounded-[0.75rem] bg-paper-elevated border border-rule-strong text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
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

            <div className="p-3.5 rounded-[0.875rem] bg-paper/85 border border-rule type-footnote text-ink-secondary whitespace-pre-line font-mono">
              {reorderMsg}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={buildWhatsAppUrl(selectedSupplier?.phone, reorderMsg)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  triggerHaptic("success");
                  setReorderTarget(null);
                }}
                className="flex-1 min-h-[2.75rem] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[0.875rem] bg-sage text-white type-subheadline font-medium apple-pressable apple-focus-ring hover:opacity-95 shadow-sm"
              >
                <MessageCircle className="w-4 h-4" />
                Send via WhatsApp
              </a>
              <AppleButton
                variant="primary"
                size="lg"
                onClick={() => {
                  triggerHaptic("success");
                  setReorderTarget(null);
                  setScannerOpen(true);
                }}
                title="Scan barcode or supplier bill to receive stock"
              >
                <PackagePlus className="w-4 h-4" />
                Receive Stock
              </AppleButton>
            </div>
          </div>
        )}
      </AppleSheetModal>
    </div>
  );
}
