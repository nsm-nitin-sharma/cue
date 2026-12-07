"use client";

import React, { useMemo, useState } from "react";
import { FileDown, Printer, RotateCcw } from "lucide-react";
import { Amount, StatusPill } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatShortOp, getTodayIST, isDateInPeriod, type TimePeriodFilter } from "@/lib/format";
import { exportSaleBillAsPdf } from "@/lib/pdfBill";

const SALES_FILTERS: { code: TimePeriodFilter; label: string }[] = [
  { code: "today", label: "Today" },
  { code: "month", label: "This Month" },
  { code: "prev_month", label: "Previous Month" },
  { code: "year", label: "This Year" },
  { code: "all", label: "All Time" },
];

export function SalesView() {
  const { sales, customerPayments, products, store, undoReceipt, setPrintableSale, uiTheme } =
    useCueWorkspace();
  const isConsole = uiTheme === "console";
  const [period, setPeriod] = useState<TimePeriodFilter>("today");
  const todayYmd = useMemo(() => getTodayIST(), []);

  const costByProductId = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach((p) => map.set(p.id, p.costPrice));
    return map;
  }, [products]);

  const filteredSales = useMemo(
    () => sales.filter((s) => isDateInPeriod(s.transactionDate, period, todayYmd)),
    [period, sales, todayYmd]
  );

  const todayPriorCollections = useMemo(
    () =>
      period === "today"
        ? customerPayments.filter(
            (p) => p.status === "active" && p.transactionDate === todayYmd && p.priorCollected > 0
          )
        : [],
    [customerPayments, period, todayYmd]
  );

  const summary = useMemo(() => {
    const active = filteredSales.filter((s) => s.status === "active");
    const priorExtra = todayPriorCollections.reduce((acc, p) => acc + p.priorCollected, 0);
    const totalBilled = active.reduce((acc, s) => acc + s.totalAmount, 0) + priorExtra;
    const revenueCollected = active.reduce((acc, s) => acc + s.paidAmount, 0) + priorExtra;
    const creditPending = Math.max(0, active.reduce((acc, s) => acc + (s.totalAmount - s.paidAmount), 0));
    const profit = active.reduce((acc, s) => {
      const sProfit = s.items.reduce((pAcc, it) => {
        const cost = costByProductId.get(it.productId);
        if (cost === undefined) return pAcc;
        return pAcc + (it.unitPrice - cost) * it.quantity;
      }, 0);
      return acc + sProfit;
    }, 0);
    return {
      count: active.length + todayPriorCollections.length,
      totalBilled,
      revenueCollected,
      creditPending,
      profit,
    };
  }, [costByProductId, filteredSales, todayPriorCollections]);

  const collectedPct =
    summary.totalBilled > 0
      ? Math.min(100, Math.round((summary.revenueCollected / summary.totalBilled) * 100))
      : 100;

  return (
    <div
      className={`flex-1 overflow-y-auto ${
        isConsole ? "px-4 sm:px-6 py-4" : "px-5 py-8 sm:px-8 sm:py-10"
      }`}
    >
      <div className={`${isConsole ? "max-w-[1440px]" : "max-w-5xl"} mx-auto space-y-4`}>
        {/* Console OS Hero KPI Strip */}
        {isConsole && (
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#181614] text-white p-4 shadow-[0_2px_6px_rgba(24,22,20,0.08)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9C958B]">
                SALES · {SALES_FILTERS.find((f) => f.code === period)?.label.toUpperCase()}
              </p>
              <Amount value={summary.totalBilled} className="text-2xl sm:text-[28px] font-bold tracking-tight mt-1 block" />
              <p className="text-[11px] text-[#9C958B] mt-2 truncate">
                {summary.count} active {summary.count === 1 ? "bill" : "bills"}
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                COLLECTED
              </p>
              <Amount value={summary.revenueCollected} className="text-2xl sm:text-[28px] font-bold text-sage tracking-tight mt-1 block" />
              <div className="mt-2 space-y-1">
                <div className="h-1.5 w-full rounded-full bg-paper-subtle overflow-hidden">
                  <div className="h-full rounded-full bg-sage" style={{ width: `${collectedPct}%` }} />
                </div>
                <p className="text-[11px] text-ink-muted">{collectedPct}% collected</p>
              </div>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                ESTIMATED PROFIT
              </p>
              <Amount value={summary.profit} className="text-2xl sm:text-[28px] font-bold text-sage tracking-tight mt-1 block" />
              <p className="text-[11px] text-ink-muted mt-2 truncate">Net margin across billed items</p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                CREDIT DUE
              </p>
              <Amount
                value={summary.creditPending}
                className={`text-2xl sm:text-[28px] font-bold tracking-tight mt-1 block ${
                  summary.creditPending > 0 ? "text-ochre" : "text-ink"
                }`}
              />
              <p className="text-[11px] text-ink-muted mt-2 truncate">Unpaid balance in period</p>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!isConsole && (
              <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
                Revenue, Profit &amp; Credit Billing
              </p>
            )}
            <h1 className={`${isConsole ? "text-lg" : "text-2xl"} font-semibold tracking-tight text-ink`}>
              Sales Ledger
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Collected revenue (Cash &amp; Online), pending credit, and margin per bill.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-paper-subtle p-1 rounded-xl border border-rule">
            {SALES_FILTERS.map((f) => (
              <button
                key={f.code}
                type="button"
                onClick={() => setPeriod(f.code)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  period === f.code
                    ? "bg-white text-ink shadow-xs font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-paper-elevated border border-rule rounded-2xl shadow-slip overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-paper-subtle/60 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Biz Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Profit</th>
                  <th className="py-3 px-4 text-right">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-sm bg-white/60">
                {filteredSales.length === 0 && todayPriorCollections.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 px-4 text-center text-xs text-ink-muted">
                      No sales recorded for this period yet.
                    </td>
                  </tr>
                )}
                {todayPriorCollections.map((p) => (
                  <tr key={`pay-${p.id}`} className="hover:bg-paper-subtle/35 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-mono text-xs text-ink">{p.transactionDate}</p>
                      <p className="font-mono text-[10px] text-ink-muted">{formatShortOp(p.operationId)}</p>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-ink">{p.customerName}</td>
                    <td className="py-3.5 px-4 text-xs text-ink-secondary">
                      Credit payment collected (earlier due)
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusPill tone="sage">
                        {p.paymentMethod === "upi" ? "Online" : p.paymentMethod === "bank" ? "Bank" : "Cash"}
                      </StatusPill>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Amount value={p.priorCollected} className="font-semibold text-ink" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Amount value={0} className="text-xs font-medium text-ink-muted" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <StatusPill tone="sage">settled</StatusPill>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => undoReceipt(p.operationId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rule bg-white text-xs text-ink-secondary hover:text-ink hover:border-ink transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reverse
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredSales.map((s) => {
                  const rowProfit = s.items.reduce((pAcc, it) => {
                    const cost = costByProductId.get(it.productId);
                    return cost === undefined ? pAcc : pAcc + (it.unitPrice - cost) * it.quantity;
                  }, 0);
                  return (
                    <tr key={s.id} className="hover:bg-paper-subtle/35 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-mono text-xs text-ink">{s.transactionDate}</p>
                        <p className="font-mono text-[10px] text-ink-muted">{formatShortOp(s.operationId)}</p>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-ink">{s.customerName}</td>
                      <td className="py-3.5 px-4 text-xs text-ink-secondary">
                        {s.items.length > 0
                          ? s.items.map((it) => `${it.quantity} ${it.unit} ${it.productName}`).join(", ")
                          : s.notes?.includes("Udhaar settlement")
                            ? "Credit payment settled"
                            : "Direct credit entry"}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusPill tone={s.paymentStatus === "paid" ? "sage" : "ochre"}>
                          {s.paymentStatus === "credit"
                            ? "Credit"
                            : s.paymentStatus === "partial"
                              ? `Partial (${formatINR(s.paidAmount)}/${formatINR(s.totalAmount)})`
                              : s.notes?.includes("[ONLINE]")
                                ? "Online"
                                : s.notes?.includes("[BANK]")
                                  ? "Bank"
                                  : "Cash"}
                        </StatusPill>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Amount value={s.totalAmount} className="font-semibold text-ink" />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Amount
                          value={rowProfit}
                          className={`text-xs font-medium ${rowProfit >= 0 ? "text-sage" : "text-crimson"}`}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <StatusPill
                          tone={
                            s.status === "active"
                              ? "sage"
                              : s.status === "corrected"
                                ? "ochre"
                                : "neutral"
                          }
                        >
                          {s.status}
                        </StatusPill>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPrintableSale(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rule bg-white text-xs text-ink-secondary hover:text-ink hover:border-ink transition-colors"
                            title="80mm Thermal Receipt & WhatsApp Share"
                          >
                            <Printer className="w-3 h-3" />
                            Bill
                          </button>
                          <button
                            type="button"
                            onClick={() => exportSaleBillAsPdf(s, { name: store.name, city: store.city })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rule bg-white text-xs text-ink-secondary hover:text-ink hover:border-ink transition-colors"
                            title="Print / Export PDF Bill"
                          >
                            <FileDown className="w-3 h-3" />
                            PDF
                          </button>
                          {s.status !== "voided" && (
                            <button
                              type="button"
                              onClick={() => undoReceipt(s.operationId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rule bg-white text-xs text-ink-secondary hover:text-ink hover:border-ink transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reverse
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
