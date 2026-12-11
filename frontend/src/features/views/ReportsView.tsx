"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Sparkles,
  ShieldCheck,
  Activity,
  ArrowRight,
  MessageCircle,
  AlertTriangle,
  PackageX,
  Download,
  Printer,
} from "lucide-react";
import {
  Amount,
  AppleBadge,
  AppleButton,
  AppleCard,
  StatusPill,
} from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { fetchAuditLogRemote, fetchEnterpriseInsights, type EnterpriseInsights } from "@/lib/api";
import { formatINR, getTodayIST } from "@/lib/format";
import { buildSupplierReorderWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";

export function ReportsView() {
  const {
    todayStats,
    movements,
    sales,
    expenses,
    customerPayments,
    store,
    isLiveBackend,
    submitCommand,
  } = useCueWorkspace();
  const [replayText, setReplayText] = useState(
    "Sold 10 Maggi packets this morning, gave Ramesh 500 on credit yesterday, and paid 1200 electricity bill"
  );
  const [insights, setInsights] = useState<EnterpriseInsights | null>(null);
  const [auditEvents, setAuditEvents] = useState<
    { id: string; kind: string; title: string; detail: string; status: string; created_at: string }[]
  >([]);

  const todayYmd = useMemo(() => getTodayIST(), []);

  useEffect(() => {
    if (!isLiveBackend) return;
    fetchEnterpriseInsights().then(setInsights).catch(() => {});
    fetchAuditLogRemote()
      .then((res) => setAuditEvents(res.events || []))
      .catch(() => {});
  }, [isLiveBackend, sales.length, movements.length, expenses.length]);

  const paymentBreakdown = useMemo(() => {
    const todayPayments = customerPayments.filter(
      (p) => p.status === "active" && p.transactionDate === todayYmd
    );
    const onlineFromPayments = todayPayments
      .filter((p) => p.paymentMethod === "upi" || p.paymentMethod === "bank")
      .reduce((sum, p) => sum + p.amount, 0);
    const cashFromPayments = todayPayments
      .filter((p) => p.paymentMethod === "cash")
      .reduce((sum, p) => sum + p.amount, 0);

    const todaySalesPaid = sales
      .filter((s) => s.status === "active" && s.transactionDate === todayYmd)
      .reduce((sum, s) => sum + s.paidAmount, 0);

    const onlineTotal = onlineFromPayments;
    const cashDrawerTotal = Math.max(0, todayStats.cashTotal - onlineFromPayments) || (todaySalesPaid + cashFromPayments);
    const udhaarTotal = todayStats.udhaarTotal;
    const gross = Math.max(1, cashDrawerTotal + onlineTotal + udhaarTotal);

    return {
      cash: cashDrawerTotal,
      online: onlineTotal,
      udhaar: udhaarTotal,
      cashPct: Math.round((cashDrawerTotal / gross) * 100),
      onlinePct: Math.round((onlineTotal / gross) * 100),
      udhaarPct: Math.round((udhaarTotal / gross) * 100),
    };
  }, [customerPayments, sales, todayStats.cashTotal, todayStats.udhaarTotal, todayYmd]);

  const handleRunReplay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replayText.trim()) return;
    triggerHaptic("medium");
    await submitCommand(replayText);
    window.dispatchEvent(new CustomEvent("cue:navigate", { detail: "/" }));
  };

  const handlePrint = () => {
    triggerHaptic("light");
    window.print();
  };

  const handleExportCsv = () => {
    triggerHaptic("success");
    const rows = [
      ["Metric", "Value (INR)"],
      ["Date", todayYmd],
      ["Today Sales", String(todayStats.salesTotal)],
      ["Collected (Cash + Online)", String(todayStats.cashTotal)],
      ["Cash Breakdown", String(paymentBreakdown.cash)],
      ["Online / Bank Breakdown", String(paymentBreakdown.online)],
      ["Udhaar (Credit)", String(paymentBreakdown.udhaar)],
      ["Today Expenses", String(todayStats.expensesTotal)],
      ["Total Receivable", String(todayStats.outstandingTotal)],
      ["Total Records", String(sales.length + expenses.length + movements.length)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cue-report-${todayYmd}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Page Header with Export / Print */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="type-caption uppercase tracking-[0.08em] text-vermilion font-semibold">
              Summaries, Audit &amp; Intelligence
            </p>
            <h1 className="type-large-title text-ink mt-1">Business Day Replay &amp; Reports</h1>
            <p className="type-subheadline text-ink-secondary mt-1">
              Permanent ledger intelligence across all dates beyond the 30-day rolling console window.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <AppleButton variant="secondary" size="md" hitPadding onClick={handleExportCsv}>
              <Download className="w-4 h-4" />
              Export CSV
            </AppleButton>
            <AppleButton variant="secondary" size="md" hitPadding onClick={handlePrint}>
              <Printer className="w-4 h-4" />
              Print
            </AppleButton>
          </div>
        </header>

        {/* Daily Financial Snapshot Strip: 1-col mobile / 2-col tablet / 5-col desktop */}
        <section
          aria-label="Daily financial snapshot"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4"
        >
          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Today Sales</p>
            <Amount
              value={todayStats.salesTotal}
              className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-ink mt-2 block"
            />
            <p className="type-footnote text-ink-secondary mt-1">Gross daily billing</p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Collected</p>
            <Amount
              value={todayStats.cashTotal}
              className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-sage mt-2 block"
            />
            <p className="type-footnote text-ink-secondary mt-1">Cash &amp; digital inflow</p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Expenses</p>
            <Amount
              value={todayStats.expensesTotal}
              className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-crimson mt-2 block"
            />
            <p className="type-footnote text-ink-secondary mt-1">Today shop outflows</p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Receivable</p>
            <Amount
              value={todayStats.outstandingTotal}
              className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-ochre mt-2 block"
            />
            <p className="type-footnote text-ink-secondary mt-1">Pending customer khata</p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="sm:col-span-2 lg:col-span-1 flex flex-col justify-between min-h-[104px]"
          >
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Total Records</p>
            <p className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold font-mono text-ink mt-2">
              {sales.length + expenses.length + movements.length}
            </p>
            <p className="type-footnote text-ink-secondary mt-1">Audited ledger entries</p>
          </AppleCard>
        </section>

        {/* Cash / Online / Udhaar Breakdown */}
        <AppleCard variant="elevated" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">
                Tender Mix · {todayYmd}
              </p>
              <h2 className="type-title-3 text-ink mt-0.5">Cash, Online &amp; Udhaar Breakdown</h2>
            </div>
            <AppleBadge tone="neutral" size="sm">
              Live Day Mix
            </AppleBadge>
          </div>

          <div className="h-2.5 w-full rounded-full bg-paper-subtle overflow-hidden flex">
            {paymentBreakdown.cashPct > 0 && (
              <div
                className="bg-sage h-full transition-all"
                style={{ width: `${paymentBreakdown.cashPct}%` }}
                title={`Cash: ${paymentBreakdown.cashPct}%`}
              />
            )}
            {paymentBreakdown.onlinePct > 0 && (
              <div
                className="bg-vermilion h-full transition-all"
                style={{ width: `${paymentBreakdown.onlinePct}%` }}
                title={`Online: ${paymentBreakdown.onlinePct}%`}
              />
            )}
            {paymentBreakdown.udhaarPct > 0 && (
              <div
                className="bg-ochre h-full transition-all"
                style={{ width: `${paymentBreakdown.udhaarPct}%` }}
                title={`Udhaar: ${paymentBreakdown.udhaarPct}%`}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-[0.75rem] bg-paper-subtle/60 border border-rule flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-sage shrink-0" />
                <span className="type-subheadline font-medium text-ink">Cash</span>
              </div>
              <Amount value={paymentBreakdown.cash} className="type-metric font-semibold text-ink" />
            </div>
            <div className="p-3.5 rounded-[0.75rem] bg-paper-subtle/60 border border-rule flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-vermilion shrink-0" />
                <span className="type-subheadline font-medium text-ink">Online / Bank</span>
              </div>
              <Amount value={paymentBreakdown.online} className="type-metric font-semibold text-ink" />
            </div>
            <div className="p-3.5 rounded-[0.75rem] bg-paper-subtle/60 border border-rule flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-ochre shrink-0" />
                <span className="type-subheadline font-medium text-ink">Udhaar (Credit)</span>
              </div>
              <Amount value={paymentBreakdown.udhaar} className="type-metric font-semibold text-ochre" />
            </div>
          </div>
        </AppleCard>

        {/* Business Day Replay Card */}
        <AppleCard variant="elevated" padding="lg">
          <form onSubmit={handleRunReplay} className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="type-title-3 text-ink flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-vermilion" />
                  Business Day Replay
                </h2>
                <p className="type-subheadline text-ink-secondary mt-1">
                  Narrate your full day in one breath — Cue extracts multiple transactions, resolves relative dates (today/yesterday), and builds a verified summary.
                </p>
              </div>
              <StatusPill tone="sage" dot>
                Asia/Kolkata
              </StatusPill>
            </div>

            <textarea
              rows={2}
              value={replayText}
              onChange={(e) => setReplayText(e.target.value)}
              className="w-full px-4 py-3 text-[0.9375rem] rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-ink placeholder:text-ink-faint focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
            />

            <div className="flex justify-end no-print">
              <AppleButton type="submit" variant="primary" size="md">
                Run Day Replay in Cue Console
                <ArrowRight className="w-4 h-4" />
              </AppleButton>
            </div>
          </form>
        </AppleCard>

        {/* Smart Shopkeeper Co-Pilot: Morning Briefing, Reorder PO & Dead-Stock Watch */}
        {insights && (
          <AppleCard variant="elevated" padding="lg" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="type-caption uppercase tracking-[0.08em] text-vermilion font-semibold">
                  Smart Store Co-Pilot
                </p>
                <h2 className="type-title-2 text-ink mt-0.5">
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
                  onClick={() => triggerHaptic("light")}
                  className="apple-pressable apple-hit-target apple-focus-ring inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-[0.75rem] bg-sage text-white text-[0.8125rem] font-medium hover:opacity-90 no-print"
                >
                  <MessageCircle className="w-4 h-4" />
                  Send Reorder PO on WhatsApp ({insights.low_stock_items.length})
                </a>
              )}
            </div>

            <div className="p-4 rounded-[0.875rem] bg-paper-subtle/70 border border-rule">
              <p className="type-body text-ink-secondary">{insights.briefing_text}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AppleCard variant="inset" padding="md" className="space-y-2.5">
                <h3 className="type-headline text-ink flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-ochre" />
                  Low-Stock Reorder List ({insights.low_stock_items.length})
                </h3>
                {insights.low_stock_items.length === 0 ? (
                  <p className="type-footnote text-ink-muted">
                    All items are above low-stock thresholds.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {insights.low_stock_items.slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink font-medium truncate">{item.name}</span>
                        <span className="font-mono type-metric text-[0.75rem] text-ochre shrink-0">
                          {item.stock} left → order +{item.suggested_reorder_qty} {item.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </AppleCard>

              <AppleCard variant="inset" padding="md" className="space-y-2.5">
                <h3 className="type-headline text-ink flex items-center gap-2">
                  <PackageX className="w-4 h-4 text-ink-muted" />
                  Dead-Stock Watch · 14d Zero Sales ({insights.dead_stock_items.length})
                </h3>
                {insights.dead_stock_items.length === 0 ? (
                  <p className="type-footnote text-ink-muted">
                    No idle stock detected in the last 14 days.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {insights.dead_stock_items.slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink font-medium truncate">{item.name}</span>
                        <span className="font-mono type-metric text-[0.75rem] text-ink-muted shrink-0">
                          {item.stock} {item.unit} ({formatINR(item.tied_up_value)})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </AppleCard>
            </div>
          </AppleCard>
        )}

        {/* BI Foundation & Immutable Audit Trail */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AppleCard variant="elevated" padding="md" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-title-3 text-ink flex items-center gap-2">
                <Activity className="w-4 h-4 text-vermilion" />
                Business Intelligence Foundation
              </h3>
              <StatusPill tone="neutral">Live Telemetry</StatusPill>
            </div>
            <p className="type-subheadline text-ink-secondary">
              Daily movement velocity, stockout crossings ({todayStats.lowStockProducts.length} active watch items), and margin snapshots power low-stock forecasting and reorder automation.
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-title-3 text-ink flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sage" />
                Immutable Audit Ledger
              </h3>
              <StatusPill tone="sage" dot>
                Append-Only
              </StatusPill>
            </div>
            <p className="type-subheadline text-ink-secondary">
              Every voice command carries a unique <span className="font-mono">operation_id</span>. Corrections and reversals append compensating entries rather than deleting historical records.
            </p>
            {auditEvents.length > 0 && (
              <div className="pt-2.5 border-t border-rule space-y-1.5 max-h-40 overflow-y-auto">
                {auditEvents.slice(0, 8).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-ink truncate">{ev.title}</span>
                    <span className="font-mono type-footnote text-ink-muted shrink-0">
                      {ev.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AppleCard>
        </div>
      </div>
    </div>
  );
}
