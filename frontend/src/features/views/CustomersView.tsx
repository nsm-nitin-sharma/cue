"use client";

import React, { useEffect, useState } from "react";
import { IndianRupee, Check, Pencil, MessageCircle, X } from "lucide-react";
import { Amount, StatusPill } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatTimeIST } from "@/lib/format";
import { buildKhataReminderMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import type { Customer } from "@/types/cue";

export function CustomersView() {
  const {
    customers,
    suppliers,
    sales,
    store,
    language,
    uiTheme,
    recordManualCustomerPayment,
    recordManualSupplierPayment,
    updateCustomer,
    todayStats,
  } = useCueWorkspace();
  const isConsole = uiTheme === "console";

  const [ledgerTab, setLedgerTab] = useState<"customers" | "suppliers">("customers");
  const [activeCustomer, setActiveCustomer] = useState<Customer | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editArea, setEditArea] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank">("cash");
  const [showSettled, setShowSettled] = useState(false);

  const activeList = ledgerTab === "customers" ? customers : suppliers;
  const pendingCustomers = activeList.filter((c) => c.outstandingBalance > 0.009);
  const settledCount = activeList.length - pendingCustomers.length;
  const visibleCustomers = showSettled ? activeList : pendingCustomers;

  const openEdit = (c: Customer) => {
    setActiveCustomer(null);
    setEditingCustomer(c);
    setEditName(c.name);
    setEditPhone(c.phone ?? "");
    setEditArea(c.areaNote ?? "");
  };

  useEffect(() => {
    if (!editingCustomer && !activeCustomer) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setEditingCustomer(null);
        setActiveCustomer(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCustomer, editingCustomer]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer || !editName.trim()) return;
    const rawNote = editArea.trim();
    const finalNote =
      ledgerTab === "suppliers"
        ? `[SUPPLIER] ${rawNote.replace(/\[SUPPLIER\]/gi, "").trim()}`.trim()
        : rawNote;
    await updateCustomer(editingCustomer.id, {
      name: editName.trim(),
      phone: editPhone.trim(),
      areaNote: finalNote,
    });
    setEditingCustomer(null);
  };

  const handleCollect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    const amt = Number(payAmount);
    if (amt <= 0) return;
    if (ledgerTab === "suppliers") {
      recordManualSupplierPayment(activeCustomer.id, amt, payMethod);
    } else {
      recordManualCustomerPayment(activeCustomer.id, amt, payMethod);
    }
    setActiveCustomer(null);
    setPayAmount("");
  };

  const totalPendingAmt =
    ledgerTab === "customers" ? todayStats.outstandingTotal : todayStats.supplierPayableTotal;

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
                {ledgerTab === "customers" ? "TOTAL RECEIVABLE" : "TOTAL PAYABLE"}
              </p>
              <Amount value={totalPendingAmt} className="text-2xl sm:text-[28px] font-bold tracking-tight mt-1 block" />
              <p className="text-[11px] text-[#9C958B] mt-2 truncate">
                {pendingCustomers.length} active pending {ledgerTab === "customers" ? "accounts" : "suppliers"}
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                TOTAL PROFILES
              </p>
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink tabular-nums leading-none mt-1">
                {activeList.length}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">
                {customers.length} customers · {suppliers.length} suppliers
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                PAYMENT PENDING
              </p>
              <p
                className={`text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none mt-1 ${
                  pendingCustomers.length > 0 ? "text-ochre" : "text-sage"
                }`}
              >
                {pendingCustomers.length}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">
                Send WhatsApp reminders in 1 click
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                SETTLED ACCOUNTS
              </p>
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-sage tabular-nums leading-none mt-1">
                {settledCount}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">Zero balance remaining</p>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!isConsole && (
              <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
                {ledgerTab === "customers" ? "Customer Credit Ledger" : "Wholesale Accounts Payable"}
              </p>
            )}
            <h1 className={`${isConsole ? "text-lg" : "text-2xl"} font-semibold tracking-tight text-ink`}>
              {ledgerTab === "customers" ? "Customer Credit Ledger" : "Supplier Credit Payables"}
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              {ledgerTab === "customers"
                ? "Track pending customer credit balances, history, and payment collections."
                : "Track wholesale supplier credit and outgoing supplier settlements."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl bg-paper-subtle border border-rule p-1">
              <button
                type="button"
                onClick={() => {
                  setLedgerTab("customers");
                  setActiveCustomer(null);
                  setEditingCustomer(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  ledgerTab === "customers"
                    ? "bg-white text-ink shadow-xs font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Customers ({customers.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setLedgerTab("suppliers");
                  setActiveCustomer(null);
                  setEditingCustomer(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  ledgerTab === "suppliers"
                    ? "bg-white text-ink shadow-xs font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Suppliers ({suppliers.length})
              </button>
            </div>
            {settledCount > 0 && (
              <button
                type="button"
                onClick={() => setShowSettled((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  showSettled
                    ? "bg-ink text-paper-elevated border-ink"
                    : "bg-paper-elevated text-ink-secondary border-rule hover:border-ink hover:text-ink"
                }`}
              >
                {showSettled ? `Showing All (${activeList.length})` : `Show Settled (${settledCount})`}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleCustomers.length === 0 && (
            <div className="md:col-span-2 bg-paper-elevated border border-rule rounded-2xl p-8 text-center text-xs text-ink-muted">
              {activeList.length === 0
                ? ledgerTab === "customers"
                  ? "No customers in Credit Ledger yet. Record a credit sale via voice or type bar to start tracking."
                  : "No suppliers recorded yet. Log supplier credit purchases via voice or type bar to track payables."
                : "All balances are settled! Click Show Settled above to view settled accounts."}
            </div>
          )}
          {visibleCustomers.map((c) => {
            const customerCreditSales =
              ledgerTab === "customers"
                ? sales.filter(
                    (s) =>
                      s.customerId === c.id &&
                      s.status === "active" &&
                      s.paymentStatus !== "paid" &&
                      s.totalAmount - s.paidAmount > 0.009
                  )
                : [];
            return (
              <div
                key={c.id}
                className="bg-paper-elevated border border-rule rounded-2xl p-5 shadow-slip flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-ink">{c.name}</h3>
                      {c.areaNote && (
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-paper-subtle text-ink-secondary border border-rule">
                          {c.areaNote}
                        </span>
                      )}
                    </div>
                    {c.phone && <p className="text-xs font-mono text-ink-muted mt-1">{c.phone}</p>}
                    <div className="mt-3">
                      <StatusPill tone={c.outstandingBalance > 0 ? "ochre" : "sage"}>
                        {c.outstandingBalance > 0 ? "Payment Pending" : "Settled"}
                      </StatusPill>
                    </div>
                  </div>

                  <div className="text-right space-y-2.5">
                    <div>
                      <p className="text-[10px] font-mono uppercase text-ink-muted">Balance</p>
                      <Amount
                        value={c.outstandingBalance}
                        className={`text-xl font-semibold ${
                          c.outstandingBalance > 0 ? "text-ochre" : "text-sage"
                        }`}
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-white border border-rule text-ink-secondary hover:text-ink hover:border-ink transition-colors"
                        title={`Edit ${c.name}`}
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                      {c.outstandingBalance > 0 && (
                        <>
                          {ledgerTab === "customers" && (
                            <a
                              href={buildWhatsAppUrl(
                                c.phone,
                                buildKhataReminderMessage(c, store.name, language)
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-sage-soft text-sage border border-sage/25 hover:opacity-90 transition-opacity"
                              title={`Send WhatsApp reminder to ${c.name}`}
                            >
                              <MessageCircle className="w-3 h-3" />
                              Remind
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomer(null);
                              setActiveCustomer(c);
                              setPayAmount(String(c.outstandingBalance));
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-ink text-paper-elevated hover:bg-vermilion transition-colors"
                          >
                            <IndianRupee className="w-3 h-3" />
                            {ledgerTab === "suppliers" ? "Pay Supplier" : "Collect"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {customerCreditSales.length > 0 && (
                  <div className="pt-3 border-t border-rule space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                      Credit History (Date &amp; Items)
                    </p>
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                      {customerCreditSales.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded-lg bg-white border border-rule/70"
                        >
                          <div className="min-w-0">
                            <p className="text-ink truncate">
                              {u.items.length > 0
                                ? u.items.map((it) => `${it.quantity} ${it.unit} ${it.productName}`).join(", ")
                                : "Direct Credit Entry"}
                            </p>
                            <p className="text-[10px] font-mono text-ink-muted">
                              {u.transactionDate} · {formatTimeIST(u.createdAt)}
                            </p>
                          </div>
                          <Amount
                            value={u.totalAmount - u.paidAmount}
                            className="font-mono font-medium text-ochre shrink-0"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Centered Edit Customer/Supplier Modal */}
        {editingCustomer && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={ledgerTab === "suppliers" ? "Edit Supplier" : "Edit Customer"}
            onClick={() => setEditingCustomer(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          >
            <form
              onSubmit={handleSaveEdit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl bg-paper-elevated border border-rule-strong rounded-2xl p-5 shadow-2xl grid grid-cols-1 sm:grid-cols-3 gap-3 items-end animate-panel-expand"
            >
              <div className="sm:col-span-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">
                  {ledgerTab === "suppliers" ? "Edit Supplier" : "Edit Customer"} · {editingCustomer.name}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="p-1 rounded-md text-ink-muted hover:text-ink"
                  aria-label="Close edit dialog"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <label className="block text-[11px] text-ink-muted mb-1">
                  {ledgerTab === "suppliers" ? "Supplier Name" : "Customer Name"}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-muted mb-1">Phone</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-muted mb-1">Area Note</label>
                <input
                  type="text"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  placeholder="Sector / Street"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
                />
              </div>
              <div className="sm:col-span-3 flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="px-3 py-2 rounded-xl text-xs text-ink-secondary bg-white border border-rule"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-ink text-paper-elevated hover:bg-vermilion transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Centered Record Payment Modal */}
        {activeCustomer && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={ledgerTab === "suppliers" ? "Pay Supplier" : "Record Payment"}
            onClick={() => setActiveCustomer(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          >
            <form
              onSubmit={handleCollect}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-paper-elevated border border-rule-strong rounded-2xl p-5 shadow-2xl space-y-4 animate-panel-expand"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-ink">
                    {ledgerTab === "suppliers" ? "Pay Supplier" : "Record Payment"} · {activeCustomer.name}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Current balance: <Amount value={activeCustomer.outstandingBalance} />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCustomer(null)}
                  className="p-1 rounded-md text-ink-muted hover:text-ink"
                  aria-label="Close payment modal"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    required
                    autoFocus
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as "cash" | "upi" | "bank")}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">Online</option>
                    <option value="bank">Bank</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveCustomer(null)}
                  className="px-3 py-2 rounded-xl text-xs text-ink-secondary bg-white border border-rule"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-sage text-white hover:opacity-90"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
