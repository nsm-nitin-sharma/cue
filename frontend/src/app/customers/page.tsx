"use client";

import React, { useEffect, useState } from "react";
import { IndianRupee, Check, Pencil, MessageCircle, X } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Amount, StatusPill } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatTimeIST } from "@/lib/format";
import { buildKhataReminderMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import type { Customer } from "@/types/cue";

export default function CustomersPage() {
  const {
    customers,
    suppliers,
    sales,
    store,
    language,
    recordManualCustomerPayment,
    recordManualSupplierPayment,
    updateCustomer,
    todayStats,
  } = useCueWorkspace();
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
    if (!editingCustomer) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setEditingCustomer(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingCustomer]);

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

  return (
    <AppShell>
      <div className="flex-1 overflow-y-auto px-5 py-8 sm:px-8 sm:py-10">
        <div className="max-w-5xl mx-auto space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
                {ledgerTab === "customers" ? "Customer Credit Ledger" : "Wholesale Accounts Payable"}
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-ink mt-0.5">
                {ledgerTab === "customers" ? "Udhaar Khata" : "Supplier Khata"}
              </h1>
              <p className="text-xs text-ink-secondary mt-1">
                {ledgerTab === "customers"
                  ? "Track pending customer balances and disambiguate duplicate names safely."
                  : "Track wholesale supplier credit and outgoing supplier payments via voice or UI."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-xl bg-paper-elevated border border-rule p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setLedgerTab("customers");
                    setActiveCustomer(null);
                    setEditingCustomer(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    ledgerTab === "customers" ? "bg-ink text-paper-elevated" : "text-ink-secondary hover:text-ink"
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
                    ledgerTab === "suppliers" ? "bg-ink text-paper-elevated" : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  Suppliers ({suppliers.length})
                </button>
              </div>
              {settledCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSettled((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                    showSettled
                      ? "bg-ink text-paper-elevated border-ink"
                      : "bg-paper-elevated text-ink-secondary border-rule hover:border-rule-strong hover:text-ink"
                  }`}
                >
                  {showSettled ? `Showing All (${activeList.length})` : `Show Settled (${settledCount})`}
                </button>
              )}
              <div className="px-4 py-2.5 rounded-2xl bg-paper-elevated border border-rule">
                <p className="text-[10px] font-mono uppercase text-ink-muted">
                  {ledgerTab === "customers" ? "Total Receivable" : "Total Payable"}
                </p>
                <Amount
                  value={ledgerTab === "customers" ? todayStats.outstandingTotal : todayStats.supplierPayableTotal}
                  className="text-lg font-semibold text-ochre"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleCustomers.length === 0 && (
              <div className="md:col-span-2 bg-paper-elevated border border-rule rounded-2xl p-8 text-center text-xs text-ink-muted">
                {activeList.length === 0
                  ? ledgerTab === "customers"
                    ? "No customers in Khata yet. Say “Nitin purchased 10 bottles of Coke but he did not paid” to track Udhaar automatically."
                    : "No wholesale suppliers in Khata yet. Say “Supplier Sharma ji se 5,000 ka maal udhaar aaya” to track Accounts Payable."
                  : ledgerTab === "customers"
                    ? "All customer Udhaar balances are settled!"
                    : "All supplier payables are settled!"}
              </div>
            )}
            {visibleCustomers.map((c) => {
              const customerUdhaar =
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-paper border border-rule text-ink-secondary hover:text-ink hover:border-rule-strong transition-colors"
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
                                title={`Send WhatsApp Udhaar reminder to ${c.name}`}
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
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-ink text-paper-elevated hover:bg-ink/90 transition-colors"
                          >
                            <IndianRupee className="w-3 h-3" />
                            {ledgerTab === "suppliers" ? "Pay Supplier" : "Collect"}
                          </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {customerUdhaar.length > 0 && (
                    <div className="pt-3 border-t border-rule space-y-1.5">
                      <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                        Udhaar History (When &amp; What)
                      </p>
                      <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {customerUdhaar.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded-lg bg-paper border border-rule/70"
                          >
                            <div className="min-w-0">
                              <p className="text-ink truncate">
                                {u.items.length > 0
                                  ? u.items.map((it) => `${it.quantity} ${it.unit} ${it.productName}`).join(", ")
                                  : "Direct Khata Udhaar"}
                              </p>
                              <p className="text-[10px] font-mono text-ink-muted">
                                {u.transactionDate} · {formatTimeIST(u.createdAt)}
                              </p>
                            </div>
                            <Amount value={u.totalAmount - u.paidAmount} className="font-mono font-medium text-ochre shrink-0" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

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
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingCustomer(null);
                }}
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
                    className="w-full px-3 py-2 text-sm rounded-xl bg-paper border border-rule"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Phone</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+91 ..."
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-paper border border-rule"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Area Note</label>
                  <input
                    type="text"
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    placeholder="Sector / Street"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-paper border border-rule"
                  />
                </div>
                <div className="sm:col-span-3 flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingCustomer(null)}
                    className="px-3 py-2 rounded-xl text-xs text-ink-secondary border border-rule"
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

          {activeCustomer && (
            <form
              onSubmit={handleCollect}
              className="bg-paper-elevated border border-rule-strong rounded-2xl p-5 shadow-dock flex flex-wrap items-end gap-3 animate-slip-in"
            >
              <div className="flex-1 min-w-[180px]">
                <p className="text-xs font-semibold text-ink">
                  {ledgerTab === "suppliers" ? "Pay Supplier" : "Record Payment"} · {activeCustomer.name}
                </p>
                <p className="text-[11px] text-ink-muted">
                  Current outstanding: <Amount value={activeCustomer.outstandingBalance} />
                </p>
              </div>
              <div>
                <label className="block text-[11px] text-ink-muted mb-1">Amount (₹)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-32 px-3 py-2 text-sm font-mono rounded-xl bg-paper border border-rule"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-muted mb-1">Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as "cash" | "upi" | "bank")}
                  className="px-3 py-2 text-sm rounded-xl bg-paper border border-rule"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">Online</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-sage text-white"
              >
                <Check className="w-3.5 h-3.5" />
                Save Payment
              </button>
              <button
                type="button"
                onClick={() => setActiveCustomer(null)}
                className="px-3 py-2 rounded-xl text-xs text-ink-secondary border border-rule"
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      </div>
    </AppShell>
  );
}
