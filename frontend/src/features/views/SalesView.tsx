"use client";

import React, { useMemo, useState } from "react";
import { FileDown, Printer, RotateCcw, X, IndianRupee } from "lucide-react";
import {
  Amount,
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleSheetModal,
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
  { value: "month", label: "This month" },
  { value: "prev_month", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
];

export function SalesView() {
  const {
    sales,
    customerPayments,
    customers,
    products,
    store,
    undoReceipt,
    setPrintableSale,
    recordManualCustomerPayment,
    submitCommand,
    uiTheme,
  } = useCueWorkspace();
  void uiTheme;

  const [period, setPeriod] = useState<TimePeriodFilter>("today");
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [detailAnchorEl, setDetailAnchorEl] = useState<HTMLElement | null>(null);

  // Quick partial/full payment settle modal for Credit/Partial bills
  const [settleSale, setSettleSale] = useState<Sale | null>(null);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState<"cash" | "upi" | "bank">("cash");
  const [settleBusy, setSettleBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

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

  const getSaleCost = (s: Sale) =>
    s.items.reduce((cAcc, it) => {
      const cost = costByProductId.get(it.productId);
      return cost === undefined ? cAcc : cAcc + cost * it.quantity;
    }, 0);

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

  const getReceiptPaymentBadge = (s: Sale) => {
    if (s.paymentStatus === "credit") return { label: "Credit due", isPaid: false };
    if (s.paymentStatus === "partial") return { label: "Partially paid", isPaid: false };
    if (s.notes?.includes("[ONLINE]")) return { label: "Paid online", isPaid: true };
    if (s.notes?.includes("[BANK]")) return { label: "Paid via bank", isPaid: true };
    return { label: "Paid in cash", isPaid: true };
  };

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

  const openSettleModal = (s: Sale) => {
    const remaining = Math.max(0, s.totalAmount - s.paidAmount);
    setSettleSale(s);
    setSettleAmount(String(remaining));
    setSettleMethod("cash");
  };

  const closeSettleModal = () => {
    setSettleSale(null);
    setSettleAmount("");
  };

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleSale) return;
    const amt = Number(settleAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      triggerHaptic("error");
      return;
    }
    setSettleBusy(true);
    try {
      const matchedCustomer =
        (settleSale.customerId && customers.find((c) => c.id === settleSale.customerId)) ||
        customers.find(
          (c) => c.name.trim().toLowerCase() === settleSale.customerName.trim().toLowerCase()
        );

      if (matchedCustomer) {
        recordManualCustomerPayment(matchedCustomer.id, amt, settleMethod);
      } else {
        const methodWord =
          settleMethod === "upi" ? "online" : settleMethod === "bank" ? "bank" : "cash";
        await submitCommand(`${settleSale.customerName} paid ${amt} via ${methodWord}`);
      }
      triggerHaptic("success");
      setActionMsg(
        `Recorded ${formatINR(amt)} payment for ${settleSale.customerName} (${formatShortOp(
          settleSale.operationId
        )}).`
      );
      closeSettleModal();
      closeSaleDetail();
    } finally {
      setSettleBusy(false);
    }
  };

  const activePeriodLabel =
    SALES_FILTERS.find((f) => f.value === period)?.label ?? "Today";

  const selectedCost = selectedSale ? getSaleCost(selectedSale) : 0;
  const selectedProfit = selectedSale ? getSaleProfit(selectedSale) : 0;
  const selectedBadge = selectedSale ? getReceiptPaymentBadge(selectedSale) : null;
  const selectedDue = selectedSale
    ? Math.max(0, selectedSale.totalAmount - selectedSale.paidAmount)
    : 0;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* 4 Separate White Stat Boxes (matching Voice & Inventory) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[1rem] bg-white shadow-[0_2px_12px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
            <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">
              Sales · {activePeriodLabel}
            </p>
            <Amount
              value={summary.totalBilled}
              className="text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric text-[#1D1D1F] mt-1 block"
            />
            <p className="type-footnote text-[#6E6E73] mt-2 truncate">
              {summary.count} active {summary.count === 1 ? "bill" : "bills"}
            </p>
          </div>

          <div className="rounded-[1rem] bg-white shadow-[0_2px_12px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
            <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">Collected</p>
            <Amount
              value={summary.revenueCollected}
              className="text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric text-[#1C8742] mt-1 block"
            />
            <div className="mt-2 space-y-1.5">
              <div
                className={`h-1.5 w-full rounded-full overflow-hidden flex ${
                  collectedPct < 100 ? "bg-[#D9531E]" : "bg-[#E5E7EB]"
                }`}
              >
                <div
                  className="h-full bg-[#1C8742] transition-all"
                  style={{ width: `${collectedPct}%` }}
                />
              </div>
              <p className="type-footnote text-[#6E6E73]">{collectedPct}% collected</p>
            </div>
          </div>

          <div className="rounded-[1rem] bg-white shadow-[0_2px_12px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
            <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">Estimated profit</p>
            <Amount
              value={summary.profit}
              className="text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric text-[#1C8742] mt-1 block"
            />
            <p className="type-footnote text-[#6E6E73] mt-2 truncate">
              Net margin across billed items
            </p>
          </div>

          <div className="rounded-[1rem] bg-white shadow-[0_2px_12px_rgba(29,29,31,0.04)] p-4 flex flex-col justify-between min-h-[104px]">
            <p className="text-[11px] font-medium tracking-[0.01em] text-[#6E6E73]">Credit due</p>
            <Amount
              value={summary.creditPending}
              className={`text-[1.625rem] sm:text-[1.75rem] font-bold tracking-tight type-metric mt-1 block ${
                summary.creditPending > 0 ? "text-[#C2410C]" : "text-[#1D1D1F]"
              }`}
            />
            <p className="type-footnote text-[#6E6E73] mt-2 truncate">
              Unpaid balance in this period
            </p>
          </div>
        </section>

        {/* Header & Period Segmented Pill */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div>
            <h1 className="text-[1.75rem] font-semibold tracking-[-0.025em] text-ink">Sales</h1>
            <p className="text-[0.875rem] text-ink-secondary mt-0.5">
              Collected revenue, pending credit, and margin per bill.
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

        {actionMsg && (
          <div className="rounded-xl bg-paper-elevated border border-rule px-4 py-2.5 flex items-center justify-between gap-3 text-[0.8125rem] text-ink-secondary shadow-sm">
            <span>{actionMsg}</span>
            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="text-[0.75rem] font-medium text-ink-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Mobile & Tablet Card Layout (<1024px) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
          {filteredSales.length === 0 && todayPriorCollections.length === 0 && (
            <AppleCard
              variant="elevated"
              padding="lg"
              className="md:col-span-2 text-center type-subheadline text-ink-muted"
            >
              No sales recorded for this period yet.
            </AppleCard>
          )}

          {todayPriorCollections.map((p) => (
            <AppleCard key={`m-pay-${p.id}`} variant="elevated" padding="md" className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="type-headline text-ink">{p.customerName}</h3>
                  <p className="text-[0.75rem] font-mono text-ink-muted">
                    {formatShortOp(p.operationId)} · {p.transactionDate}
                  </p>
                </div>
                <AppleBadge tone="sage" dot size="sm">
                  Settled
                </AppleBadge>
              </div>
              <p className="type-subheadline text-ink-secondary">
                Credit payment collected (earlier due)
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-rule">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.75rem] font-medium bg-sage-soft text-sage border border-sage/20">
                  {p.paymentMethod === "upi" ? "Online" : p.paymentMethod === "bank" ? "Bank" : "Cash"}
                </span>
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
            const hasDue =
              s.status !== "voided" &&
              s.paymentStatus !== "paid" &&
              s.totalAmount - s.paidAmount > 0;
            const isVoided = s.status === "voided";
            return (
              <AppleCard
                key={`m-sale-${s.id}`}
                variant="elevated"
                padding="md"
                className={`space-y-3 ${isVoided ? "opacity-60" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => openSaleDetail(s, e.currentTarget)}
                    className="text-left min-w-0 flex-1 apple-pressable apple-focus-ring rounded-md"
                  >
                    <h3 className="type-headline text-ink truncate">{s.customerName}</h3>
                    <p className="text-[0.75rem] font-mono text-ink-muted">
                      {formatShortOp(s.operationId)} · {s.transactionDate}
                    </p>
                  </button>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.75rem] font-medium border shrink-0 ${
                      s.paymentStatus === "paid"
                        ? "bg-sage-soft text-sage border-sage/20"
                        : "bg-[#FFF4EC] text-[#B25E09] border-[#F0C8A0]"
                    }`}
                  >
                    {getPaymentLabel(s)}
                  </span>
                </div>

                <p className="type-subheadline text-ink-secondary line-clamp-2">
                  {getItemsSummary(s)}
                </p>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule">
                  <div>
                    <p className="text-[0.75rem] text-ink-muted">Total</p>
                    <Amount value={s.totalAmount} className="type-headline font-semibold text-ink" />
                  </div>
                  <div className="text-right">
                    <p className="text-[0.75rem] text-ink-muted">Profit</p>
                    <Amount
                      value={rowProfit}
                      className={`text-[0.875rem] font-medium ${
                        rowProfit >= 0 ? "text-sage" : "text-crimson"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                  {hasDue && (
                    <button
                      type="button"
                      onClick={() => openSettleModal(s)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[0.75rem] font-medium bg-[#FFF4EC] hover:bg-[#FFE8D6] text-[#B25E09] border border-[#F0C8A0] apple-pressable"
                    >
                      <IndianRupee className="w-3 h-3" />
                      <span>Record payment</span>
                    </button>
                  )}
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
                    <span>Print</span>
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
                  {!isVoided && (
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

        {/* Desktop Table (>=1024px) matching Page 6 */}
        <div className="hidden lg:block bg-white rounded-[1rem] shadow-[0_2px_12px_rgba(29,29,31,0.04)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/[0.06] text-[12px] font-medium text-[#6E6E73]">
                  <th className="py-3 px-5">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Profit</th>
                  <th className="py-3 px-5 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {filteredSales.length === 0 && todayPriorCollections.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-[0.875rem] text-ink-muted">
                      No sales recorded for this period yet.
                    </td>
                  </tr>
                )}

                {todayPriorCollections.map((p) => (
                  <tr key={`pay-${p.id}`} className="hover:bg-paper-subtle/40 transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="text-[0.875rem] font-medium text-ink">{p.customerName}</p>
                      <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
                        {formatShortOp(p.operationId)} · {p.transactionDate}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-[0.8125rem] text-ink-secondary">
                      Credit payment collected (earlier due)
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.75rem] font-medium bg-sage-soft text-sage border border-sage/20">
                        {p.paymentMethod === "upi"
                          ? "Online"
                          : p.paymentMethod === "bank"
                            ? "Bank"
                            : "Cash"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Amount value={p.priorCollected} className="text-[0.875rem] font-semibold text-ink" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Amount value={0} className="text-[0.8125rem] text-ink-muted" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic("warning");
                          undoReceipt(p.operationId);
                        }}
                        title="Reverse settlement"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[0.75rem] font-medium bg-paper-subtle hover:bg-crimson-soft text-ink-secondary hover:text-crimson border border-rule transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reverse</span>
                      </button>
                    </td>
                  </tr>
                ))}

                {filteredSales.map((s) => {
                  const rowProfit = getSaleProfit(s);
                  const hasDue =
                    s.status !== "voided" &&
                    s.paymentStatus !== "paid" &&
                    s.totalAmount - s.paidAmount > 0;
                  const isVoided = s.status === "voided";
                  return (
                    <tr
                      key={s.id}
                      onClick={(e) => openSaleDetail(s, e.currentTarget)}
                      className={`cursor-pointer hover:bg-[#F9F9FB] transition-colors ${
                        isVoided ? "opacity-55" : ""
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="text-left">
                          <p className="text-[14px] font-medium text-[#1D1D1F]">
                            {s.customerName}
                            {isVoided && (
                              <span className="ml-2 text-[11px] font-normal text-[#86868B]">
                                (Reversed)
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] font-mono text-[#86868B] mt-0.5">
                            {formatShortOp(s.operationId)} · {s.transactionDate}
                          </p>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-[13px] text-[#6E6E73] max-w-[22rem]">
                        <p className="line-clamp-2">{getItemsSummary(s)}</p>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                            s.paymentStatus === "paid"
                              ? "bg-[#EAF6EC] text-[#1C8742]"
                              : "bg-[#FFF3E6] text-[#B25E09]"
                          }`}
                        >
                          {getPaymentLabel(s)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <Amount value={s.totalAmount} className="text-[14px] font-semibold text-[#1D1D1F]" />
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <Amount
                          value={rowProfit}
                          className={`text-[13px] font-medium ${
                            rowProfit >= 0 ? "text-[#1C8742]" : "text-crimson"
                          }`}
                        />
                      </td>

                      <td
                        className="py-3.5 px-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {hasDue ? (
                            <button
                              type="button"
                              onClick={() => openSettleModal(s)}
                              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-[12px] font-medium bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors apple-pressable"
                            >
                              <span>Record payment</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic("light");
                                  setPrintableSale(s);
                                }}
                                title="Print thermal bill"
                                aria-label={`Print bill for ${s.customerName}`}
                                className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-white hover:bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F] border border-black/[0.08] transition-colors apple-pressable"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic("light");
                                  exportSaleBillAsPdf(s, { name: store.name, city: store.city });
                                }}
                                title="Export PDF bill"
                                aria-label={`Export PDF for ${s.customerName}`}
                                className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-white hover:bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F] border border-black/[0.08] transition-colors apple-pressable"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                              </button>

                              {!isVoided && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    triggerHaptic("warning");
                                    undoReceipt(s.operationId);
                                  }}
                                  title="Reverse bill"
                                  aria-label={`Reverse bill for ${s.customerName}`}
                                  className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-white hover:bg-crimson-soft text-[#6E6E73] hover:text-crimson border border-black/[0.08] transition-colors apple-pressable"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredSales.length > 0 && (
            <div className="px-5 py-3 border-t border-black/[0.05] text-[12px] text-[#86868B]">
              {filteredSales.length} {filteredSales.length === 1 ? "bill" : "bills"}. Tap a bill to open its receipt. A reversed bill stays in the ledger.
            </div>
          )}
        </div>

        {/* Centered Blurred Sales Receipt Modal (Page 7) */}
        <AppleSheetModal
          open={Boolean(selectedSale)}
          onClose={closeSaleDetail}
          anchorEl={detailAnchorEl}
          variant="dialog"
          maxWidthClass="max-w-lg"
          ariaLabel={
            selectedSale ? `Sales receipt for ${selectedSale.customerName}` : "Sales receipt"
          }
        >
          {selectedSale && selectedBadge && (
            <div className="p-5 sm:p-6 space-y-4">
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[0.8125rem] font-mono font-medium text-ink-secondary">
                      Bill {formatShortOp(selectedSale.operationId)}
                    </span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[0.75rem] font-medium border ${
                        selectedBadge.isPaid
                          ? "bg-sage-soft text-sage border-sage/20"
                          : "bg-[#FFF4EC] text-[#B25E09] border-[#F0C8A0]"
                      }`}
                    >
                      {selectedBadge.label}
                    </span>
                  </div>
                  <h2 className="text-[1.375rem] font-semibold tracking-[-0.02em] text-ink">
                    {selectedSale.customerName}
                  </h2>
                  <p className="text-[0.8125rem] text-ink-muted">
                    {store.name} · {selectedSale.transactionDate}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeSaleDetail}
                  aria-label="Close sales receipt"
                  className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Item Lines & Total */}
              <div className="border-t border-b border-rule py-3.5 space-y-2.5">
                {selectedSale.items.length > 0 ? (
                  <div className="space-y-2">
                    {selectedSale.items.map((it, idx) => (
                      <div
                        key={`${it.productId}-${idx}`}
                        className="flex items-center justify-between gap-3 text-[0.875rem]"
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
                  <p className="text-[0.875rem] text-ink-secondary">
                    {getItemsSummary(selectedSale)}
                  </p>
                )}

                <div className="pt-2.5 border-t border-rule flex items-center justify-between">
                  <span className="text-[0.875rem] font-semibold text-ink">Total</span>
                  <Amount
                    value={selectedSale.totalAmount}
                    className="text-[1.125rem] font-semibold text-ink"
                  />
                </div>
                {selectedDue > 0 && (
                  <div className="flex items-center justify-between text-[0.8125rem]">
                    <span className="text-ink-secondary">Balance due</span>
                    <Amount value={selectedDue} className="font-semibold text-[#B25E09]" />
                  </div>
                )}
              </div>

              {/* Inner Grey Cost & Profit Box */}
              <div className="space-y-2">
                <div className="rounded-xl bg-paper-subtle/75 border border-rule px-4 py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[0.8125rem]">
                    <span className="text-ink-secondary">Cost</span>
                    <Amount value={selectedCost} className="text-ink-secondary" />
                  </div>
                  <div className="flex items-center justify-between text-[0.875rem]">
                    <span className="font-medium text-ink">Your profit</span>
                    <Amount
                      value={selectedProfit}
                      className={`font-semibold ${
                        selectedProfit >= 0 ? "text-sage" : "text-crimson"
                      }`}
                    />
                  </div>
                </div>
                <p className="text-[0.75rem] text-ink-muted text-center">
                  Cost and profit are never printed on the bill.
                </p>
              </div>

              {/* Modal Actions (Page 7 layout) */}
              <div className="pt-1 space-y-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      setPrintableSale(selectedSale);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-medium bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white shadow-sm transition-colors apple-pressable"
                  >
                    <span>Print bill</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      exportSaleBillAsPdf(selectedSale, { name: store.name, city: store.city });
                    }}
                    className="inline-flex items-center justify-center h-10 px-4 rounded-full text-[13px] font-medium bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-black/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors apple-pressable"
                  >
                    <span>PDF</span>
                  </button>
                </div>

                {selectedSale.status !== "voided" && selectedDue > 0 && (
                  <button
                    type="button"
                    onClick={() => openSettleModal(selectedSale)}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-medium bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-black/[0.08] transition-colors apple-pressable"
                  >
                    <IndianRupee className="w-3.5 h-3.5" />
                    <span>Record payment</span>
                  </button>
                )}

                {selectedSale.status !== "voided" && (
                  <div className="text-center pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("warning");
                        undoReceipt(selectedSale.operationId);
                        closeSaleDetail();
                      }}
                      className="text-[12px] font-medium text-[#C9342D] hover:opacity-80 transition-opacity apple-pressable"
                    >
                      Reverse full bill
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </AppleSheetModal>

        {/* Quick Partial/Full Payment Settle Modal for Credit Bills */}
        <AppleSheetModal
          open={Boolean(settleSale)}
          onClose={closeSettleModal}
          variant="dialog"
          maxWidthClass="max-w-md"
          ariaLabel="Record payment"
        >
          {settleSale && (
            <form onSubmit={handleConfirmSettle} className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[0.75rem] font-mono text-ink-muted">
                    Bill {formatShortOp(settleSale.operationId)}
                  </p>
                  <h2 className="text-[1.25rem] font-semibold tracking-[-0.02em] text-ink mt-0.5">
                    Record payment · {settleSale.customerName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeSettleModal}
                  aria-label="Close record payment"
                  className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-paper-subtle/75 border border-rule px-4 py-3 flex items-center justify-between text-[0.8125rem]">
                <span className="text-ink-secondary">Remaining due</span>
                <Amount
                  value={Math.max(0, settleSale.totalAmount - settleSale.paidAmount)}
                  className="font-semibold text-[#B25E09]"
                />
              </div>

              <AppleInput
                label="Payment amount (₹)"
                type="number"
                min="1"
                max={Math.max(1, settleSale.totalAmount - settleSale.paidAmount)}
                step="any"
                required
                autoFocus
                value={settleAmount}
                onChange={(e) => setSettleAmount(e.target.value)}
                className="font-mono tabular-nums"
                rightSlot={
                  <button
                    type="button"
                    onClick={() =>
                      setSettleAmount(
                        String(Math.max(0, settleSale.totalAmount - settleSale.paidAmount))
                      )
                    }
                    className="px-2.5 py-1 rounded-full text-[0.75rem] font-medium bg-paper-subtle hover:bg-paper-wash text-ink border border-rule"
                  >
                    Full due
                  </button>
                }
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.75rem] font-medium text-ink-secondary">Method</span>
                <AppleSegmentedControl<"cash" | "upi" | "bank">
                  ariaLabel="Payment method"
                  size="sm"
                  value={settleMethod}
                  onChange={setSettleMethod}
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "upi", label: "Online" },
                    { value: "bank", label: "Bank" },
                  ]}
                />
              </div>

              <div className="pt-2 border-t border-black/[0.06] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeSettleModal}
                  disabled={settleBusy}
                  className="inline-flex items-center justify-center h-10 px-5 rounded-full bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] text-[13px] font-medium transition-colors apple-pressable disabled:opacity-45"
                >
                  Cancel
                </button>
                <AppleButton
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={settleBusy}
                  className="h-10 rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white px-5 text-[13px]"
                >
                  {settleBusy ? "Recording…" : "Record payment"}
                </AppleButton>
              </div>
            </form>
          )}
        </AppleSheetModal>
      </div>
    </div>
  );
}
