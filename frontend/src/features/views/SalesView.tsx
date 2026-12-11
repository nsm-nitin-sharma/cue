"use client";

import React, { useMemo, useState } from "react";
import { FileDown, Printer, RotateCcw, Receipt, X } from "lucide-react";
import {
  Amount,
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleSegmentedControl,
  AppleSheetModal,
  StatusPill,
} from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import {
  formatINR,
  formatShortOp,
  getTodayIST,
  isDateInPeriod,
  type TimePeriodFilter,
} from "@/lib/format";
import { exportSaleBillAsPdf } from "@/lib/pdfBill";
import type { Sale } from "@/types/cue";

const SALES_FILTERS: { value: TimePeriodFilter; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "month", label: "This Month" },
  { value: "prev_month", label: "Prev Month" },
  { value: "year", label: "This Year" },
  { value: "all", label: "All Time" },
];

export function SalesView() {
  const { sales, customerPayments, products, store, undoReceipt, setPrintableSale, uiTheme } =
    useCueWorkspace();
  // Preserve uiTheme subscription while unifying into Apple Silver/White Glass
  void uiTheme;

  const [period, setPeriod] = useState<TimePeriodFilter>("today");
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [detailAnchorEl, setDetailAnchorEl] = useState<HTMLElement | null>(null);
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
    const creditPending = Math.max(
      0,
      active.reduce((acc, s) => acc + (s.totalAmount - s.paidAmount), 0)
    );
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

  const getSaleProfit = (s: Sale) =>
    s.items.reduce((pAcc, it) => {
      const cost = costByProductId.get(it.productId);
      return cost === undefined ? pAcc : pAcc + (it.unitPrice - cost) * it.quantity;
    }, 0);

  const getPaymentLabel = (s: Sale) =>
    s.paymentStatus === "credit"
      ? "Credit"
      : s.paymentStatus === "partial"
        ? `Partial (${formatINR(s.paidAmount)}/${formatINR(s.totalAmount)})`
        : s.notes?.includes("[ONLINE]")
          ? "Online"
          : s.notes?.includes("[BANK]")
            ? "Bank"
            : "Cash";

  const getItemsSummary = (s: Sale) =>
    s.items.length > 0
      ? s.items.map((it) => `${it.quantity} ${it.unit} ${it.productName}`).join(", ")
      : s.notes?.includes("Udhaar settlement")
        ? "Credit payment settled"
        : "Direct credit entry";

  const openSaleDetail = (s: Sale, trigger?: HTMLElement | null) => {
    setDetailAnchorEl(trigger ?? null);
    setSelectedSale(s);
  };

  const closeSaleDetail = () => {
    setSelectedSale(null);
    setDetailAnchorEl(null);
  };

  const activePeriodLabel =
    SALES_FILTERS.find((f) => f.value === period)?.label.toUpperCase() ?? "TODAY";

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* KPI Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Sales · {activePeriodLabel}
            </p>
            <Amount value={summary.totalBilled} className="type-title-1 type-metric text-ink mt-1 block" />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {summary.count} active {summary.count === 1 ? "bill" : "bills"}
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Collected
            </p>
            <Amount
              value={summary.revenueCollected}
              className="type-title-1 type-metric text-sage mt-1 block"
            />
            <div className="mt-2 space-y-1">
              <div className="h-1.5 w-full rounded-full bg-paper-subtle overflow-hidden">
                <div className="h-full rounded-full bg-sage transition-all" style={{ width: `${collectedPct}%` }} />
              </div>
              <p className="type-caption text-ink-muted">{collectedPct}% collected</p>
            </div>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Estimated Profit
            </p>
            <Amount value={summary.profit} className="type-title-1 type-metric text-sage mt-1 block" />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Net margin across billed items
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Credit Due
            </p>
            <Amount
              value={summary.creditPending}
              className={`type-title-1 type-metric mt-1 block ${
                summary.creditPending > 0 ? "text-ochre" : "text-ink"
              }`}
            />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Unpaid balance in period
            </p>
          </AppleCard>
        </section>

        {/* Header & Period Filter */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div>
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-vermilion">
              Revenue, Profit &amp; Credit Billing
            </p>
            <h1 className="type-title-1 text-ink mt-0.5">Sales Ledger</h1>
            <p className="type-subheadline text-ink-secondary mt-0.5">
              Collected revenue (Cash &amp; Online), pending credit, and margin per bill.
            </p>
          </div>

          <div className="overflow-x-auto no-scrollbar max-w-full">
            <AppleSegmentedControl
              ariaLabel="Sales period filter"
              value={period}
              onChange={setPeriod}
              options={SALES_FILTERS}
            />
          </div>
        </div>

        {/* Mobile & Tablet Card Layout (<1024px) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
          {filteredSales.length === 0 && todayPriorCollections.length === 0 && (
            <AppleCard variant="elevated" padding="lg" className="md:col-span-2 text-center type-subheadline text-ink-muted">
              No sales recorded for this period yet.
            </AppleCard>
          )}

          {todayPriorCollections.map((p) => (
            <AppleCard key={`m-pay-${p.id}`} variant="elevated" padding="md" className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="type-headline text-ink">{p.customerName}</h3>
                  <p className="type-caption font-mono text-ink-muted">
                    {p.transactionDate} · {formatShortOp(p.operationId)}
                  </p>
                </div>
                <AppleBadge tone="sage" dot size="sm">
                  settled
                </AppleBadge>
              </div>
              <p className="type-subheadline text-ink-secondary">
                Credit payment collected (earlier due)
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-rule">
                <StatusPill tone="sage">
                  {p.paymentMethod === "upi" ? "Online" : p.paymentMethod === "bank" ? "Bank" : "Cash"}
                </StatusPill>
                <Amount value={p.priorCollected} className="type-headline font-semibold text-ink" />
              </div>
              <div className="flex justify-end pt-1">
                <AppleButton
                  variant="secondary"
                  size="sm"
                  hitPadding
                  onClick={() => {
                    triggerHaptic("warning");
                    undoReceipt(p.operationId);
                  }}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reverse</span>
                </AppleButton>
              </div>
            </AppleCard>
          ))}

          {filteredSales.map((s) => {
            const rowProfit = getSaleProfit(s);
            return (
              <AppleCard
                key={`m-sale-${s.id}`}
                variant="elevated"
                padding="md"
                className="space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => openSaleDetail(s, e.currentTarget)}
                    className="text-left min-w-0 flex-1 apple-pressable apple-focus-ring rounded-md"
                  >
                    <h3 className="type-headline text-ink truncate">{s.customerName}</h3>
                    <p className="type-caption font-mono text-ink-muted">
                      {s.transactionDate} · {formatShortOp(s.operationId)}
                    </p>
                  </button>
                  <StatusPill
                    tone={
                      s.status === "active"
                        ? "sage"
                        : s.status === "corrected"
                          ? "ochre"
                          : "neutral"
                    }
                    dot
                  >
                    {s.status}
                  </StatusPill>
                </div>

                <p className="type-subheadline text-ink-secondary line-clamp-2">
                  {getItemsSummary(s)}
                </p>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule">
                  <StatusPill tone={s.paymentStatus === "paid" ? "sage" : "ochre"}>
                    {getPaymentLabel(s)}
                  </StatusPill>
                  <div className="text-right">
                    <Amount value={s.totalAmount} className="type-headline font-semibold text-ink block" />
                    <span className="type-caption text-ink-muted">
                      Profit{" "}
                      <Amount
                        value={rowProfit}
                        className={rowProfit >= 0 ? "text-sage" : "text-crimson"}
                      />
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                  <AppleButton
                    variant="secondary"
                    size="sm"
                    hitPadding
                    onClick={() => {
                      triggerHaptic("light");
                      setPrintableSale(s);
                    }}
                  >
                    <Printer className="w-3 h-3" />
                    <span>Bill</span>
                  </AppleButton>
                  <AppleButton
                    variant="secondary"
                    size="sm"
                    hitPadding
                    onClick={() => {
                      triggerHaptic("light");
                      exportSaleBillAsPdf(s, { name: store.name, city: store.city });
                    }}
                  >
                    <FileDown className="w-3 h-3" />
                    <span>PDF</span>
                  </AppleButton>
                  {s.status !== "voided" && (
                    <AppleButton
                      variant="ghost"
                      size="sm"
                      hitPadding
                      onClick={() => {
                        triggerHaptic("warning");
                        undoReceipt(s.operationId);
                      }}
                      className="text-ink-muted hover:text-crimson"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reverse</span>
                    </AppleButton>
                  )}
                </div>
              </AppleCard>
            );
          })}
        </div>

        {/* Desktop Table (>=1024px) */}
        <AppleCard variant="elevated" padding="none" className="hidden lg:block overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-paper-subtle/70 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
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
              <tbody className="divide-y divide-rule type-callout">
                {filteredSales.length === 0 && todayPriorCollections.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 px-4 text-center type-subheadline text-ink-muted">
                      No sales recorded for this period yet.
                    </td>
                  </tr>
                )}
                {todayPriorCollections.map((p) => (
                  <tr key={`pay-${p.id}`} className="hover:bg-paper-subtle/40 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-mono type-footnote text-ink">{p.transactionDate}</p>
                      <p className="font-mono type-caption text-ink-muted">{formatShortOp(p.operationId)}</p>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-ink">{p.customerName}</td>
                    <td className="py-3.5 px-4 type-footnote text-ink-secondary">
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
                      <Amount value={0} className="type-footnote font-medium text-ink-muted" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <StatusPill tone="sage" dot>
                        settled
                      </StatusPill>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <AppleButton
                        variant="secondary"
                        size="sm"
                        hitPadding
                        onClick={() => {
                          triggerHaptic("warning");
                          undoReceipt(p.operationId);
                        }}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reverse</span>
                      </AppleButton>
                    </td>
                  </tr>
                ))}
                {filteredSales.map((s) => {
                  const rowProfit = getSaleProfit(s);
                  return (
                    <tr key={s.id} className="hover:bg-paper-subtle/40 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-mono type-footnote text-ink">{s.transactionDate}</p>
                        <p className="font-mono type-caption text-ink-muted">{formatShortOp(s.operationId)}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={(e) => openSaleDetail(s, e.currentTarget)}
                          className="font-medium text-ink hover:text-vermilion text-left apple-pressable apple-focus-ring rounded"
                        >
                          {s.customerName}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 type-footnote text-ink-secondary max-w-[20rem]">
                        {getItemsSummary(s)}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusPill tone={s.paymentStatus === "paid" ? "sage" : "ochre"}>
                          {getPaymentLabel(s)}
                        </StatusPill>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Amount value={s.totalAmount} className="font-semibold text-ink" />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <Amount
                          value={rowProfit}
                          className={`type-footnote font-medium ${rowProfit >= 0 ? "text-sage" : "text-crimson"}`}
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
                          dot
                        >
                          {s.status}
                        </StatusPill>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <AppleButton
                            variant="secondary"
                            size="sm"
                            hitPadding
                            onClick={() => {
                              triggerHaptic("light");
                              setPrintableSale(s);
                            }}
                            title="80mm Thermal Receipt & WhatsApp Share"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Bill</span>
                          </AppleButton>
                          <AppleButton
                            variant="secondary"
                            size="sm"
                            hitPadding
                            onClick={() => {
                              triggerHaptic("light");
                              exportSaleBillAsPdf(s, { name: store.name, city: store.city });
                            }}
                            title="Print / Export PDF Bill"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>PDF</span>
                          </AppleButton>
                          {s.status !== "voided" && (
                            <AppleButton
                              variant="ghost"
                              size="sm"
                              hitPadding
                              onClick={() => {
                                triggerHaptic("warning");
                                undoReceipt(s.operationId);
                              }}
                              className="text-ink-muted hover:text-crimson"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reverse</span>
                            </AppleButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AppleCard>

        {/* Sale Detail Sheet Modal */}
        <AppleSheetModal
          open={Boolean(selectedSale)}
          onClose={closeSaleDetail}
          anchorEl={detailAnchorEl}
          variant="adaptive"
          maxWidthClass="max-w-lg"
          ariaLabel={selectedSale ? `Sale details for ${selectedSale.customerName}` : "Sale details"}
        >
          {selectedSale && (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-[0.6875rem] bg-vermilion-soft text-vermilion flex items-center justify-center border border-vermilion/20 shrink-0">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="type-caption font-mono uppercase tracking-[0.06em] text-vermilion">
                      {selectedSale.transactionDate} · {formatShortOp(selectedSale.operationId)}
                    </p>
                    <h2 className="type-title-3 text-ink mt-0.5">{selectedSale.customerName}</h2>
                  </div>
                </div>
                <AppleButton
                  variant="ghost"
                  size="icon"
                  hitPadding
                  onClick={closeSaleDetail}
                  aria-label="Close sale details"
                >
                  <X className="w-4 h-4" />
                </AppleButton>
              </div>

              <div className="rounded-[0.875rem] bg-paper/85 border border-rule p-4 space-y-2.5">
                {selectedSale.items.length > 0 ? (
                  <div className="space-y-2">
                    {selectedSale.items.map((it, idx) => (
                      <div
                        key={`${it.productId}-${idx}`}
                        className="flex items-center justify-between gap-2 type-subheadline"
                      >
                        <span className="text-ink">
                          {it.quantity} {it.unit} × {it.productName}
                        </span>
                        <Amount
                          value={it.unitPrice * it.quantity}
                          className="font-medium text-ink shrink-0"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="type-subheadline text-ink-secondary">
                    {getItemsSummary(selectedSale)}
                  </p>
                )}

                <div className="pt-2.5 border-t border-rule flex items-center justify-between">
                  <span className="type-footnote text-ink-secondary">Total Billed</span>
                  <Amount value={selectedSale.totalAmount} className="type-title-3 text-ink" />
                </div>
                <div className="flex items-center justify-between type-footnote">
                  <span className="text-ink-secondary">Paid ({getPaymentLabel(selectedSale)})</span>
                  <Amount value={selectedSale.paidAmount} className="text-sage font-medium" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <AppleButton
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    triggerHaptic("light");
                    setPrintableSale(selectedSale);
                  }}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Thermal Bill</span>
                </AppleButton>
                <AppleButton
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    triggerHaptic("light");
                    exportSaleBillAsPdf(selectedSale, { name: store.name, city: store.city });
                  }}
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </AppleButton>
                {selectedSale.status !== "voided" && (
                  <AppleButton
                    variant="destructive"
                    size="md"
                    onClick={() => {
                      triggerHaptic("warning");
                      undoReceipt(selectedSale.operationId);
                      closeSaleDetail();
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reverse</span>
                  </AppleButton>
                )}
              </div>
            </div>
          )}
        </AppleSheetModal>
      </div>
    </div>
  );
}
