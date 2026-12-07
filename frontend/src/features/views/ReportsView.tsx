"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, ShieldCheck, Activity, ArrowRight, MessageCircle, AlertTriangle, PackageX } from "lucide-react";
import { Amount, StatusPill } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { fetchAuditLogRemote, fetchEnterpriseInsights, type EnterpriseInsights } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { buildSupplierReorderWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";

export function ReportsView() {
  const { todayStats, movements, sales, expenses, store, isLiveBackend, submitCommand, uiTheme } =
    useCueWorkspace();
  const isConsole = uiTheme === "console";
  const [replayText, setReplayText] = useState(
    "Sold 10 Maggi packets this morning, gave Ramesh 500 on credit yesterday, and paid 1200 electricity bill"
  );
  const [insights, setInsights] = useState<EnterpriseInsights | null>(null);
  const [auditEvents, setAuditEvents] = useState<
    { id: string; kind: string; title: string; detail: string; status: string; created_at: string }[]
  >([]);

  useEffect(() => {
    if (!isLiveBackend) return;
    fetchEnterpriseInsights().then(setInsights).catch(() => {});
    fetchAuditLogRemote()
      .then((res) => setAuditEvents(res.events || []))
      .catch(() => {});
  }, [isLiveBackend, sales.length, movements.length, expenses.length]);

  const handleRunReplay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replayText.trim()) return;
    await submitCommand(replayText);
    window.dispatchEvent(new CustomEvent("cue:navigate", { detail: "/" }));
  };

  return (
    <div
      className={`flex-1 overflow-y-auto ${
        isConsole ? "px-4 sm:px-6 py-4" : "px-5 py-8 sm:px-8 sm:py-10"
      }`}
    >
      <div className={`${isConsole ? "max-w-[1440px]" : "max-w-5xl"} mx-auto space-y-4`}>
        {/* Daily Financial Snapshot Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div
            className={`p-4 rounded-2xl flex flex-col justify-between min-h-[96px] ${
              isConsole
                ? "bg-[#181614] text-white shadow-[0_2px_6px_rgba(24,22,20,0.08)]"
                : "bg-paper-elevated border border-rule text-ink"
            }`}
          >
            <p className={`text-[10px] font-mono uppercase tracking-[0.14em] ${isConsole ? "text-[#9C958B]" : "text-ink-muted"}`}>
              TODAY SALES
            </p>
            <Amount value={todayStats.salesTotal} className="text-xl sm:text-2xl font-bold mt-1 block" />
          </div>
          <div className="p-4 rounded-2xl bg-paper-elevated border border-rule flex flex-col justify-between min-h-[96px]">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">COLLECTED</p>
            <Amount value={todayStats.cashTotal} className="text-xl sm:text-2xl font-bold text-sage mt-1 block" />
          </div>
          <div className="p-4 rounded-2xl bg-paper-elevated border border-rule flex flex-col justify-between min-h-[96px]">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">EXPENSES</p>
            <Amount value={todayStats.expensesTotal} className="text-xl sm:text-2xl font-bold text-crimson mt-1 block" />
          </div>
          <div className="p-4 rounded-2xl bg-paper-elevated border border-rule flex flex-col justify-between min-h-[96px]">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">RECEIVABLE</p>
            <Amount value={todayStats.outstandingTotal} className="text-xl sm:text-2xl font-bold text-ochre mt-1 block" />
          </div>
          <div className="p-4 rounded-2xl bg-paper-elevated border border-rule flex flex-col justify-between min-h-[96px]">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">TOTAL RECORDS</p>
            <p className="text-xl sm:text-2xl font-mono font-bold tabular-nums text-ink mt-1">
              {sales.length + expenses.length + movements.length}
            </p>
          </div>
        </div>

        <div>
          {!isConsole && (
            <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
              Summaries, Audit &amp; Intelligence
            </p>
          )}
          <h1 className={`${isConsole ? "text-lg" : "text-2xl"} font-semibold tracking-tight text-ink`}>
            Business Day Replay &amp; Reports
          </h1>
          <p className="text-xs text-ink-secondary mt-0.5">
            Permanent ledger intelligence across all dates beyond the 30-day rolling console window.
          </p>
        </div>

        {/* Business Day Replay Card */}
        <form
          onSubmit={handleRunReplay}
          className="bg-paper-elevated border border-rule rounded-2xl p-5 shadow-slip space-y-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-vermilion" />
                Business Day Replay
              </h2>
              <p className="text-xs text-ink-secondary mt-0.5">
                Narrate your full day in one breath — Cue extracts multiple transactions, resolves relative dates (today/yesterday), and builds a verified summary.
              </p>
            </div>
            <StatusPill tone="sage">Asia/Kolkata</StatusPill>
          </div>

          <textarea
            rows={2}
            value={replayText}
            onChange={(e) => setReplayText(e.target.value)}
            className="w-full px-4 py-3 text-sm rounded-xl bg-white border border-rule focus:outline-none focus:border-ink"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-ink hover:bg-vermilion text-white transition-colors"
            >
              Run Day Replay in Cue Console
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {/* Smart Shopkeeper Co-Pilot: Morning Briefing, Reorder PO & Dead-Stock Watch */}
        {insights && (
          <div className="bg-paper-elevated border border-rule rounded-2xl p-5 shadow-slip space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-vermilion">
                  Smart Store Co-Pilot
                </p>
                <h2 className="text-sm font-semibold text-ink mt-0.5">
                  Daily Briefing &amp; Reorder Intelligence
                </h2>
              </div>
              {insights.low_stock_items.length > 0 && (
                <a
                  href={buildWhatsAppUrl(
                    undefined,
                    buildSupplierReorderWhatsAppMessage(store.name, insights.low_stock_items)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sage text-white text-xs font-medium hover:opacity-90"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Send Reorder PO on WhatsApp ({insights.low_stock_items.length})
                </a>
              )}
            </div>

            <p className="text-xs text-ink-secondary bg-white border border-rule rounded-xl p-3.5 leading-relaxed">
              {insights.briefing_text}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-white border border-rule space-y-2">
                <h3 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-ochre" />
                  Low-Stock Reorder List ({insights.low_stock_items.length})
                </h3>
                {insights.low_stock_items.length === 0 ? (
                  <p className="text-[11px] text-ink-muted">All items are above low-stock thresholds.</p>
                ) : (
                  <div className="space-y-1.5">
                    {insights.low_stock_items.slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-center justify-between text-xs">
                        <span className="text-ink truncate">{item.name}</span>
                        <span className="font-mono text-[11px] text-ochre shrink-0">
                          {item.stock} left → order +{item.suggested_reorder_qty} {item.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-white border border-rule space-y-2">
                <h3 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <PackageX className="w-3.5 h-3.5 text-ink-muted" />
                  Dead-Stock Watch · 14d Zero Sales ({insights.dead_stock_items.length})
                </h3>
                {insights.dead_stock_items.length === 0 ? (
                  <p className="text-[11px] text-ink-muted">No idle stock detected in the last 14 days.</p>
                ) : (
                  <div className="space-y-1.5">
                    {insights.dead_stock_items.slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-center justify-between text-xs">
                        <span className="text-ink truncate">{item.name}</span>
                        <span className="font-mono text-[11px] text-ink-muted shrink-0">
                          {item.stock} {item.unit} ({formatINR(item.tied_up_value)})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* BI Foundation & Immutable Audit Trail */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl bg-paper-elevated border border-rule space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <Activity className="w-4 h-4 text-vermilion" />
                Business Intelligence Foundation
              </h3>
              <StatusPill tone="neutral">Live Telemetry</StatusPill>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Daily movement velocity, stockout crossings ({todayStats.lowStockProducts.length} active watch items), and margin snapshots power low-stock forecasting and reorder automation.
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-paper-elevated border border-rule space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sage" />
                Immutable Audit Ledger
              </h3>
              <StatusPill tone="sage">Append-Only</StatusPill>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Every voice command carries a unique <span className="font-mono">operation_id</span>. Corrections and reversals append compensating entries rather than deleting historical records.
            </p>
            {auditEvents.length > 0 && (
              <div className="pt-2 border-t border-rule space-y-1.5 max-h-40 overflow-y-auto">
                {auditEvents.slice(0, 8).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-ink truncate">{ev.title}</span>
                    <span className="font-mono text-ink-muted shrink-0">{ev.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
