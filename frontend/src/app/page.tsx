"use client";

import React, { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, Volume2, AlertCircle, Users, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ConsoleDashboard } from "@/features/dashboard/ConsoleDashboard";
import { LivingAcousticOrb } from "@/features/voice/LivingAcousticOrb";
import { ReceiptSlipCard } from "@/features/voice/ReceiptSlipCard";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, getTodayIST } from "@/lib/format";
import { speakReply } from "@/lib/tts";

export default function VoiceDeskPage() {
  const {
    store,
    uiTheme,
    todayStats,
    products,
    customers,
    activeConversation,
    activeDate,
    setActiveDate,
    selectClarificationCandidate,
    submitCommand,
    undoReceipt,
    language,
    ttsEnabled,
  } = useCueWorkspace();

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
      if (container) {
        container.scrollTop = container.scrollHeight;
      } else {
        bottomRef.current?.scrollIntoView({ behavior: "auto" });
      }
      hasMountedRef.current = true;
    } else if (count > prevCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }

    prevDateRef.current = activeDate;
    prevCountRef.current = count;
  }, [activeConversation.entries.length, activeDate]);

  const todayDate = getTodayIST();
  const entries = activeConversation.entries;
  const isConsole = uiTheme === "console";
  const isAtelier = uiTheme === "atelier";
  const lowStockItems = products.filter((p) => p.stock <= p.lowStockThreshold).slice(0, 3);
  const pendingCustomers = customers
    .filter((c) => !c.areaNote?.startsWith("[SUPPLIER]") && c.outstandingBalance > 0)
    .sort((a, b) => b.outstandingBalance - a.outstandingBalance)
    .slice(0, 3);
  const totalFlow = Math.max(1, todayStats.cashTotal + todayStats.udhaarTotal);
  const cashPct = Math.round((todayStats.cashTotal / totalFlow) * 100);

  if (isConsole) {
    return (
      <AppShell>
        <ConsoleDashboard />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        {isAtelier ? (
          <div className="flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 sm:px-8 pt-3 flex gap-6">
            {/* Left/Center: Editorial Voice Dialogue Stream */}
            <div ref={scrollContainerRef} className="flex-1 min-w-0 overflow-y-auto pr-1 pb-60">
              {activeDate !== todayDate && todayDate && (
                <div className="mb-5 px-4 py-2.5 rounded-2xl bg-paper-elevated border border-rule flex items-center justify-between shadow-slip">
                  <p className="text-xs text-ink-secondary">
                    Archive: <span className="font-semibold text-ink">{activeConversation.label}</span>{" "}
                    <span className="font-mono text-ink-muted">({activeConversation.date})</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveDate(todayDate)}
                    className="text-xs font-medium text-vermilion hover:underline"
                  >
                    Return to Today
                  </button>
                </div>
              )}

              {entries.length <= 2 && activeDate === todayDate && (
                <div className="mb-7 p-6 rounded-3xl bg-paper-elevated border border-rule shadow-slip">
                  <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.16em] text-vermilion">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{store.name} · Tactile Voice Desk</span>
                  </div>
                  <h1 className="text-2xl font-semibold tracking-tight text-ink mt-2">
                    Speak naturally — watch your register react live.
                  </h1>
                  <p className="text-sm text-ink-secondary mt-1">
                    Record sales, split payments, customer returns, or check balances in Hindi, Hinglish, or English.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {[
                      "Aaj ki sale batao",
                      "Kis-kis ka udhaar pending hai?",
                      "2 Maggi 10 rupaye wali bik gayi",
                    ].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => submitCommand(sample)}
                        className="px-3 py-1.5 rounded-full text-xs font-medium bg-paper-subtle/80 border border-rule hover:border-vermilion/50 hover:bg-vermilion-soft text-ink transition-all"
                      >
                        &ldquo;{sample}&rdquo;
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-5">
                {entries.map((entry, idx) => {
                  const isLatest = idx === entries.length - 1;
                  const isUser = entry.role === "user";

                  if (isUser) {
                    return (
                      <div key={entry.id} className="flex justify-end animate-slip-in">
                        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-paper-subtle border border-rule-strong px-4 py-2.5 shadow-sm">
                          <p className="text-sm font-medium text-ink leading-snug">{entry.content}</p>
                          <p className="text-[10px] font-mono text-ink-muted text-right mt-1">
                            {entry.timestamp}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={entry.id}
                      className={`animate-slip-in ${isLatest ? "opacity-100" : "opacity-90"}`}
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-vermilion-soft border border-vermilion/30 text-vermilion flex items-center justify-center text-[10px] font-mono font-bold">
                          C
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`leading-relaxed ${
                                isLatest ? "text-[15px] text-ink font-normal" : "text-sm text-ink-secondary"
                              }`}
                            >
                              {entry.content}
                            </p>
                            <button
                              type="button"
                              onClick={() => speakReply(entry.content, language, true || ttsEnabled)}
                              className="p-1.5 rounded-full text-ink-muted hover:text-vermilion hover:bg-paper-elevated transition-colors shrink-0"
                              title="Replay voice"
                              aria-label="Replay spoken response"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {entry.clarification?.candidates && entry.clarification.candidates.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {entry.clarification.candidates.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => selectClarificationCandidate(cand)}
                                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-vermilion hover:bg-vermilion-soft transition-all shadow-sm"
                                >
                                  <span>{cand.label}</span>
                                  {cand.meta && (
                                    <span className="text-[11px] font-mono text-ink-muted">{cand.meta}</span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}

                          {entry.clarification?.kind === "memory_boundary" && (
                            <div className="mt-3">
                              <Link
                                href="/reports"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-ink transition-colors"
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
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div ref={bottomRef} />
            </div>

            {/* Right: Live Shop Register Panel (Animates in Real Time) */}
            <aside className="hidden lg:flex w-[320px] shrink-0 flex-col gap-3.5 overflow-y-auto pb-52 no-scrollbar">
              {/* Live Cash / Udhaar Split Card */}
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule shadow-slip space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                    Live Register
                  </span>
                  <Link href="/sales" className="text-[11px] font-medium text-vermilion hover:underline">
                    Sales →
                  </Link>
                </div>
                <p className="text-2xl font-mono font-semibold tabular-nums text-ink">
                  {formatINR(todayStats.salesTotal)}
                </p>
                {/* Animated Cash vs Udhaar Proportion Bar */}
                <div className="h-2 w-full rounded-full bg-paper-subtle overflow-hidden flex">
                  <div
                    className="h-full bg-sage transition-all duration-500"
                    style={{ width: `${todayStats.salesTotal > 0 ? cashPct : 100}%` }}
                  />
                  <div
                    className="h-full bg-ochre transition-all duration-500"
                    style={{ width: `${todayStats.salesTotal > 0 ? 100 - cashPct : 0}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div>
                    <p className="text-[10px] text-ink-muted">Collected</p>
                    <p className="font-mono font-semibold text-sage tabular-nums">{formatINR(todayStats.cashTotal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-muted">Udhaar</p>
                    <p className="font-mono font-semibold text-ochre tabular-nums">{formatINR(todayStats.udhaarTotal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-muted">Total Due</p>
                    <p className="font-mono font-semibold text-ink tabular-nums">{formatINR(todayStats.outstandingTotal)}</p>
                  </div>
                </div>
              </div>

              {/* Pending Khata Snapshot */}
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule shadow-slip space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                    <Users className="w-3 h-3 text-ochre" />
                    Pending Khata
                  </span>
                  <Link href="/customers" className="text-[11px] font-medium text-vermilion hover:underline">
                    View all →
                  </Link>
                </div>
                {pendingCustomers.length === 0 ? (
                  <p className="text-xs text-ink-muted py-1">All customer balances settled.</p>
                ) : (
                  <div className="space-y-2">
                    {pendingCustomers.map((c) => (
                      <div key={c.id} className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink truncate">{c.name}</span>
                        <span className="font-mono font-semibold text-ochre tabular-nums">
                          {formatINR(c.outstandingBalance)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Low-Stock Alerts */}
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule shadow-slip space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                    <AlertCircle className="w-3 h-3 text-vermilion" />
                    Low Stock Alerts
                  </span>
                  <Link href="/inventory" className="text-[11px] font-medium text-vermilion hover:underline">
                    Stock →
                  </Link>
                </div>
                {lowStockItems.length === 0 ? (
                  <p className="text-xs text-ink-muted py-1">All inventory levels healthy.</p>
                ) : (
                  <div className="space-y-2">
                    {lowStockItems.map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-ink truncate">{p.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-crimson-soft text-crimson font-mono text-[10px] shrink-0">
                          {p.stock} {p.baseUnit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        ) : (
          <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 sm:px-8 pt-7 pb-60">
            <div className="max-w-2xl mx-auto">
            {activeDate !== todayDate && todayDate && (
              <div className="mb-6 pb-3 border-b border-rule flex items-center justify-between">
                <p className="text-xs text-ink-secondary">
                  Session: <span className="font-semibold text-ink">{activeConversation.label}</span>{" "}
                  <span className="font-mono text-ink-muted">({activeConversation.date})</span>
                </p>
                <button
                  type="button"
                  onClick={() => setActiveDate(todayDate)}
                  className="text-xs font-medium text-vermilion hover:underline"
                >
                  Return to Today
                </button>
              </div>
            )}

            {/* Authoritative Quiet Studio Header */}
            {entries.length <= 2 && activeDate === todayDate && (
              <div className="mb-9 pt-2 sm:pt-5 border-b border-rule pb-6">
                <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                  {store.name} · {activeConversation.date} · IST
                </p>
                <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-ink mt-1.5">
                  Voice Operations Console
                </h1>
                <p className="text-sm text-ink-secondary mt-1 leading-relaxed">
                  Speak naturally in Hindi, Hinglish, or English to record inventory, sales, expenses, or verify customer balances.
                </p>
              </div>
            )}

            {/* Structured Conversational Ledger */}
            <div className="space-y-6">
              {entries.map((entry, idx) => {
                const isLatest = idx === entries.length - 1;
                const isUser = entry.role === "user";

                if (isUser) {
                  return (
                    <div
                      key={entry.id}
                      className="flex items-baseline justify-between gap-4 border-l-2 border-ink pl-3.5 py-0.5 animate-slip-in"
                    >
                      <p className="text-sm sm:text-[15px] font-medium text-ink leading-snug">
                        {entry.content}
                      </p>
                      <span className="text-[10px] font-mono text-ink-muted shrink-0">
                        {entry.timestamp}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={entry.id}
                    className={`animate-slip-in ${isLatest ? "opacity-100" : "opacity-90"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p
                        className={`leading-relaxed ${
                          isLatest
                            ? "text-[15px] sm:text-base text-ink font-normal"
                            : "text-sm text-ink-secondary"
                        }`}
                      >
                        {entry.content}
                      </p>
                      <button
                        type="button"
                        onClick={() => speakReply(entry.content, language, true || ttsEnabled)}
                        className="p-1.5 rounded-md text-ink-muted hover:text-vermilion hover:bg-paper-elevated transition-colors shrink-0"
                        title="Replay voice"
                        aria-label="Replay spoken response"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {entry.clarification?.candidates && entry.clarification.candidates.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {entry.clarification.candidates.map((cand) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => selectClarificationCandidate(cand)}
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-vermilion hover:bg-vermilion-soft transition-all shadow-sm"
                          >
                            <span>{cand.label}</span>
                            {cand.meta && (
                              <span className="text-[11px] font-mono text-ink-muted">
                                {cand.meta}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {entry.clarification?.kind === "memory_boundary" && (
                      <div className="mt-3">
                        <Link
                          href="/reports"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-paper-elevated border border-rule-strong text-ink hover:border-ink transition-colors"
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
                      />
                    ))}
                  </div>
                );
              })}
            </div>

            <div ref={bottomRef} />
          </div>
        </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30">
          <div className="pointer-events-auto">
            <LivingAcousticOrb />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
